import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {Sandbox} from '@vercel/sandbox';
import evaluate from '../api/evaluate.js';
import {reference} from '../lib/tasks.js';

const id='10000000-0000-4000-8000-000000000002';
const request={method:'POST',headers:{authorization:'Bearer local-test'},body:{task_id:'two_sum',language:'python',code:'# reference fixture',mode:'sample'}};

function setup(t,{claim=()=>Response.json(id),launchFails=false,runFails=false,stopFails=false,releaseFails=false}={}) {
  const events=[];
  const env={SUPABASE_URL:'http://127.0.0.1:1',SUPABASE_ANON_KEY:'test',SANDBOX_SNAPSHOT_ID:'local-test'};
  for(const [name,value] of Object.entries(env)){
    const previous=process.env[name];process.env[name]=value;
    t.after(()=>{if(previous===undefined)delete process.env[name];else process.env[name]=previous;});
  }
  let claimedHash,proof,inputs;
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    const {origin,pathname}=new URL(url);
    assert.equal(origin,env.SUPABASE_URL);
    const rpc=pathname.split('/').at(-1);
    events.push(rpc);
    if(rpc==='user')return Response.json({id:'tester'});
    const params=JSON.parse(body);
    if(rpc==='rl_claim_sample'){
      assert.deepEqual(Object.keys(params).sort(),['p_language','p_task','p_token_hash']);
      claimedHash=params.p_token_hash;
      assert.match(claimedHash,/^[0-9a-f]{64}$/);
      return claim();
    }
    assert.equal(rpc,'rl_release_sample');
    assert.equal(params.p_id,id);
    proof=params.p_token;
    assert.equal(createHash('sha256').update(proof,'utf8').digest('hex'),claimedHash);
    return Response.json(!releaseFails);
  });
  t.mock.method(Sandbox,'create',async()=>{
    events.push('create');
    if(launchFails) throw new Error('unconfirmed creation');
    return {
      async writeFiles([file]) {inputs=JSON.parse(file.content.toString()).inputs;},
      async runCommand() {
        events.push('run');
        if(runFails)throw new Error('fixed transport error');
        const stdout=inputs.map(input=>JSON.stringify(reference('two_sum',input))).join('\n');
        return {exitCode:0,stdout:async()=>JSON.stringify({exit_code:0,stdout})};
      },
      async stop() {events.push('stop');if(stopFails)throw new Error('unconfirmed stop');}
    };
  });
  async function send(req=request) {
    const res={setHeader(){},status(n){this.http=n;return this;},json(value){this.body=value;}};
    await evaluate(req,res);
    for(const privateValue of [claimedHash,proof]){
      if(privateValue)assert.ok(!JSON.stringify(res.body).includes(privateValue));
    }
    return res;
  }
  return {events,send};
}

test('sample claims a slot, grades public data and releases only after the VM stops',async t=>{
  const {events,send}=setup(t);const res=await send();
  assert.equal(res.http,200);assert.equal(res.body.pass,true);assert.equal(res.body.mode,'sample');
  assert.ok(!Object.hasOwn(res.body,'id') && !Object.hasOwn(res.body,'persisted'));
  assert.deepEqual(events,['user','rl_claim_sample','create','run','stop','rl_release_sample']);
});

for(const [code,status] of [['PGR01',429],['42501',403],['22023',400],['PGRST202',503]]){
  test('claim '+code+' reports HTTP '+status+' before allocation',async t=>{
    const {events,send}=setup(t,{claim:()=>Response.json({code,message:'fixture'},{status:400})});
    assert.equal((await send()).http,status);assert.deepEqual(events,['user','rl_claim_sample']);
  });
}

test('sample execution failure releases a confirmed stopped VM and keeps no grade',async t=>{
  const {events,send}=setup(t,{runFails:true});const res=await send();
  assert.equal(res.http,503);assert.deepEqual(events.slice(-2),['stop','rl_release_sample']);
});

for(const reason of ['launchFails','stopFails','releaseFails']){
  test('a sample with '+reason+' keeps a finite recovery lease',async t=>{
    const {events,send}=setup(t,{[reason]:true});const res=await send();
    assert.equal(res.http,reason==='launchFails'?503:200);
    assert.match(res.body.warning || res.body.error,/回收/);
    assert.equal(events.includes('rl_release_sample'),reason==='releaseFails');
  });
}

test('malformed submission returns 400 without a claim',async t=>{
  const {events,send}=setup(t);const res=await send({...request,body:'null'});
  assert.equal(res.http,400);assert.deepEqual(events,['user']);
});
