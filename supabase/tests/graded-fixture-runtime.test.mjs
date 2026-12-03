// Offline SDK-adapter contract. No credentials, VM or Supabase connection required.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {publicSuite,suite} from '../../web/lib/tasks.js';
import {gradedFixtures} from './graded-fixtures.mjs';
import {makeRuntime} from './graded-fixture-runtime.mjs';

const require = createRequire(new URL('../../web/package.json',import.meta.url));
const {Sandbox} = require('@vercel/sandbox');
const snapshotId = 'snap_fixture';
const options = {source:{type:'snapshot',snapshotId},resources:{vcpus:1},timeout:90000,persistent:false,networkPolicy:'deny-all'};
const command = {cmd:'python3',args:['/opt/rl-supervisor.py'],sudo:true};
const files = (fixture,inputs) => [{path:'/vercel/sandbox/request.json',
  content:Buffer.from(JSON.stringify({task_id:fixture.task_id,language:fixture.language,code:fixture.code,inputs}))}];
const py = gradedFixtures[0];
const samples = publicSuite(py.task_id).map(item => item.input);

function harness(changes={}) {
  let creates=0, stops=0;
  const vm = {sourceSnapshotId:snapshotId,networkPolicy:'deny-all',routes:[],vcpus:1,persistent:false,timeout:90_000,
    async writeFiles(){}, async runCommand(){return {exitCode:0};},
    currentSession(){return {sessionId:'test-session'};},async stop(){stops++;return {id:'test-session'};},
    async listSessions(){return {sessions:[{id:'test-session',status:'stopped'}]};},...changes};
  const counts = {runs:0,stops:0};
  const make = makeRuntime({mode:'vercel',snapshotId,create:async received => {
    assert.deepEqual(received,options);
    creates++;return vm;
  }},counts);
  return {make,counts,creates:()=>creates,stops:()=>stops};
}

test('installed SDK exposes the creation, I/O and session APIs used by the test adapter',() => {
  assert.equal(typeof Sandbox.create,'function');
  for (const method of ['stop','currentSession','listSessions','writeFiles','runCommand'])
    assert.equal(typeof Sandbox.prototype[method],'function',method);
  for (const member of ['sourceSnapshotId','routes','networkPolicy','vcpus','persistent','timeout'])
    assert.equal(typeof Object.getOwnPropertyDescriptor(Sandbox.prototype,member)?.get,'function',member);
});

test('all fixed source templates and repository suites pass exact request checks',async () => {
  const h=harness();
  for (const fixture of gradedFixtures) {
    const cases=fixture.language === 'ros2_python' ? [] : suite(fixture.task_id).map(item=>item.input);
    const runtime=await h.make(options);
    await runtime.writeFiles(files(fixture,cases));
    assert.equal((await runtime.runCommand(command)).exitCode,0);
    await runtime.stop();
  }
  assert.deepEqual(h.counts,{runs:gradedFixtures.length,stops:gradedFixtures.length});
  assert.equal(h.creates(),h.stops());
});

test('rejected configuration, edited source and foreign input never allocate a VM',async () => {
  const h=harness();
  await assert.rejects(h.make({...options,persistent:true}));
  const runtime=await h.make(options);
  await assert.rejects(runtime.writeFiles(files({...py,code:py.code+'\n'},samples)));
  await assert.rejects(runtime.writeFiles(files(py,[{nums:[1],target:1}])));
  assert.equal(h.creates(),0);
});

test('metadata mismatch, command exception and nonzero exit all leave the VM stoppable',async () => {
  const scenarios = [
    {issue:'metadata', changes:{vcpus:2}},
    {issue:'exception', changes:{async runCommand(){throw Error('fixture runner failure');}}},
    {issue:'exit', changes:{async runCommand(){return {exitCode:1};}}}
  ];
  for (const {issue,changes} of scenarios) {
    const h=harness(changes),runtime=await h.make(options);
    try {
      if (issue === 'metadata') await assert.rejects(runtime.writeFiles(files(py,samples)));
      else {
        await runtime.writeFiles(files(py,samples));
        if (issue === 'exception') await assert.rejects(runtime.runCommand(command),/fixture runner failure/);
        else assert.equal((await runtime.runCommand(command)).exitCode,1);
      }
    } finally {await runtime.stop();}
    assert.equal(h.stops(),1);
    assert.equal(h.counts.stops,1);
  }
});

test('stop requires readback of the same stopped session',async () => {
  const h=harness({async listSessions(){return {sessions:[{id:'other-session',status:'stopped'}]};}});
  const runtime=await h.make(options);
  await runtime.writeFiles(files(py,samples));
  await assert.rejects(runtime.stop());
  assert.equal(h.stops(),1);
  assert.equal(h.counts.stops,0);
});
