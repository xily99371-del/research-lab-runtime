"""Build the runner on a new amd64 Sandbox. Run as root with Python 3.12+."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import pwd
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import urllib.request


HERE = Path(__file__).resolve().parent
LOCK = json.loads((HERE / "runtime-lock.json").read_text())
ROOT = Path("/opt/ros-root")
SUPERVISOR = Path("/opt/rl-supervisor.py")
SYSTEM_ENV = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LANG": "C.UTF-8", "HOME": "/root",
              "DEBIAN_FRONTEND": "noninteractive", "PYTHONDONTWRITEBYTECODE": "1"}


def checksum(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def fetch(item, output):
    with urllib.request.urlopen(item["url"], timeout=90) as response, output.open("xb") as target:
        shutil.copyfileobj(response, target, 1024 * 1024)
    if checksum(output) != item["sha256"]:
        raise ValueError(f"Checksum mismatch for {output.name}")


def export_rootfs(work):
    tools = work / "crane.tar.gz"
    fetch(LOCK["crane"], tools)
    crane = work / "crane"
    with tarfile.open(tools, "r:gz") as package:
        tool = package.getmember("crane")
        if not tool.isfile():
            raise ValueError("crane missing in pinned release")
        with package.extractfile(tool) as src, crane.open("xb") as target:
            shutil.copyfileobj(src, target)
    crane.chmod(0o755)
    archive = work / "rootfs.tar"
    config = work / "empty-registry-config"
    config.mkdir()
    subprocess.run([crane, "export", "--platform=" + LOCK["platform"], LOCK["rosImage"], archive],
                   env={**SYSTEM_ENV, "DOCKER_CONFIG": str(config)}, check=True)
    return archive


def unpack(archive, target):
    # An OCI filesystem may have absolute in-image symlinks. Resolve all paths in
    # the new root, even while extracting. The parent stays in the outer VM.
    with tarfile.open(archive, "r:") as image:
        members = image.getmembers()
        child = os.fork()
        if child == 0:
            try:
                os.chroot(target)
                os.chdir("/")
                ordinary = (m for m in members if m.isfile() or m.isdir() or m.issym())
                image.extractall("/", members=ordinary, numeric_owner=True, filter="fully_trusted")
                for member in members:
                    if member.islnk():
                        os.link("/" + member.linkname.lstrip("/"), "/" + member.name.lstrip("/"))
            except Exception as exc:
                print(f"rootfs extraction failed: {exc}", file=sys.stderr, flush=True)
                os._exit(1)
            os._exit(0)
        if os.waitstatus_to_exitcode(os.waitpid(child, 0)[1]):
            raise RuntimeError("Could not unpack pinned rootfs")


def inside(root, *args, capture=False):
    return subprocess.run(["chroot", str(root), *args], env=SYSTEM_ENV, check=True,
                          stdout=subprocess.PIPE if capture else None, text=True).stdout


def configure(root):
    # These locations will also be accessed by the trusted outer supervisor.
    for name in ["dev", "tmp", "work", "trusted"]:
        path = root / name
        if path.is_symlink():
            raise ValueError(f"Unexpected symlink at /{name}")
        path.mkdir(exist_ok=True)
    for name, mode in [("work", 0o755), ("trusted", 0o755), ("tmp", 0o1777), ("dev/shm", 0o1777),
                       ("tmp/learner", 0o755)]:
        inside(root, "install", "-d", "-m", f"{mode:o}", "/" + name)
    inside(root, "chown", "65534:65534", "/tmp/learner")
    for name, minor in [("null", 3), ("zero", 5), ("random", 8), ("urandom", 9)]:
        path = root / "dev" / name
        os.mknod(path, stat.S_IFCHR | 0o666, os.makedev(1, minor))
        path.chmod(0o666)
    # Install only the two locked additions; never refresh the inner apt sources.
    for item in LOCK["packages"]:
        target = root / "tmp" / (item["name"] + ".deb")
        vendor = HERE / "vendor" / item["url"].rsplit("/", 1)[-1]
        if checksum(vendor) != item["sha256"]:
            raise ValueError(f"Incorrect SHA-256 for {vendor.name}")
        with target.open("xb") as out, vendor.open("rb") as src:
            shutil.copyfileobj(src, out)
        inside(root, "dpkg", "-i", "/tmp/" + target.name)
        target.unlink()
        installed = inside(root, "dpkg-query", "-W", "-f=${Version}", item["name"], capture=True)
        if installed != item["version"]:
            raise ValueError(f"Incorrect installed version of {item['name']}")
    for name in ["ros_probe.py", "dds.xml"]:
        shutil.copyfile(HERE / "trusted" / name, root / "trusted" / name)
        (root / "trusted" / name).chmod(0o644)
    inside(root, "/usr/bin/g++", "--version")
    inside(root, "/bin/bash", "-ec", "source /opt/ros/jazzy/setup.bash; exec /usr/bin/python3 -c "
           "'import rclpy; from std_msgs.msg import String; from example_interfaces.srv import AddTwoInts; "
           "from example_interfaces.action import Fibonacci; from tf2_ros import Buffer, TransformListener'")
    packages = inside(root, "dpkg-query", "-W", "-f=${binary:Package}=${Version}\\n", capture=True)
    return sorted(packages.splitlines())


def verify():
    paths = {"rl-supervisor.py": SUPERVISOR, "trusted/ros_probe.py": ROOT / "trusted/ros_probe.py",
             "trusted/dds.xml": ROOT / "trusted/dds.xml"}
    hashes = {}
    for key, path in paths.items():
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
            raise ValueError(f"Unexpected owner, permissions or type for {key}")
        hashes[key] = checksum(path)
        if hashes[key] != LOCK["projectFiles"][key]:
            raise ValueError(f"Installed digest mismatch for {key}")
    owner = pwd.getpwnam("ubuntu")
    for path, uid, gid in [(ROOT / "work", 0, 0), (ROOT / "trusted", 0, 0),
                           (ROOT / "tmp/learner", 65534, 65534), (Path("/vercel/sandbox"), owner.pw_uid, owner.pw_gid)]:
        info = path.lstat()
        if not stat.S_ISDIR(info.st_mode) or (info.st_uid, info.st_gid, stat.S_IMODE(info.st_mode)) != (uid, gid, 0o755):
            raise ValueError(f"Unexpected directory ownership or mode for {path}")
    if any((ROOT / "work").iterdir()) or any((ROOT / "tmp/learner").iterdir()):
        raise ValueError("Unexpected learner workspace content")
    if Path("/vercel/sandbox/request.json").exists() or (ROOT / "trusted/result.json").exists():
        raise ValueError("Candidate contains a previous request or result")
    installed = inside(ROOT, "dpkg-query", "-W", "-f=${binary:Package}=${Version}\\n", capture=True)
    canonical = ("\n".join(sorted(installed.splitlines())) + "\n").encode()
    actual = hashlib.sha256(canonical).hexdigest()
    if actual != LOCK["projectFiles"]["candidate-packages.lock"]:
        raise ValueError("Installed dpkg inventory differs from validated candidate")
    if checksum(ROOT / "trusted/rebuild-packages.lock") != actual:
        raise ValueError("Generated package lock differs from installed inventory")
    print(json.dumps({"packageLockSha256": actual, "packages": len(installed.splitlines()),
                      "trustedFiles": hashes, "cleanWorkspace": True}, sort_keys=True))


def build(archive=None):
    if platform.system() != "Linux" or platform.machine() != "x86_64" or os.geteuid() != 0:
        raise RuntimeError("Run as root in a fresh linux/amd64 candidate Sandbox")
    if ROOT.exists() or ROOT.is_symlink() or SUPERVISOR.exists() or SUPERVISOR.is_symlink():
        raise RuntimeError("Candidate already has a runner; use a fresh build VM")
    for name, digest in LOCK["projectFiles"].items():
        if checksum(HERE / name) != digest:
            raise ValueError(f"Unexpected SHA-256 for {name}")
    with tempfile.TemporaryDirectory(prefix="rl-prepare-", dir="/opt") as temp:
        work = Path(temp)
        if archive is None:
            archive = export_rootfs(work)
        if checksum(archive) != LOCK["rosExportSha256"]:
            raise ValueError("OCI export did not match the locked root filesystem")
        target = work / "root"
        target.mkdir()
        unpack(archive, target)
        packages = configure(target)
        package_text = "\n".join(packages) + "\n"
        if package_text != (HERE / "candidate-packages.lock").read_text():
            raise ValueError("Rebuilt package inventory differs from candidate-packages.lock")
        actual = set(packages)
        legacy = set((HERE / "legacy-packages.lock").read_text().splitlines())
        (target / "trusted" / "rebuild-packages.lock").write_text(package_text)
        print(json.dumps({"platform": LOCK["platform"], "rosImage": LOCK["rosImage"],
                          "installedPackages": len(actual), "legacyOnly": len(legacy - actual),
                          "candidateOnly": len(actual - legacy)}, sort_keys=True), flush=True)
        supervisor = work / "supervisor.py"
        shutil.copyfile(HERE / "rl-supervisor.py", supervisor)
        supervisor.chmod(0o644)
        inbox = Path("/vercel/sandbox")
        inbox.mkdir(mode=0o755, parents=True, exist_ok=True)
        if inbox.is_symlink() or any(inbox.iterdir()):
            raise ValueError("Expected an empty SDK workspace")
        owner = pwd.getpwnam("ubuntu")
        os.chown(inbox, owner.pw_uid, owner.pw_gid)
        inbox.chmod(0o755)
        target.rename(ROOT)
        supervisor.rename(SUPERVISOR)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, help="tar previously exported from the locked linux/amd64 image")
    parser.add_argument("--verify-installed", action="store_true", help="verify installed files and package inventory")
    args = parser.parse_args()
    if args.verify_installed:
        verify()
    else:
        build(args.archive)
