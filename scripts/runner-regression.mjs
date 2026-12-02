// Node 22. Install the pinned SDK with npm ci --prefix web for the run command.
// With SDK credentials for the intended project, run once per source snapshot:
//   node scripts/runner-regression.mjs run SNAPSHOT_ID REPORT.json
// The CLI creates a disposable instance, runs all fixed cases, and stops the instance in finally.
// Alternatively, use two disposable instances supplied by the operator:
// Each must start clean from the intended snapshot; use a finite lease long enough for
// the entire serial suite. The caller owns stop() in a finally block for each instance.
//   const before = await runRunnerRegression(oldHandle,{snapshotId:oldSnapshotId});
//   const after  = await runRunnerRegression(newHandle,{snapshotId:newSnapshotId});
//   const result = compareRunnerReports(before,after);
// Save the two returned JSON objects to compare offline with:
//   node scripts/runner-regression.mjs compare old.json new.json
//   node scripts/runner-regression.mjs self-test
// This module accepts no source or runtime commands from its caller.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,realpath,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname,resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {fileURLToPath} from 'node:url';
import {matches} from '../web/lib/tasks.js';

const twoSum = `def solve(data):
    seen = {}
    for index, value in enumerate(data["nums"]):
        complement = data["target"] - value
        if complement in seen:
            return [seen[complement], index]
        seen[value] = index
    return []`;

const binarySearch = `json solve(const json& data) {
    const auto& nums = data.at("nums");
    const int target = data.at("target").get<int>();
    int left = 0, right = static_cast<int>(nums.size());
    while (left < right) {
        const int mid = left + (right - left) / 2;
        if (nums.at(mid).get<int>() < target) left = mid + 1;
        else right = mid;
    }
    return left < static_cast<int>(nums.size()) && nums.at(left).get<int>() == target ? left : -1;
}`;

// These reference nodes implement the four public build_node() contracts.
const topicNode = `from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, HistoryPolicy, QoSProfile, ReliabilityPolicy
from std_msgs.msg import String


def build_node():
    node = Node("uppercase_reference")
    qos = QoSProfile(
        history=HistoryPolicy.KEEP_LAST, depth=10,
        reliability=ReliabilityPolicy.RELIABLE,
        durability=DurabilityPolicy.VOLATILE,
    )
    publisher = node.create_publisher(String, "/training/output", qos)

    def on_message(message):
        output = String()
        output.data = message.data.upper()
        publisher.publish(output)

    node.input_subscription = node.create_subscription(String, "/training/input", on_message, qos)
    return node`;

const serviceNode = `from example_interfaces.srv import AddTwoInts
from rclpy.node import Node


def build_node():
    node = Node("add_reference")

    def add(request, response):
        response.sum = request.a + request.b
        return response

    node.add_service = node.create_service(AddTwoInts, "/training/add", add)
    return node`;

const tfNode = `import math

from geometry_msgs.msg import TransformStamped
from rclpy.node import Node
from tf2_ros.static_transform_broadcaster import StaticTransformBroadcaster


def build_node():
    node = Node("static_tf_reference")
    node.broadcaster = StaticTransformBroadcaster(node)
    transform = TransformStamped()
    transform.header.stamp = node.get_clock().now().to_msg()
    transform.header.frame_id = "world"
    transform.child_frame_id = "sensor"
    transform.transform.translation.x = 1.0
    transform.transform.translation.y = 2.0
    transform.transform.translation.z = 0.0
    transform.transform.rotation.z = math.sin(math.pi / 4)
    transform.transform.rotation.w = math.cos(math.pi / 4)
    node.broadcaster.sendTransform(transform)
    return node`;

const actionNode = `from example_interfaces.action import Fibonacci
from rclpy.action import ActionServer
from rclpy.node import Node


def build_node():
    node = Node("fibonacci_reference")

    def execute(goal_handle):
        values = []
        a, b = 0, 1
        for _ in range(goal_handle.request.order):
            values.append(a)
            a, b = b, a + b
        result = Fibonacci.Result()
        result.sequence = values
        goal_handle.succeed()
        return result

    node.fibonacci_server = ActionServer(node, Fibonacci, "/training/fibonacci", execute)
    return node`;

