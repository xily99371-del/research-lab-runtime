// In local mode Python runs a checked-in constant, while C++ and ROS simulate
// supervisor responses. Bridge and authorized SDK modes run all languages in the VM.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {publicSuite, reference, suite} from '../../web/lib/tasks.js';
import {gradedFixtures} from './graded-fixtures.mjs';
import {createBridgeSandbox} from './runner-bridge.mjs';

const rosTotals = {ros_topic:5, ros_service:5, ros_action:4, ros_tf:4};

export function findFixture(body) {
  return gradedFixtures.find(f => f.task_id === body.task_id && f.language === body.language && f.code === body.code);
}

function fixtureReply(fixture, inputs) {
  if (fixture.language === 'python') {
    const program = fixture.code + '\nimport json, sys\nfor item in json.load(sys.stdin):\n    print(json.dumps(solve(item)))';
    const result = spawnSync('python3', ['-I', '-c', program], {
      input:JSON.stringify(inputs), encoding:'utf8', timeout:5000, maxBuffer:64*1024, env:{PATH:process.env.PATH}
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 0);
    return {exit_code:0, stage:'run', stdout:result.stdout};
  }
  if (fixture.language === 'cpp') {
    return {exit_code:0, stage:'run', stdout:inputs.map(input => JSON.stringify(reference(fixture.task_id, input))).join('\n')};
  }
  const total = rosTotals[fixture.task_id];
  const cases = Array.from({length:total}, (_, i) => ({name:'Local contract fixture '+(i+1), pass:true}));
  return {exit_code:0, stage:'run', verified:{total, passed:total, pass:true, cases}};
}

function validateInputs(fixture, inputs) {
  if (fixture.language === 'ros2_python') return assert.deepEqual(inputs,[]);
  const samples = publicSuite(fixture.task_id).map(item => item.input);
  assert.ok(Array.isArray(inputs) && [samples.length,suite(fixture.task_id).length].includes(inputs.length));
  assert.deepEqual(inputs.slice(0,samples.length),samples);
  for (const item of inputs) {
    if (fixture.task_id === 'quaternion_rotate') {
      assert.deepEqual(Object.keys(item).sort(),['q','v']);
      assert.ok(item.q.length === 4 && item.v.length === 3 && [...item.q,...item.v].every(Number.isFinite));
    } else {
      assert.deepEqual(Object.keys(item).sort(),['nums','target']);
      assert.ok(Number.isSafeInteger(item.target) && Array.isArray(item.nums) && item.nums.length <= 1024);
      assert.ok(item.nums.every(Number.isSafeInteger));
    }
  }
}

async function stopAndConfirm(vm) {
  const stopped = await vm.stop();
  const id = vm.currentSession().sessionId;
  assert.ok(id && stopped.id === id, 'Stop response did not identify the active test session');
  for (let attempt = 0; attempt < 10; attempt++) {
    const {sessions} = await vm.listSessions({limit:1});
    assert.equal(sessions[0]?.id,id);
    if (sessions[0].status === 'stopped') return;
    assert.ok(['running','stopping'].includes(sessions[0].status),'Unexpected final session status');
    await delay(400);
  }
  throw Error('The test sandbox did not confirm stopped');
}

export function makeRuntime({mode, directory, snapshotId, create}, counts) {
  return async options => {
    assert.deepEqual(options, {
      source:{type:'snapshot', snapshotId}, resources:{vcpus:1},
      timeout:90000, persistent:false, networkPolicy:'deny-all'
    });
    const bridge = mode === 'bridge' && await createBridgeSandbox(options, {directory});
    let vm;
    let fixture, inputs;
    return {
      async writeFiles(files) {
        assert.equal(files.length, 1);
        assert.equal(files[0].path, '/vercel/sandbox/request.json');
        assert.ok(Buffer.isBuffer(files[0].content) && files[0].content.length <= 100_000);
        const request = JSON.parse(files[0].content.toString());
        assert.deepEqual(Object.keys(request).sort(), ['code','inputs','language','task_id']);
        fixture = findFixture(request);
        assert.ok(fixture, 'unexpected source or task');
        inputs = request.inputs;
        validateInputs(fixture,inputs);
        if (bridge) await bridge.writeFiles(files);
        if (mode === 'vercel') {
          vm = await create(options);
          assert.equal(vm.sourceSnapshotId,snapshotId);
          assert.equal(vm.networkPolicy,'deny-all');
          assert.deepEqual(vm.routes,[]);
          assert.equal(vm.vcpus,1);
          assert.equal(vm.persistent,false);
          assert.equal(vm.timeout,options.timeout);
          await vm.writeFiles(files);
        }
      },
      async runCommand(command) {
        assert.deepEqual(command, {cmd:'python3', args:['/opt/rl-supervisor.py'], sudo:true});
        assert.ok(fixture);
        counts.runs++;
        if (bridge) return bridge.runCommand(command);
        if (vm) return vm.runCommand(command);
        const result = fixtureReply(fixture, inputs);
        return {exitCode:0, stdout:async () => JSON.stringify(result)};
      },
      async stop() {
        if (bridge) await bridge.stop();
        if (vm) await stopAndConfirm(vm);
        counts.stops++;
      }
    };
  };
}
