// The two accounts and all Supabase responses live in this local browser test.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {emptyState} from '../src/state.js';

const base=new URL(process.env.BASE_URL || 'http://127.0.0.1:4173').origin;
if(!['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname))throw Error('Use a local preview');
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || process.env.CHROME_CHANNEL});
const pack=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const accounts=['a','b'].map((name,i)=>{
  const id='11111111-1111-4111-8111-11111111111'+i;
  const user={id,email:name+'@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{provider:'email'},user_metadata:{},identities:[],created_at:new Date().toISOString()};
  const token=[pack({alg:'HS256',typ:'JWT'}),pack({sub:id,exp:Math.ceil(Date.now()/1000)+3600,role:'authenticated'}),'cWE'].join('.');
  const data=emptyState();data.drafts['two_sum-python']='baseline';
  return {user,token,version:1,data};
});
try {
  const page=await browser.newPage();
  const errors=[];
  let configMode='online',workspaceRequests=0;
  const pendingConfig=Promise.withResolvers();
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',dialog=>dialog.accept());
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==base)return route.abort();
    const reply=value=>route.fulfill({json:value});
    const account=accounts.find(a=>'Bearer '+a.token===req.headers().authorization);
    if(url.pathname==='/api/config'){
      if(configMode==='slow-503'){
        await pendingConfig.promise;
        return route.fulfill({status:503,body:'local fixture unavailable'});
      }
      if(configMode==='offline')return route.abort('internetdisconnected');
      return reply({supabaseUrl:base,supabaseKey:'local-fixture',runnerConfigured:true});
    }
    if(url.pathname.startsWith('/rest/v1/'))workspaceRequests++;
    if(url.pathname==='/auth/v1/token'){
      const a=accounts.find(a=>a.user.email===req.postDataJSON().email);
      return reply({access_token:a.token,refresh_token:'local-only',token_type:'bearer',expires_in:3600,user:a.user});
    }
    if(url.pathname==='/auth/v1/user')return reply(account.user);
    if(url.pathname==='/auth/v1/logout')return route.fulfill({status:204,body:''});
    if(url.pathname==='/rest/v1/user_workspace')return reply([{payload:account.data,version:account.version}]);
    if(url.pathname==='/rest/v1/rpc/rl_save_workspace'){
      const body=req.postDataJSON();
      if(body.p_expected!==account.version)return reply({ok:false,version:account.version,payload:account.data});
      account.data=body.p_payload;
      return reply({ok:true,version:++account.version});
    }
    if(url.pathname==='/rest/v1/rl_jobs'||url.pathname==='/rest/v1/rpc/rl_passed_task_ids')return reply([]);
    if(url.pathname==='/api/evaluate')return reply({mode:'sample',stage:'run',status:'passed',pass:true,score:100,stderr:'A_PRIVATE_SAMPLE'});
    return route.continue();
  });
  const cacheAt=(account,version)=>page.waitForFunction(([id,v])=>JSON.parse(localStorage.getItem('research-lab-v34:'+id)||'{}').version===v,[account.user.id,version]);
  await page.goto(base);
  async function login(a){
    await page.locator('#auth-open').click();
    await page.locator('#email').fill(a.user.email);
    await page.locator('#password').fill('synthetic-test');
    await page.locator('#auth-form [type=submit]').click();
    await cacheAt(a,1);
  }
  const [alice,bob]=accounts;
  await login(alice);
  await page.locator('nav [data-page=code]').click();
  await page.getByLabel('选择评测题').selectOption('two_sum');
  // Another device saves after Alice loaded version 1, before her draft is sent.
  alice.data.drafts['two_sum-python']='peer draft';
  alice.data.papers.push({id:'peer',title:'paper on the other device'});
  alice.version++;
  await page.locator('#code-editor').fill('local conflict winner');
  await page.getByRole('button',{name:'运行公开样例',exact:true}).click();
  await page.locator('#sample-result').getByText('A_PRIVATE_SAMPLE',{exact:true}).waitFor();
  await page.locator('nav [data-page=account]').click();
  await page.getByRole('button',{name:'冲突字段采用本机值'}).click();
  await cacheAt(alice,3);
  assert.equal(alice.data.drafts['two_sum-python'],'local conflict winner');
  assert.equal(alice.data.papers[0].id,'peer');
  await page.locator('#logout').click();
  await login(bob);
  await page.locator('nav [data-page=code]').click();
  await page.getByLabel('选择评测题').selectOption('two_sum');
  assert.match(await page.locator('#sample-result').innerText(),/尚未运行/);
  await page.locator('nav [data-page=account]').click();
  const file=page.locator('#page input[type=file]');
  const upload=data=>file.setInputFiles({name:'legacy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  const oversized=emptyState();oversized.drafts.x='研'.repeat(670000);
  await upload(oversized);
  await page.locator('#banner').filter({hasText:'2,000,000'}).waitFor();
  assert.equal(bob.version,1);
  const valid=emptyState();
  valid.drafts['two_sum-python']='B_PRIVATE_BEFORE_RECONNECT';
  valid.papers=Array.from({length:2030},(_,i)=>({id:String(i),title:'note'}));
  await page.evaluate(()=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key.startsWith('research-lab-v34:') && value.includes('"2029"'))throw new DOMException('test quota','QuotaExceededError');
      return original.call(this,key,value);
    };
    window.restoreStorage=()=>{Storage.prototype.setItem=original;};
  });
  await upload(valid);
  await page.locator('#banner').filter({hasText:'当前工作区已保留'}).waitFor();
  assert.equal(bob.version,1);
  assert.equal(await page.evaluate(id=>JSON.parse(localStorage.getItem('research-lab-v34:'+id)).data.drafts['two_sum-python'],bob.user.id),'baseline');
  await page.evaluate(()=>window.restoreStorage());
  await upload(valid);
  await cacheAt(bob,2);
  assert.equal(bob.data.papers.length,2030);
  const downloaded=page.waitForEvent('download');
  await page.getByRole('button',{name:'导出学习工作区备份'}).click();
  const backup=JSON.parse(await readFile(await (await downloaded).path(),'utf8'));
  assert.equal(backup.scope,'user_workspace');
  assert.deepEqual(backup.data,bob.data);

  // Bob has a valid browser session. The public catalogue stays usable while
  // config is unavailable, but every local edit must stay in the guest cache.
  const guest=emptyState();guest.drafts['two_sum-python']='existing guest draft';
  await page.evaluate(data=>localStorage.setItem('research-lab-v34:guest',JSON.stringify({data})),guest);
  await page.addInitScript(()=>{
    window.workspaceAccess=[];
    for(const method of ['getItem','setItem']){
      const original=Storage.prototype[method];
      Storage.prototype[method]=function(key,...args){
        if(key.startsWith('research-lab-v34:'))window.workspaceAccess.push(key);
        return original.call(this,key,...args);
      };
    }
  });
  const priorRequests=workspaceRequests;
  configMode='slow-503';
  await page.goto(base+'/?qa=reconnect',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'开始起点诊断'}).waitFor();
  await page.locator('nav [data-page=code]').click();
  await page.getByLabel('选择评测题').selectOption('two_sum');
  const editor=page.locator('#code-editor');
  assert.equal(await editor.inputValue(),'existing guest draft');
  await editor.fill('offline guest edit');
  pendingConfig.resolve();
  const retry=page.getByRole('button',{name:'重试账户连接'});
  await retry.waitFor();
  assert.match(await page.locator('#banner').innerText(),/本机访客工作区/);
  configMode='offline';
  await retry.click();
  await retry.waitFor();
  const touched=await page.evaluate(()=>[...new Set(window.workspaceAccess)]);
  assert.deepEqual(touched,['research-lab-v34:guest']);
  assert.equal(workspaceRequests,priorRequests);
  assert.equal(await editor.inputValue(),'offline guest edit');
  await page.evaluate(()=>{
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,...args){
      if(key==='research-lab-v34:guest')throw new DOMException('test quota','QuotaExceededError');
      return write.call(this,key,...args);
    };
    window.restoreGuestStorage=()=>{Storage.prototype.setItem=write;};
  });
  await editor.fill('offline guest edit during quota');
  configMode='online';
  await retry.click();
  await page.locator('#banner').filter({hasText:'访客草稿尚未写入本机'}).waitFor();
  assert.equal(await editor.inputValue(),'offline guest edit during quota');
  assert.equal(workspaceRequests,priorRequests);
  await page.evaluate(()=>window.restoreGuestStorage());
  await retry.click();
  await page.locator('#identity').filter({hasText:bob.user.email}).waitFor();
  await page.waitForFunction(()=>document.querySelector('#code-editor')?.value==='B_PRIVATE_BEFORE_RECONNECT');
  assert.equal(bob.version,2);
  assert.deepEqual(bob.data,backup.data);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('research-lab-v34:guest')).data.drafts['two_sum-python']),'offline guest edit during quota');
  assert.equal(await page.evaluate(id=>window.workspaceAccess.includes('research-lab-v34:'+id),alice.user.id),false);

  // Retrying an unavailable account service must also keep the recovery link
  // usable if the learner browses public pages before the connection returns.
  configMode='offline';
  const recovery=new URLSearchParams({access_token:bob.token,refresh_token:'local-only',token_type:'bearer',expires_in:'3600',type:'recovery'});
  await page.goto(base+'/?qa=recovery#'+recovery);
  await retry.waitFor();
  await page.locator('nav [data-page=courses]').click();
  await page.locator('.brand').click();
  assert.equal(new URL(page.url()).hash.slice(1),recovery.toString());
  configMode='online';
  await retry.click();
  await page.getByRole('dialog',{name:'设置新密码'}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Workspace conflict, account isolation, backup, delayed config, HTTP 503, offline retry, and restored session passed.');
} finally {await browser.close();}