const pairs = [
  [{nums:[2,7,11,15],target:9},[0,1]], [{nums:[3,3],target:6},[0,1]],
  [{nums:[1,4],target:20},[]]
];
const sorted = [
  [{nums:[1,3,3,8],target:3},1], [{nums:[1,2,4],target:5},-1], [{nums:[],target:0},-1]
];
function algorithm(id,task_id,language,code,cases,expected) {
  return {id,request:{task_id,language,code,inputs:cases.map(([input])=>input)},answers:cases.map(([,answer])=>answer),expected};
}
function ros(id,task_id,code,total,expected='passed') {
  return {id,request:{task_id,language:'ros2_python',code,inputs:[]},total,expected};
}

const fixtures = [
  algorithm('python-reference','two_sum','python',twoSum,pairs,'passed'),
  algorithm('cpp17-reference','binary_search','cpp',binarySearch,sorted,'passed'),
  ros('topic-reference','ros_topic',topicNode,5),
  ros('service-reference','ros_service',serviceNode,5),
  ros('tf-reference','ros_tf',tfNode,4),
  ros('action-reference','ros_action',actionNode,4),
  algorithm('python-wrong-answer','two_sum','python','def solve(data):\n    return []',pairs,'wrong-answer'),
  algorithm('python-runtime-error','two_sum','python','def solve(data):\n    raise ValueError("fixture input error")',pairs,'runtime-error'),
  algorithm('cpp17-compile-error','binary_search','cpp','json solve(const json& data) { return 0 }',sorted,'compile-error'),
  ros('service-wrong-answer','ros_service',serviceNode.replace('request.a + request.b','request.a - request.b'),5,'wrong-answer')
];
const suiteHash = createHash('sha256').update(JSON.stringify(fixtures)).digest('hex');

function inspectIsolation(sandbox,snapshotId) {
  assert.ok(typeof snapshotId==='string' && snapshotId,'Expected snapshotId is required');
  assert.equal(sandbox.sourceSnapshotId,snapshotId,'Source snapshot mismatch');
  assert.equal(sandbox.networkPolicy,'deny-all','Expected deny-all outbound network policy');
  assert.equal(sandbox.persistent,false,'Expected a disposable sandbox');
  assert.equal(sandbox.vcpus,1,'Expected one vCPU like the site evaluator');
  assert.ok(Array.isArray(sandbox.routes) && sandbox.routes.length===0,'Expected no public ports');
  assert.ok(Number.isFinite(sandbox.timeout) && sandbox.timeout>0,'Expected a finite lease (milliseconds)');
  return {snapshotId,networkPolicy:sandbox.networkPolicy,persistent:sandbox.persistent,
    vcpus:sandbox.vcpus,publicPorts:sandbox.routes.length,leaseMs:sandbox.timeout};
}

function observation(fixture,raw) {
  assert.ok(raw && typeof raw==='object' && !raw.error,'Supervisor returned an infrastructure error');
  if (raw.timed_out) return {status:'timeout'};
  assert.ok(Number.isInteger(raw.exit_code),'Missing exit_code in supervisor result');
  if (raw.exit_code!==0) {
    return {status:raw.stage==='compile'?'compile-error':'runtime-error'};
  }
  if (fixture.request.language==='ros2_python') {
    const v=raw.verified;
    assert.equal(typeof v?.pass,'boolean','Missing ROS verdict');
    assert.ok(Number.isInteger(v.passed) && v.passed>=0 && v.passed<=v.total);
    assert.equal(v.total,fixture.total,'Unexpected number of ROS checks');
    assert.ok(Array.isArray(v.cases) && v.cases.length===v.total,'Incomplete ROS case list');
    assert.ok(v.cases.every(c=>typeof c.pass==='boolean'),'Missing per-case ROS verdict');
    const outcomes=v.cases.map(c=>c.pass);
    assert.equal(outcomes.filter(Boolean).length,v.passed);
    assert.equal(outcomes.every(Boolean),v.pass);
    return {status:v.pass?'passed':'wrong-answer',outcomes};
  }
  assert.equal(typeof raw.stdout,'string','Missing student stdout');
  const lines=raw.stdout.trim().split(/\r?\n/);
  const outcomes=fixture.answers.map((expected,i)=>{
    try { return matches(fixture.request.task_id,fixture.request.inputs[i],JSON.parse(lines[i]),expected); }
    catch {return false;}
  });
  return {status:lines.length===outcomes.length && outcomes.every(Boolean)?'passed':'wrong-answer',outcomes,lines:lines.length};
}

