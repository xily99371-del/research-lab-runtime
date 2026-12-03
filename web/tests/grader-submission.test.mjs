import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import test from 'node:test';
import {Sandbox} from '@vercel/sandbox';
import evaluate from '../api/evaluate.js';
import {reference, ROS} from '../lib/tasks.js';

const localUrl = 'https://grader.test.invalid';
const signingKey = 'ab'.repeat(32);
const job = '10000000-0000-4000-8000-000000000001';
const token = 'Bearer local-test';

for (const task of ['two_sum', 'recall_at_k', ...ROS]) {
  test('formal submission claims, runs and signs ' + task, async t => {
    const ros = ROS.includes(task);
    const language = ros ? 'ros2_python' : 'python';
    const code = '# local fixture';
    const originalEnv = {};
    const config = {SUPABASE_URL:localUrl, SUPABASE_ANON_KEY:'test', SANDBOX_SNAPSHOT_ID:'test', GRADER_SIGNING_KEY:signingKey};
    for (const [key, value] of Object.entries(config)) {
      originalEnv[key] = process.env[key];
      process.env[key] = value;
    }
    t.after(() => {
      for (const [key, value] of Object.entries(originalEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    });

    const calls = [];
    t.mock.method(globalThis, 'fetch', async (address, options) => {
      assert.equal(options.headers.Authorization, token);
      const {origin, pathname} = new URL(address);
      assert.equal(origin, localUrl);
      calls.push(pathname);
      if (pathname === '/auth/v1/user') return Response.json({id:'learner'});
      const body = JSON.parse(options.body);
      if (pathname === '/rest/v1/rpc/rl_claim_job') {
        assert.deepEqual(body, {p_task:task, p_language:language, p_source:code});
        return Response.json(job);
      }
      assert.equal(pathname, '/rest/v1/rpc/rl_finish_job');
      assert.equal(body.p_id, job);
      assert.equal(JSON.parse(body.p_payload).status, 'passed');
      const signature = createHmac('sha256', Buffer.from(signingKey, 'hex')).update(job + ':' + body.p_payload).digest('hex');
      assert.equal(signature, body.p_signature);
      return Response.json(true);
    });

    let raw;
    t.mock.method(Sandbox, 'create', async options => {
      assert.equal(options.networkPolicy, 'deny-all');
      assert.equal(options.persistent, false);
      return {
        async writeFiles([file]) {
          assert.equal(file.path, '/vercel/sandbox/request.json');
          const request = JSON.parse(file.content.toString());
          assert.equal(request.task_id, task);
          assert.equal(request.code, code);
          assert.equal(request.language, language);
          if (ros) {
            assert.deepEqual(request.inputs, []);
            raw = {exit_code:0, verified:{pass:true, passed:1, total:1, cases:[{name:'stub ROS probe',pass:true}]}};
          } else {
            assert.ok(request.inputs.length > 1);
            raw = {exit_code:0, stdout:request.inputs.map(input => JSON.stringify(reference(task, input))).join('\n')};
          }
        },
        async runCommand(options) {
          calls.push(options.args[0]);
          return {exitCode:0, stdout:async () => JSON.stringify(raw)};
        },
        async stop() { calls.push('stop'); }
      };
    });

    const result = {
      setHeader() {},
      status(code) { this.code = code; return this; },
      json(value) { this.body = value; }
    };
    await evaluate({method:'POST', headers:{authorization:token}, body:{task_id:task, language, code, mode:'submit'}}, result);
    assert.equal(result.code, 200);
    assert.equal(result.body.pass, true);
    assert.equal(result.body.persisted, true);
    assert.deepEqual(calls, ['/auth/v1/user', '/rest/v1/rpc/rl_claim_job', '/opt/rl-supervisor.py', 'stop', '/rest/v1/rpc/rl_finish_job']);
  });
}

for(const outcome of ['launch unknown','stop unknown']){
  test('formal grade records uncertain runtime cleanup: '+outcome,async t=>{
    const config={SUPABASE_URL:localUrl,SUPABASE_ANON_KEY:'test',SANDBOX_SNAPSHOT_ID:'test',GRADER_SIGNING_KEY:signingKey};
    for(const [name,value] of Object.entries(config)){
      const original=process.env[name];process.env[name]=value;
      t.after(()=>{if(original===undefined)delete process.env[name];else process.env[name]=original;});
    }
    let signedReport;
    t.mock.method(globalThis,'fetch',async (url,options)=>{
      const path=new URL(url).pathname;
      if(path==='/auth/v1/user')return Response.json({id:'tester'});
      if(path==='/rest/v1/rpc/rl_claim_job')return Response.json(job);
      assert.equal(path,'/rest/v1/rpc/rl_finish_job');
      const body=JSON.parse(options.body);
      const digest=createHmac('sha256',Buffer.from(signingKey,'hex')).update(job+':'+body.p_payload).digest('hex');
      assert.equal(body.p_signature,digest);
      signedReport=JSON.parse(body.p_payload);
      return Response.json(true);
    });
    t.mock.method(Sandbox,'create',async()=>{
      if(outcome==='launch unknown')throw Error('launch unconfirmed');
      let inputs;
      return {
        async writeFiles([file]){inputs=JSON.parse(file.content.toString()).inputs;},
        async runCommand(){
          const stdout=inputs.map(input=>JSON.stringify(reference('two_sum',input))).join('\n');
          return {exitCode:0,stdout:async()=>JSON.stringify({exit_code:0,stdout})};
        },
        async stop(){throw Error('stop unconfirmed');}
      };
    });
    const res={setHeader(){},status(n){this.http=n;return this;},json(data){this.result=data;}};
    await evaluate({method:'POST',headers:{authorization:token},body:{task_id:'two_sum',language:'python',code:'# fixed fixture'}},res);
    assert.equal(res.http,200);
    assert.equal(res.result.persisted,true);
    assert.equal(signedReport.runner_release_pending,true);
    assert.equal(signedReport.status,outcome==='launch unknown'?'error':'passed');
    assert.equal(signedReport.pass,outcome==='stop unknown');
  });
}
