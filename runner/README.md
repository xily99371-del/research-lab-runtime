# 评测运行器恢复与重建

这里保存线上评分进程的源码、可信 ROS 探针、构建输入和合成测试证据。评分函数从快照启动隔离的 Vercel microVM，外层 Python 运行 `/opt/rl-supervisor.py`，学习者的 Python、C++17 和 ROS 2 程序在内层 Ubuntu 24.04 文件系统 `/opt/ros-root` 中运行。[评分入口](../web/api/evaluate.js) · [恢复的 supervisor](./rl-supervisor.py)

## 从空白环境重建

从仓库根目录使用 Node.js 22 安装 SDK，先在本机核对恢复文件、包清单与两份二进制输入的 SHA-256。

```sh
npm --prefix web ci
node runner/rebuild.mjs --check
```

在具有目标项目 Sandbox 权限的环境中运行以下命令。控制器使用 Vercel SDK 的项目身份，`RUNNER_REGION` 可指定区域，缺省使用项目默认区域。核验模式创建一个全新的临时 VM，在关闭外网后重新查询受信文件、实时 dpkg 清单、目录属主和权限，检查工作区及上次评测输出是否为空，然后停止实例。结果 JSON 包含会话 ID 和包清单摘要。[SDK 身份说明](https://vercel.com/docs/sandbox/concepts/authentication)

```sh
node runner/rebuild.mjs --verify-only
```

提交 `ac36a46` 的制备程序已经从第二台空白 Sandbox 完整执行过一次。关闭外网后，601 项包清单和三个受信文件的 SHA-256 均匹配，工作区为空；该次核验随后停止实例。[干净重建实测记录](./evidence/clean-rebuild.json)

要从相同输入制备并保留一份永久候选快照，使用下面的模式。命令输出候选快照 ID。将网站切换到这个 ID 是单独的发布操作。[快照生命周期](https://vercel.com/docs/sandbox/concepts/snapshots)

```sh
node runner/rebuild.mjs --snapshot
```

1. 外层从固定 digest 的 Vercel Ubuntu amd64 镜像启动。裸镜像带有 CA、APT 和 `chroot`。控制器从指定 UTC 日期的 Ubuntu 签名快照安装 Python，直接锁定 `python3` 与 `python3.14` 的包版本。[构建锁](./runtime-lock.json) · [Ubuntu Snapshot Service](https://snapshot.ubuntu.com/)
2. 外层 Python 校验固定版本 crane 的发行文件，在临时目录运行 `crane export`，从 Docker 官方 ROS 仓库的 amd64 manifest digest 得到合并后的文件系统。导出 tar 还须通过独立 SHA-256 核对。制备机无需 Docker daemon。已有同一份归档时，先在新的外层 VM 安装所锁定的 Python，将本目录的构建输入上传到同一目录。进入该目录后，以 root 执行 `python3 prepare.py --archive /tmp/ros-rootfs.tar`。[ROS 官方镜像元数据](https://github.com/docker-library/repo-info/blob/master/repos/ros/remote/jazzy-ros-base-noble.md) · [crane export](https://github.com/google/go-containerregistry/blob/v0.20.6/cmd/crane/doc/crane_export.md)
3. 制备脚本在候选根目录内解包映像，安装仓库中带摘要的两个 .deb，放置可信源码与 DDS 配置，创建所需的设备节点，以及 `root:root` 的 `/work`、`/trusted` 和 `nobody:nogroup` 的 `/tmp/learner`。外层空目录 `/vercel/sandbox` 供 SDK 写入单次请求。之后逐项核对 601 条已装包记录，并检查编译器和 ROS Python 接口。[制备实现](./prepare.py) · [候选包清单](./candidate-packages.lock)
4. 控制器关闭构建出网，再核验一次候选机；构建阶段的解包文件、下载工具、上传物和 APT 暂存目录会在完成时清除。评分函数仍为每次正式评测申请独立、禁网、无公开端口的整机环境。[制备控制器](./rebuild.mjs)

也可以从 Vercel Container Registry 中已经就绪的自定义 `linux/amd64` OCI digest 启动 Sandbox。当前方案保留旧 supervisor 依赖的内外两层系统布局，并直接获取公开 ROS 基底。Vercel 文档说明自定义镜像的 Docker `ENTRYPOINT` 和 `CMD` 不会在 Sandbox 中执行。[Vercel 镜像支持](https://vercel.com/docs/sandbox/concepts/images) · [Jazzy 的 Ubuntu 平台要求](https://github.com/ros2/ros2_documentation/blob/jazzy/source/Installation/Ubuntu-Install-Debs.rst)

## 已保留快照与兼容性

已有清洁快照可通过 `node runner/retain.mjs <clean-base-snapshot-id>` 从原快照创建禁网临时实例，并保留新的不失效副本。该路线需要原快照仍可用，适合快速恢复；前述固定镜像重建路线使用仓库材料独立生成运行根目录。[保留工具](./retain.mjs)

旧内层收录 576 项 dpkg 记录。重建内层有 601 项；按二进制包名比较，336 项版本完全一致，239 项版本不同，新增 26 项，旧清单独有 1 项。两者均使用 Python 3.12.3、G++ 13.3.0 和 nlohmann-json 3.11.3。候选的 glibc 包更新为 `2.39-0ubuntu8.12`，rclpy 更新为 `7.1.13`。备份同源验证与清洁重建的行为验证分别留档。[旧包清单](./legacy-packages.lock) · [候选包清单](./candidate-packages.lock)

可在本机重新比较已导出的报告。合成套件覆盖 Python、C++、四类 ROS 任务和四个失败分支。三份报告保留具体测试结果；测试范围以套件里的输入为准。[合成夹具与比较实现](../scripts/runner-regression.mjs) · [旧环境报告](./evidence/old.json) · [保留副本报告](./evidence/retained.json) · [重建报告](./evidence/rebuilt.json)

```sh
node scripts/runner-regression.mjs compare runner/evidence/old.json runner/evidence/retained.json
node scripts/runner-regression.mjs compare runner/evidence/old.json runner/evidence/rebuilt.json
```

## 随仓库维护的二进制依赖

这两份 Debian 包保留上游原始字节和各自的版权声明。使用新版本时，应同时更新构建锁、在新的候选机重新导出包清单并重新比较合成报告。完整 OCI 和导出的大型根文件系统由 digest 和 SHA-256 引用。[随附包](./vendor/) · [各文件 SHA-256](./runtime-lock.json)

| 包 | 版本与大小 | 包内版权声明 | 上游来源 |
| --- | --- | --- | --- |
| nlohmann-json3-dev | `3.11.3-1`，189,676 B | `/usr/share/doc/nlohmann-json3-dev/copyright` | [Ubuntu 官方归档](https://archive.ubuntu.com/ubuntu/pool/universe/n/nlohmann-json3/nlohmann-json3-dev_3.11.3-1_all.deb) |
| ros-jazzy-example-interfaces | `0.12.1-1noble.20261105.053151`，376,962 B | `/usr/share/doc/ros-jazzy-example-interfaces/copyright` | [ROS 官方归档](https://repo.ros2.org/ubuntu/main/pool/main/r/ros-jazzy-example-interfaces/ros-jazzy-example-interfaces_0.12.1-1noble.20261105.053151_amd64.deb) |