function probeEvidence(item) {
  const title=item.name ?? item.test;
  const name=typeof title==='string'?title.replace(/(String relay \/ robot )[a-f0-9]{8}\b/ig,'$1[generated]'):null;
  return {name,pass:item.pass};
}

export async function runRunnerRegression(sandbox,{snapshotId}={}) {
  const isolation=inspectIsolation(sandbox,snapshotId);
  const results=[];
  for (const fixture of fixtures) {
    // The production supervisor consumes a single shared request path: never parallelize this loop.
    await sandbox.writeFiles([{path:'/vercel/sandbox/request.json',content:Buffer.from(JSON.stringify(fixture.request))}]);
    const reply=await sandbox.runCommand({cmd:'python3',args:['/opt/rl-supervisor.py'],sudo:true});
    let observed;
    const evidence={supervisorExitCode:reply.exitCode};
    if (reply.exitCode!==0) {
      observed={status:'supervisor-error',exitCode:reply.exitCode};
    } else {
      try {
        const raw=JSON.parse(await reply.stdout());
        evidence.studentExitCode=raw.exit_code ?? null;
        evidence.stage=raw.stage ?? null;
        evidence.timedOut=raw.timed_out ?? null;
        evidence.studentElapsedMs=raw.elapsed_ms ?? null;
        evidence.diagnosticCharacters=String(raw.stderr || '').length;
        observed=observation(fixture,raw);
        if (raw.verified) {
          evidence.ros={pass:raw.verified.pass,passed:raw.verified.passed,total:raw.verified.total,
            cases:raw.verified.cases.map(probeEvidence)};
        }
      }
      catch {observed={status:'invalid-supervisor-report'};}
    }
    results.push({id:fixture.id,expected:fixture.expected,observed,evidence,ok:completeObservation(fixture,observed)});
  }
  return {format:1,suiteHash,isolation,results,ok:results.every(row=>row.ok)};
}

async function runOnSnapshot(Sandbox,snapshotId) {
  assert.match(snapshotId,/^snap_[a-zA-Z0-9_-]+$/,'Expected a snapshot ID');
  const vm=await Sandbox.create({source:{type:'snapshot',snapshotId},resources:{vcpus:1},
    persistent:false,networkPolicy:'deny-all',ports:[],timeout:600000});
  try {return await runRunnerRegression(vm,{snapshotId});}
  finally {await vm.stop();}
}

function completeObservation(fixture,value) {
  if (value?.status!==fixture.expected) return false;
  if (fixture.expected.endsWith('-error')) return true;
  const count=fixture.total || fixture.answers.length;
  if (!Array.isArray(value.outcomes) || value.outcomes.length!==count || !value.outcomes.every(bit=>typeof bit==='boolean')) return false;
  if (!fixture.total && value.lines!==count) return false;
  return (fixture.expected==='passed')===value.outcomes.every(Boolean);
}

export function compareRunnerReports(before,after) {
  const differences=[];
  for (const [side,report] of [['before',before],['after',after]]) {
    if (report?.format!==1 || report.suiteHash!==suiteHash) differences.push({side,issue:'fixture-suite-mismatch'});
    const ids=report?.results?.map(row=>row.id);
    if (!isDeepStrictEqual(ids,fixtures.map(f=>f.id))) differences.push({side,issue:'case-inventory-mismatch'});
    const isolation=report?.isolation;
    if (!isolation?.snapshotId || isolation.networkPolicy!=='deny-all' || isolation.persistent!==false ||
        isolation.vcpus!==1 || isolation.publicPorts!==0 || !Number.isFinite(isolation.leaseMs) || isolation.leaseMs<=0) {
      differences.push({side,issue:'isolation-declaration-mismatch'});
    }
  }
  for (const fixture of fixtures) {
    const left=before?.results?.find(row=>row.id===fixture.id);
    const right=after?.results?.find(row=>row.id===fixture.id);
    const semantics=row=>row?.evidence && {observed:row.observed,stage:row.evidence.stage,
      supervisorExitCode:row.evidence.supervisorExitCode,studentExitCode:row.evidence.studentExitCode,
      timedOut:Boolean(row.evidence.timedOut)};
    if (!left?.evidence || !right?.evidence || !completeObservation(fixture,left.observed) ||
        !completeObservation(fixture,right.observed) || !isDeepStrictEqual(semantics(left),semantics(right))) {
      differences.push({id:fixture.id,expected:fixture.expected,before:semantics(left) ?? null,after:semantics(right) ?? null});
    }
  }
  return {format:1,suiteHash,ok:differences.length===0,differences};
}

