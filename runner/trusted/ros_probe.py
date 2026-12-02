import json, math, pathlib, random, sys, time, uuid
import rclpy
from rclpy.node import Node
from rclpy.time import Time
from std_msgs.msg import String
from example_interfaces.srv import AddTwoInts
from example_interfaces.action import Fibonacci
from rclpy.action import ActionClient
from tf2_ros import Buffer, TransformListener

task=sys.argv[1];rclpy.init();node=Node('research_lab_verifier');cases=[]
def wait(predicate,seconds=4):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        rclpy.spin_once(node,timeout_sec=.05)
        if predicate(): return True
    return False

def case(name,passed,detail=''):
    cases.append({'name':name,'pass':bool(passed),'detail':str(detail)[:500]})
try:
    if task=='ros_topic':
        received=[]
        sub=node.create_subscription(String,'/training/output',lambda m:received.append(m.data),10)
        pub=node.create_publisher(String,'/training/input',10)
        discovered=wait(lambda:pub.get_subscription_count()>0,6)
        case('DDS topic discovery',discovered)
        for s in ['robot '+uuid.uuid4().hex[:8],'aBc_123','ROS 2: Hello','中文 abc']:
            start=time.monotonic();ok=False
            while discovered and time.monotonic()-start<2:
                pub.publish(String(data=s));rclpy.spin_once(node,timeout_sec=.12)
                if s.upper() in received:ok=True;break
            case('String relay / '+s[:16],ok,'Expected uppercase output')
    elif task=='ros_service':
        client=node.create_client(AddTwoInts,'/training/add')
        ready=client.wait_for_service(timeout_sec=6);case('Service discovery',ready)
        for a,b in [(7,9),(-13,5),(0,0),(random.randint(10000,50000),-4321)]:
            if not ready:case('AddTwoInts',False);continue
            f=client.call_async(AddTwoInts.Request(a=a,b=b));done=wait(f.done,2)
            case('AddTwoInts / signed integers',done and f.exception() is None and f.result().sum==a+b)
    elif task=='ros_tf':
        buffer=Buffer();listener=TransformListener(buffer,node)
        ready=wait(lambda:buffer.can_transform('world','sensor',Time()),7)
        case('TF graph world -> sensor',ready)
        if ready:
            t=buffer.lookup_transform('world','sensor',Time()).transform
            q=t.rotation;norm=math.sqrt(q.x*q.x+q.y*q.y+q.z*q.z+q.w*q.w)
            case('Normalized quaternion',abs(norm-1)<1e-4)
            case('Translation (1,2,0)',max(abs(t.translation.x-1),abs(t.translation.y-2),abs(t.translation.z))<1e-4)
            # Rotate point (1,0,0) and translate. q and -q encode the same rotation.
            x=1-2*(q.y*q.y+q.z*q.z)+t.translation.x
            y=2*(q.x*q.y+q.w*q.z)+t.translation.y
            z=2*(q.x*q.z-q.w*q.y)+t.translation.z
            case('Point sensor(1,0,0) -> world(1,3,0)',max(abs(x-1),abs(y-3),abs(z))<1e-4)
    elif task=='ros_action':
        client=ActionClient(node,Fibonacci,'/training/fibonacci')
        ready=client.wait_for_server(timeout_sec=6);case('Action discovery',ready)
        for n in [1,6,9]:
            if not ready:case('Fibonacci result',False);continue
            f=client.send_goal_async(Fibonacci.Goal(order=n))
            if not wait(f.done,2) or f.exception() or not f.result().accepted:case('Goal accepted',False);continue
            g=f.result().get_result_async();done=wait(g.done,3);seq=[];a,b=0,1
            for _ in range(n):seq.append(a);a,b=b,a+b
            case('Goal/result with '+str(n)+' terms',done and g.exception() is None and g.result().status==4 and list(g.result().result.sequence)==seq)
    else:raise ValueError('Unknown ROS task')
except Exception as e:case('Verifier exception',False,type(e).__name__+': '+str(e))
finally:
    node.destroy_node();rclpy.shutdown()
    pathlib.Path('/trusted/result.json').write_text(json.dumps({'cases':cases,'passed':sum(c['pass'] for c in cases),'total':len(cases),'pass':bool(cases) and all(c['pass'] for c in cases)}))
