"""Trusted parent; each invocation is in a fresh network-denied microVM.
Candidate code runs as nobody inside a Noble root filesystem. This chroot is
not presented as the outer security boundary: the disposable VM is.
"""
import ctypes,json,os,pathlib,resource,signal,subprocess,tempfile,time
ROOT=pathlib.Path('/opt/ros-root');WORK=ROOT/'work';TMP=ROOT/'tmp/learner'
start=time.monotonic()
req=json.loads(pathlib.Path('/vercel/sandbox/request.json').read_text())
lang=req['language'];task=req['task_id'];code=req['code'];processes=[]
if lang not in ['python','cpp','ros2_python'] or len(code.encode())>64000:raise ValueError('Invalid payload')
def limits(cpu=12,memory=1024*1024*1024,fsize=131072):
    def configure():
        resource.setrlimit(resource.RLIMIT_CPU,(cpu,cpu+1))
        resource.setrlimit(resource.RLIMIT_AS,(memory,memory))
        resource.setrlimit(resource.RLIMIT_FSIZE,(fsize,fsize))
        resource.setrlimit(resource.RLIMIT_NPROC,(64,64))
        resource.setrlimit(resource.RLIMIT_NOFILE,(128,128))
        resource.setrlimit(resource.RLIMIT_CORE,(0,0))
        ctypes.CDLL(None).prctl(38,1,0,0,0) # PR_SET_NO_NEW_PRIVS
    return configure

def command(script,untrusted=True):
    prefix=['chroot']
    if untrusted:prefix+=['--userspec=65534:65534']
    prefix += [str(ROOT),'/usr/bin/env','-i','PATH=/usr/bin:/bin','HOME=/tmp/learner','LANG=C.UTF-8','PYTHONUNBUFFERED=1','PYTHONDONTWRITEBYTECODE=1','ROS_DOMAIN_ID=42','ROS_LOCALHOST_ONLY=1','RCUTILS_COLORIZED_OUTPUT=0','FASTRTPS_DEFAULT_PROFILES_FILE=/trusted/dds.xml','RMW_IMPLEMENTATION=rmw_fastrtps_cpp','/bin/bash','-c','cd /tmp/learner; source /opt/ros/jazzy/setup.bash; '+script]
    return prefix

def launch(script,data=b'',timeout=12,untrusted=True,compile=False):
    out=tempfile.TemporaryFile();err=tempfile.TemporaryFile()
    p=subprocess.Popen(command(script,untrusted),stdin=subprocess.PIPE,stdout=out,stderr=err,start_new_session=True,env={'PATH':'/usr/sbin:/usr/bin:/sbin:/bin'},preexec_fn=limits(18 if compile else 12,fsize=16777216 if compile else 131072) if untrusted else None)
    processes.append(p);timed=False
    try:p.communicate(data,timeout=timeout)
    except subprocess.TimeoutExpired:
        timed=True;os.killpg(p.pid,signal.SIGKILL);p.wait(timeout=3)
    def read(f):f.seek(0,2);n=f.tell();f.seek(max(0,n-65536));return f.read(65536).decode('utf-8','replace')
    result={'exit_code':p.returncode,'timed_out':timed,'stdout':read(out),'stderr':read(err)};out.close();err.close();return result

report={}
try:
    if lang in ['python','cpp']:
        if lang=='python':
            (WORK/'submission.py').write_text(code)
            (WORK/'runner.py').write_text("import sys,json,importlib.util\ns=importlib.util.spec_from_file_location('submission','/work/submission.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)\nfor line in sys.stdin:\n d=json.loads(line);r=m.solve(d);print(json.dumps(r,allow_nan=False,ensure_ascii=False),flush=True)\n")
            script='exec python3 /work/runner.py'
        else:
            source='#include <bits/stdc++.h>\n#include <nlohmann/json.hpp>\nusing json=nlohmann::json;\n'+code+'\nint main(){std::string line;while(std::getline(std::cin,line)){auto d=json::parse(line);std::cout<<solve(d).dump()<<std::endl;}}\n'
            (WORK/'submission.cpp').write_text(source)
            c=launch('exec g++ -std=c++17 -O2 /work/submission.cpp -o /tmp/learner/program',timeout=22,compile=True)
            if c['exit_code']!=0:report={'stage':'compile',**c};script=None
            else:script='exec /tmp/learner/program'
        if script:
            inputs=req.get('inputs',[])
            data=('\n'.join(json.dumps(x,ensure_ascii=False) for x in inputs)+'\n').encode()
            report={'stage':'run',**launch(script,data,timeout=12)}
    else:
        (WORK/'submission.py').write_text(code)
        (WORK/'node_runner.py').write_text("import sys,importlib.util,rclpy\nrclpy.init()\ns=importlib.util.spec_from_file_location('submission','/work/submission.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)\nn=m.build_node()\ntry:rclpy.spin(n)\nfinally:n.destroy_node();rclpy.shutdown()\n")
        output=tempfile.TemporaryFile();errors=tempfile.TemporaryFile()
        candidate=subprocess.Popen(command('exec python3 /work/node_runner.py'),stdout=output,stderr=errors,start_new_session=True,env={'PATH':'/usr/sbin:/usr/bin:/sbin:/bin'},preexec_fn=limits())
        processes.append(candidate)
        (ROOT/'trusted/result.json').unlink(missing_ok=True)
        if task not in ['ros_topic','ros_service','ros_tf','ros_action']:raise ValueError('Unsupported ROS task')
        probe=launch('exec python3 /trusted/ros_probe.py '+task,timeout=23,untrusted=False)
        result_path=ROOT/'trusted/result.json'
        verified=json.loads(result_path.read_text()) if result_path.exists() else {'pass':False,'cases':[],'passed':0,'total':1}
        errors.seek(0,2);n=errors.tell();errors.seek(max(0,n-5000));stderr=errors.read(5000).decode('utf-8','replace')
        report={'stage':'ros_integration','timed_out':probe['timed_out'],'exit_code':probe['exit_code'],'verified':verified,'stderr':stderr,'verifier_error':probe['stderr'][-1500:]}
        output.close();errors.close()
except Exception as e:report={'stage':'infrastructure','error':type(e).__name__+': '+str(e)}
finally:
    for p in processes:
        try:os.killpg(p.pid,signal.SIGKILL)
        except ProcessLookupError:pass
    report['elapsed_ms']=round((time.monotonic()-start)*1000)
    print(json.dumps(report,ensure_ascii=False))