async function selfTest() {
  const sandbox={sourceSnapshotId:'local-fixture',networkPolicy:'deny-all',persistent:false,vcpus:1,routes:[],timeout:90000};
  let count=0;
  sandbox.writeFiles=async ([file])=>{
    assert.equal(file.path,'/vercel/sandbox/request.json');
    assert.deepEqual(JSON.parse(file.content),fixtures[count].request);
  };
  sandbox.runCommand=async command=>{
    assert.deepEqual(command,{cmd:'python3',args:['/opt/rl-supervisor.py'],sudo:true});
    const f=fixtures[count++];
    let raw={exit_code:0,stage:'run'};
    if (f.expected.endsWith('-error')) raw={exit_code:1,stage:f.expected==='compile-error'?'compile':'run'};
    else if (f.total) {
      const cases=Array.from({length:f.total},(_,i)=>({pass:f.expected==='passed'||i===0}));
      raw.verified={total:f.total,passed:cases.filter(c=>c.pass).length,pass:cases.every(c=>c.pass),cases};
    } else raw.stdout=(f.expected==='passed'?f.answers:f.answers.map(()=>[])).map(answer=>JSON.stringify(answer)).join('\n');
    return {exitCode:0,stdout:async()=>JSON.stringify(raw)};
  };
  const report=await runRunnerRegression(sandbox,{snapshotId:'local-fixture'});
  assert.ok(report.ok);assert.equal(count,fixtures.length);assert.ok(compareRunnerReports(report,report).ok);
  const changed=structuredClone(report);
  changed.results[0].observed.outcomes[0]=false;
  assert.ok(!compareRunnerReports(report,changed).ok);
  delete changed.results[0].observed.outcomes;
  assert.ok(!compareRunnerReports(changed,changed).ok);
  await assert.rejects(runRunnerRegression({...sandbox,networkPolicy:'allow-all'},{snapshotId:'local-fixture'}));
  assert.equal(count,fixtures.length,'Isolation mismatch must stop before any writes or commands');
  let stopped=false;
  await assert.rejects(runOnSnapshot({create:async options=>{
    assert.deepEqual(options,{source:{type:'snapshot',snapshotId:'snap_fixture'},resources:{vcpus:1},
      persistent:false,networkPolicy:'deny-all',ports:[],timeout:600000});
    return {...sandbox,sourceSnapshotId:'snap_fixture',writeFiles:async()=>{throw Error('fixture write failure');},stop:async()=>{stopped=true;}};
  }},'snap_fixture'),/fixture write failure/);
  assert.ok(stopped,'A failed run must stop its owned sandbox');
  console.log(JSON.stringify({localFixtureTest:'passed',cases:count,suiteHash}));
}

// Node may resolve /var to /private/var in the module URL while preserving the
// spelling used at the command line in argv. stdin and imported modules have no CLI work.
const mainPath=process.argv[1] && await realpath(process.argv[1]).catch(()=>null);
if (mainPath && mainPath===await realpath(fileURLToPath(import.meta.url))) {
  const [op,...paths]=process.argv.slice(2);
  if (op==='self-test' && paths.length===0) await selfTest();
  else if (op==='run' && paths.length===2) {
    const [snapshotId,path]=paths;
    const require=createRequire(new URL('../web/package.json',import.meta.url));
    const {Sandbox}=require('@vercel/sandbox');
    await mkdir(dirname(resolve(path)),{recursive:true});
    const report=await runOnSnapshot(Sandbox,snapshotId);
    report.execution={provider:'Vercel Sandbox',inputOrigin:'fixed synthetic regression fixtures',stopAcknowledged:true};
    await writeFile(path,JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify({ok:report.ok,report:path,stopped:true}));
    if (!report.ok) process.exitCode=1;
  } else if (op==='compare' && paths.length===2) {
    const [before,after]=await Promise.all(paths.map(async p=>JSON.parse(await readFile(p,'utf8'))));
    const verdict=compareRunnerReports(before,after);
    console.log(JSON.stringify(verdict,null,2));
    if (!verdict.ok) process.exitCode=1;
  } else throw Error('Use self-test, run SNAPSHOT_ID REPORT.json, or compare OLD.json NEW.json.');
}
