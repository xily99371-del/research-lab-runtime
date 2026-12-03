import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const base=new URL(process.env.BASE_URL||'http://127.0.0.1:4173').origin;
if(!['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname))throw Error('Use a local preview');
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL});
const errors=[];
const asset=(name,ext='js')=>new RegExp('/assets/'+name+'-[^/?.]+\\.'+ext+'(?:\\?.*)?$');
const materials=asset('course-materials'),tools=asset('learning-tools'),account=asset('account-client'),mathCss=asset('math-style','css');
async function guest(){
 const page=await browser.newPage();
 const requests=[];
 page.on('pageerror',err=>errors.push(err.message));
 page.on('request',req=>requests.push(req.url()));
 await page.route('**/api/config',r=>r.fulfill({json:{supabaseUrl:base,supabaseKey:'local-only',runnerConfigured:true}}));
 return {page,requests};
}
try{
 const {page,requests}=await guest();
 await page.goto(base);
 await page.getByRole('button',{name:'开始起点诊断',exact:true}).click();
 await page.locator('[data-retrieval-stage="diagnostic"]').waitFor();
 await page.waitForLoadState('networkidle');
 for(const file of [tools,materials,account,mathCss])assert.equal(requests.some(url=>file.test(url)),false,String(file));

 let stylesOffline=true;
 await page.route(mathCss,route=>stylesOffline?route.abort('failed'):route.continue());
 await page.locator('nav [data-page=code]').click();
 const retry=page.getByRole('button',{name:'重试加载',exact:true});
 await retry.waitFor();
 stylesOffline=false;
 await retry.click();
 await page.getByLabel('选择评测题',{exact:true}).waitFor();
 assert.ok(requests.some(url=>tools.test(url)));
 assert.equal(requests.some(url=>materials.test(url)),false);
 assert.equal(requests.some(url=>account.test(url)),false);

 let interrupted=true,tries=0;
 await page.route(materials,route=>{tries++;return interrupted?route.abort('failed'):route.continue();});
 await page.locator('nav [data-page=courses]').click();
 await retry.waitFor();
 interrupted=false;
 await retry.click();
 await page.locator('.course-item').first().waitFor();
 assert.equal(await page.locator('.learn-course-list .course-item').count(),96);
 assert.ok(tries>=2,'重试必须重新获取课材');
 assert.equal(new URL(page.url()).hash,'#courses');
 const loadedAfterRetry=tries;
 await page.locator('nav [data-page=code]').click();
 await page.getByLabel('选择评测题',{exact:true}).waitFor();
 await page.locator('nav [data-page=courses]').click();
 await page.locator('.course-item').first().waitFor();
 assert.equal(tries,loadedAfterRetry);
 assert.equal(requests.some(url=>account.test(url)),false);
 const courseTitle=await page.locator('.learn-main h2').innerText();
 await page.getByRole('button',{name:'加入周计划',exact:true}).click();
 await page.locator('nav [data-page=weeks]').click();
 await page.getByText(courseTitle+'｜入口检查',{exact:true}).waitFor();

 const authRequest=page.waitForRequest(account);
 await page.route('**/auth/v1/token*',r=>r.fulfill({status:400,json:{error:'invalid_grant',error_description:'local test'}}));
 await page.locator('#auth-open').click();
 await page.locator('#email').fill('fixture@example.invalid');
 await page.locator('#password').fill('local-test-only');
 await page.locator('#auth-form [type=submit]').click();
 await authRequest;

 // A late course import must not replace the active page, even on rejection.
 for(const outcome of ['success','failure']){
  const {page:race}=await guest();
  const release=Promise.withResolvers();
  await race.route(materials,async route=>{
   await release.promise;
   return outcome==='success'?route.continue():route.abort('failed');
  });
  await race.goto(base);
  await race.getByRole('button',{name:'开始起点诊断',exact:true}).waitFor();
  const pending=race.waitForRequest(materials);
  await race.locator('nav [data-page=courses]').click();
  await pending;
  await race.locator('nav [data-page=papers]').click();
  const note=race.locator('#record-papers-title');
  await note.fill('留在论文笔记的输入');
  release.resolve();
  await race.waitForLoadState('networkidle');
  assert.equal(new URL(race.url()).hash,'#papers');
  assert.equal(await note.inputValue(),'留在论文笔记的输入');
  assert.equal(await race.getByRole('button',{name:'重试加载',exact:true}).count(),0);
  await race.close();
 }
 assert.deepEqual(errors,[]);
 console.log('Guest dashboard, on-demand code and course modules, failed-import retry, and navigation during pending imports passed.');
}finally{await browser.close();}
