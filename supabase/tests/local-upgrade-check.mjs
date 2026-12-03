// Called only by local-auth-stack.mjs on a fresh, local fixture database.
import assert from 'node:assert/strict';
import {createHash, createHmac, randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

export async function checkUpgrade({url, account, graderKey, upgrade}) {
  assert.equal(new URL(url).hostname, '127.0.0.1');
  const login = await fetch(url+'/auth/v1/token?grant_type=password', {
    method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(account), redirect:'error'
  });
  assert.equal(login.status, 200);
  const headers = {'content-type':'application/json',authorization:'Bearer '+(await login.json()).access_token};
  async function call(path, body, {allowError = false} = {}) {
    const response = await fetch(url+'/rest/v1/'+path, {
      method:body===undefined?'GET':'POST', headers, body:JSON.stringify(body), redirect:'error'
    });
    const value = await response.json();
    if (allowError) return {status:response.status, value};
    assert.equal(response.ok, true, path+' HTTP '+response.status+', '+(value?.code||''));
    return value;
  }
  const rpc = (name,args={}) => call('rpc/'+name,args);
  const claim = task => rpc('rl_claim_job',{p_task:task,p_language:'python',p_source:'# local synthetic submission'});
  const history = () => call('rl_jobs?select=*&order=created_at.asc');
  const workspace = () => call('user_workspace?select=*');
  async function complete(id, label) {
    const report={status:'passed',score:100,cases:[{name:'synthetic-'+label,pass:true}]};
    const payload=JSON.stringify(report);
    const signature=createHmac('sha256',Buffer.from(graderKey,'hex')).update(id+':'+payload).digest('hex');
    assert.equal(await rpc('rl_finish_job',{p_id:id,p_payload:payload,p_signature:signature}),true);
    return report;
  }

  const initial={progress:{u1:{label:'Synthetic draft'}},notes:['first']};
  const revised={...initial,notes:['first','revised']};
  assert.equal((await rpc('rl_save_workspace',{p_payload:initial,p_expected:0})).version,1);
  assert.equal((await rpc('rl_save_workspace',{p_payload:revised,p_expected:1})).version,2);
  const oldJob=await claim('two_sum'), oldReport=await complete(oldJob,'before');
  const beforeWork=await workspace(), beforeHistory=await history();
  assert.equal(beforeWork.length,1);
  assert.equal(beforeWork[0].version,2);
  assert.deepEqual(beforeWork[0].payload,revised);
  assert.equal(beforeHistory.length,1);
  assert.equal(beforeHistory[0].id,oldJob);
  assert.equal(beforeHistory[0].status,'passed');
  assert.deepEqual(beforeHistory[0].report,oldReport);

  const absent=await call('rpc/rl_passed_task_ids',{},{allowError:true});
  assert.equal(absent.value.code,'PGRST202');
  const unsupported=await call('rpc/rl_claim_job',{
    p_task:'recall_at_k',p_language:'python',p_source:'# local synthetic submission'
  },{allowError:true});
  assert.equal(unsupported.value.message,'Unsupported task');
  await upgrade();

  // PostgREST applies its schema cache notification asynchronously.
  let summary;
  for (let i=0;i<50;i++) {
    summary=await call('rpc/rl_passed_task_ids',{},{allowError:true});
    if(summary.status===200) break;
    assert.equal(summary.value.code,'PGRST202');
    await delay(100);
  }
  assert.equal(summary.status,200);
  assert.deepEqual(summary.value,['two_sum']);
  assert.deepEqual(await workspace(),beforeWork);
  assert.deepEqual(await history(),beforeHistory);
  await complete(await claim('two_sum'),'after-old');
  await complete(await claim('recall_at_k'),'after-new');
  assert.deepEqual(await rpc('rl_passed_task_ids'),['recall_at_k','two_sum']);
  const beforeSamples=await history();
  assert.equal(beforeSamples.length,3);

  // The one pre-upgrade and two post-upgrade formal claims count toward the same rolling window.
  for (let i=0;i<3;i++) {
    const token=randomBytes(32).toString('hex');
    const digest=createHash('sha256').update(token).digest('hex');
    const id=await rpc('rl_claim_sample',{p_task:'two_sum',p_language:'python',p_token_hash:digest});
    assert.equal(await rpc('rl_release_sample',{p_id:id,p_token:token}),true);
  }
  const limited=await call('rpc/rl_claim_sample',{
    p_task:'two_sum',p_language:'python',p_token_hash:'a'.repeat(64)
  },{allowError:true});
  assert.equal(limited.value.code,'PGR01');
  assert.equal(limited.value.message,'Please slow down');
  assert.deepEqual(await history(),beforeSamples);
  assert.deepEqual(await workspace(),beforeWork);
  console.log('Incremental migration verified: unchanged version-2 workspace and signed historical grade; old and expanded tasks claimed and settled; durable summary; 3 sample leases released, seventh shared claim rate-limited, formal history unchanged.');
}
