// Run from the repository root against a migrated loopback Supabase stack:
//   npm ci --prefix web && npm run build --prefix web
//   PLAYWRIGHT_CHANNEL=chrome node supabase/tests/browser-study-resume.mjs
// Export RL_TEST_SUPABASE_URL, RL_TEST_ANON_KEY, RL_TEST_EMAIL and RL_TEST_PASSWORD
// for a fresh, confirmed @example.invalid account. The script starts its own web preview.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer,request} from 'node:http';
import {createRequire} from 'node:module';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {TRAINING_CHAPTERS,readTrainingRecord} from '../../web/src/guided/training-catalog.js';
import {MOCK_FORMS,makeMockPrompts,resolveMockPaper} from '../../web/src/guided/mock-exams.js';

const {chromium}=createRequire(new URL('../../web/package.json',import.meta.url))('playwright');
const upstream=new URL(process.env.RL_TEST_SUPABASE_URL);
assert.ok(upstream.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(upstream.hostname) &&
  upstream.pathname==='/' && !upstream.username && !upstream.password && !upstream.search && !upstream.hash);
const anonKey=process.env.RL_TEST_ANON_KEY, email=process.env.RL_TEST_EMAIL, password=process.env.RL_TEST_PASSWORD;
assert.ok(anonKey && email?.endsWith('@example.invalid') && password);
const chapter=TRAINING_CHAPTERS.find(item=>item.id==='visual-place-retrieval');
const record=workspace=>readTrainingRecord(workspace?.progress,chapter);
const attempts=workspace=>Object.values(workspace?.progress?.__mockPractice__?.attempts || {});
const pathOf=response=>new URL(response.url()).pathname;
const projectCode='# handwritten retrieval draft from desktop';
const firstExamCode='// first paper draft';
const examCode='// independent timed draft';
const revisedCode=examCode+'\n// revised on phone';
const errors=[];
const started=Date.now();
let preview,gateway,browser;

async function startPreview(){
  preview=spawn(process.execPath,[fileURLToPath(new URL('../../web/preview.mjs',import.meta.url))],{
    env:{PORT:'0'},stdio:['ignore','pipe','inherit']
  });
  const lines=createInterface({input:preview.stdout});
  for await(const line of lines){
    const base=line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if(base)return startGateway(base);
  }
  throw Error('Local web preview did not start. Build web/ first.');
}

async function startGateway(previewUrl){
  // Keep the release CSP and use real HTTP all the way to GoTrue and PostgREST.
  // A browser route handler would die with its tab and mask keepalive behavior.
  gateway=createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname==='/api/config'){
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify({supabaseUrl:'http://127.0.0.1:'+gateway.address().port,supabaseKey:anonKey,runnerConfigured:false}));
    }
    const backend=url.pathname.startsWith('/auth/v1/') || url.pathname.startsWith('/rest/v1/');
    const target=backend?upstream:new URL(previewUrl);
    const proxy=request({host:target.hostname,port:target.port,path:url.pathname+url.search,method:req.method,
      headers:{...req.headers,host:target.host}},reply=>{
      res.writeHead(reply.statusCode,reply.headers);reply.pipe(res);
    });
    proxy.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});
    req.pipe(proxy);
  });
  await new Promise((resolve,reject)=>gateway.once('error',reject).listen(0,'127.0.0.1',resolve));
  return 'http://127.0.0.1:'+gateway.address().port;
}

async function openDevice(base,phone){
  const context=await browser.newContext(phone?
    {viewport:{width:390,height:844},isMobile:true,hasTouch:true}:
    {viewport:{width:1280,height:900}});
  assert.deepEqual(await context.storageState(),{cookies:[],origins:[]});
  await context.addInitScript(()=>{
    // Observe Fetch options without capturing any credentials or body content.
    window.testRequests=[];
    const send=window.fetch.bind(window);
    window.fetch=(input,init)=>{
      const url=new URL(input instanceof Request?input.url:input,location.href);
      if(url.origin===location.origin && (url.pathname.startsWith('/rest/v1/') || url.pathname.startsWith('/auth/v1/'))){
        window.testRequests.push({path:url.pathname,keepalive:init?.keepalive===true,
          bytes:typeof init?.body==='string'?new Blob([init.body]).size:0});
      }
      return send(input,init);
    };
  });
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base);
  await page.locator('#auth-open').click();
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  const [auth,row]=await Promise.all([
    page.waitForResponse(r=>pathOf(r)==='/auth/v1/token' && r.request().method()==='POST'),
    readWorkspace(page),
    page.locator('#auth-form [type=submit]').click()
  ]);
  assert.equal(auth.status(),200,'password authentication');
  const {user,access_token}=await auth.json();
  const claims=JSON.parse(Buffer.from(access_token.split('.')[1],'base64url').toString());
  assert.ok(user.id && claims.session_id);
  await page.locator('#logout').waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('#banner')?.textContent.includes('已从云端加载'));
  return {page,userId:user.id,session:claims.session_id,row};
}

async function readWorkspace(page){
  const response=await page.waitForResponse(r=>pathOf(r)==='/rest/v1/user_workspace' && r.request().method()==='GET');
  assert.ok(response.ok(),'workspace GET '+response.status());
  const json=await response.json();
  return Array.isArray(json)?json[0]:json;
}

function click(scope,name){return scope.getByRole('button',{name,exact:true}).click();}

async function savedChange(page,predicate,change){
  const [response]=await Promise.all([
    page.waitForResponse(async r=>{
      if(pathOf(r)!=='/rest/v1/rpc/rl_save_workspace' || !predicate(r.request().postDataJSON().p_payload))return false;
      assert.ok(r.ok(),'save RPC '+r.status());
      // An intervening peer write can legitimately request a versioned merge.
      return (await r.json()).ok===true;
    }),change()
  ]);
  assert.ok(response.ok(),'save RPC '+response.status());
  const result=await response.json();
  assert.equal(result.ok,true,'workspace version was accepted');
  return {workspace:response.request().postDataJSON().p_payload,version:result.version};
}

async function assertFitsPhone(page){
  const width=page.viewportSize().width;
  const layout=await page.evaluate(()=>({viewport:window.innerWidth,content:document.documentElement.scrollWidth}));
  assert.equal(layout.viewport,width,'mobile viewport expanded beyond the device');
  assert.ok(layout.content<=width,'horizontal overflow');
}

try {
  const base=await startPreview();
  browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL});
  const desktop=await openDevice(base,false);
  assert.ok(!record(desktop.row?.payload).stage && attempts(desktop.row?.payload).length===0,'use a fresh synthetic workspace');
  const a=desktop.page;
  // Backdate only the learner-facing project session. The second browser and
  // the timed exam use today's date, while real Auth and DB clocks run normally.
  await a.clock.setFixedTime(new Date(Date.now()-2*86400000));
  await click(a,'开始起点诊断');
  const panel=a.locator('.retrieval-session');
  await panel.locator('input[value="'+chapter.diagnostic.passId+'"]').check();
  await click(panel,'核对起点');await click(panel,'开始空白手写');
  await panel.getByRole('textbox').fill(projectCode);
  await click(panel,'写好了，准备验证');
  await panel.getByRole('textbox').fill(chapter.coding.expected);
  await click(panel,'记录输出，进入面试');
  for(const [index,item] of chapter.interview.entries()){
    await panel.getByLabel(item.question,{exact:true}).fill('desktop reasoning '+index);
    await click(panel,'保存回答，对照要点');
    await click(panel,index+1===chapter.interview.length?'安排次日复习':'下一道追问');
  }
  await click(panel,'返回学习驾驶舱');
  await a.clock.setFixedTime(new Date());
  await click(a,'进入限时模拟');await click(a,'开始计时作答');
  const firstPaper=a.locator('.mock-session');
  await firstPaper.getByText('原卷',{exact:true}).waitFor();
  await firstPaper.getByLabel('写下实现').fill(firstExamCode);
  await click(firstPaper,'准备交卷');await click(firstPaper,'确认交卷并复盘');
  await click(firstPaper,'返回试卷与历史');
  await firstPaper.getByRole('combobox',{name:'试卷',exact:true}).selectOption(MOCK_FORMS[0].id);
  await click(firstPaper,'开始计时作答');
  await firstPaper.getByText('迁移卷',{exact:true}).waitFor();
  const saved=await savedChange(a,w=>attempts(w).some(item=>item.code===examCode),
    ()=>firstPaper.getByLabel('写下实现').fill(examCode));
  const transport=await a.evaluate(()=>window.testRequests);
  const savePath='/rest/v1/rpc/rl_save_workspace';
  assert.ok(transport.some(req=>req.path===savePath && req.keepalive && req.bytes>0 && req.bytes<65536));
  assert.ok(transport.filter(req=>req.path!==savePath).every(req=>!req.keepalive));
  const papers=attempts(saved.workspace);
  assert.equal(papers.length,2);
  const first=papers.find(item=>item.code===firstExamCode);
  const original=papers.find(item=>item.code===examCode), project=record(saved.workspace);
  assert.ok(first.finishedAt && first.paperVersion==='original-v1');
  assert.equal(original.formId,first.formId);
  assert.equal(original.paperVersion,'transfer-v1');
  assert.equal(project.code,projectCode);assert.equal(project.stage,'review');
  assert.ok(Date.parse(project.reviewDue)<=Date.now());
  assert.ok(original.startedAt<=Date.now() && original.deadline>Date.now() && !original.finishedAt);

  const phone=await openDevice(base,true);
  assert.equal(phone.userId,desktop.userId);assert.notEqual(phone.session,desktop.session);
  assert.equal(phone.row.version,saved.version);
  assert.ok(isDeepStrictEqual(attempts(phone.row.payload).find(item=>item.id===original.id),original),
    'second device loaded the same pending exam');
  assert.ok(isDeepStrictEqual(attempts(phone.row.payload).find(item=>item.id===first.id),first),
    'second device retained the original paper');
  assert.equal(record(phone.row.payload).reviewDue,project.reviewDue);
  const b=phone.page;
  await click(b,'继续本次模拟');
  const test=b.locator('.mock-session');
  await test.getByText('迁移卷',{exact:true}).waitFor();
  await test.getByText(resolveMockPaper(original).signature,{exact:true}).waitFor();
  assert.equal(await test.getByLabel('写下实现').inputValue(),examCode);
  await assertFitsPhone(b);
  await test.getByLabel('写下实现').fill(revisedCode);
  const missed=makeMockPrompts(original.formId,original.variant)[0];
  assert.notEqual(missed.expected,'0');
  await test.getByLabel(missed.prompt,{exact:true}).fill('0');
  await click(test,'准备交卷');await click(test,'确认交卷并复盘');
  await test.getByText('查看实现与本人记录的测试输出',{exact:true}).click();
  assert.equal(await test.locator('details[open] pre').textContent(),revisedCode);
  await click(test,'← 学习驾驶舱');await click(b,'开始今日复习');
  const due=b.locator('.retrieval-session');
  await due.getByLabel(chapter.review.prompt,{exact:true}).fill(chapter.review.expected);
  const completed=await savedChange(b,w=>record(w).stage==='done',()=>click(due,'核对复习结果'));
  const finished=attempts(completed.workspace).find(item=>item.id===original.id);
  assert.equal(finished.id,original.id);assert.equal(finished.deadline,original.deadline);
  assert.equal(finished.paperVersion,original.paperVersion);
  assert.equal(finished.answers[0],'0');
  assert.equal(finished.code,revisedCode);assert.ok(finished.finishedAt);
  assert.equal(record(completed.workspace).reviewCheck.correct,true);
  assert.ok(Date.parse(record(completed.workspace).weeklyPractice.dueAt)>Date.now());
  await assertFitsPhone(b);

  const [back]=await Promise.all([readWorkspace(a),a.goto(base+'/?qa=mock-drill-home')]);
  assert.equal(back.version,completed.version);
  assert.ok(isDeepStrictEqual(record(back.payload),record(completed.workspace)),'review evidence reached desktop');
  assert.ok(isDeepStrictEqual(attempts(back.payload).find(item=>item.id===finished.id),finished),
    'submitted exam reached desktop');
  assert.ok(isDeepStrictEqual(attempts(back.payload).find(item=>item.id===first.id),first),
    'the previous paper and its first code still match');

  await a.waitForFunction(()=>document.querySelector('#banner')?.textContent.includes('已从云端加载'));
  await a.clock.setFixedTime(new Date(finished.finishedAt+1000));
  await a.getByRole('heading',{name:'我的学习路线',exact:true}).waitFor();
  const pendingDrills=a.getByRole('region',{name:'模拟待补练',exact:true});
  const targetChapter=TRAINING_CHAPTERS.find(item=>item.id===missed.chapter);
  const targetStep=targetChapter.steps.find(item=>item.id===missed.step);
  await pendingDrills.getByRole('button',{name:/补练/}).first().click();
  const drill=a.locator('.retrieval-session[data-retrieval-stage="follow-up"]');
  await drill.getByRole('heading',{name:targetStep.title,exact:true}).waitFor();
  await drill.getByLabel(targetStep.check.prompt,{exact:true}).fill(targetStep.check.expected);
  await savedChange(a,w=>readTrainingRecord(w.progress,targetChapter).followUpChecks?.[targetStep.id]?.correct,
    ()=>click(drill,'核对这道题'));
  await click(drill,'返回本次模拟复盘');
  const restoredPaper=a.locator('.mock-session');
  await restoredPaper.getByText('迁移卷',{exact:true}).waitFor();
  await restoredPaper.getByText('第 1 题 · 待补练',{exact:true}).click();
  await restoredPaper.getByText(/^你的答案：0/).waitFor();
  await b.goto(base+'/?qa=mock-drill-completed');
  await b.waitForFunction(()=>document.querySelector('#banner')?.textContent.includes('已从云端加载'));
  await b.getByRole('heading',{name:'我的学习路线',exact:true}).waitFor();
  assert.equal(await b.getByRole('region',{name:'模拟待补练',exact:true}).count(),0);

  // Measure a device switch before the debounced save has been acknowledged.
  // Both immediate cloud delivery and recovery from the original device are valid.
  await a.locator('nav [data-page=code]').click();
  await a.getByLabel('选择评测题').selectOption('two_sum');
  const quickDraft='# pending tab close';
  const draftKey='two_sum-python';
  const firstContext=a.context();
  await a.locator('#code-editor').fill(quickDraft);
  const pending=await a.locator('#banner').textContent();
  assert.match(pending,/已保存到本机，正等待云端确认/);
  await a.close();
  const [afterClose]=await Promise.all([readWorkspace(b),b.goto(base)]);
  const immediate=afterClose.payload.drafts[draftKey]===quickDraft;
  const reopened=await firstContext.newPage();
  reopened.setDefaultTimeout(15000);
  if(immediate){
    await reopened.goto(base);
  }else{
    await savedChange(reopened,w=>w.drafts?.[draftKey]===quickDraft,()=>reopened.goto(base));
  }
  const [afterRecovery]=await Promise.all([readWorkspace(b),b.reload()]);
  assert.ok(afterRecovery.payload.drafts[draftKey]===quickDraft,'original device recovered its offline edit');
  await b.waitForFunction(()=>document.querySelector('#banner')?.textContent.includes('已从云端加载'));
  await b.locator('nav [data-page=code]').click();
  await b.getByLabel('选择评测题').selectOption('two_sum');
  const longDraft='研'.repeat(30000);
  await savedChange(b,w=>w.drafts?.[draftKey]===longDraft,()=>b.locator('#code-editor').fill(longDraft));
  assert.ok(await b.evaluate(path=>window.testRequests.some(req=>req.path===path && req.bytes>65536 && !req.keepalive),savePath));
  await b.locator('#banner').filter({hasText:'云端保存成功'}).waitFor();
  const [largeRead]=await Promise.all([readWorkspace(reopened),reopened.goto(base)]);
  assert.ok(largeRead.payload.drafts[draftKey]===longDraft,'large workspace reached the other device');
  // Isolate the leave handler: postpone the normal 900 ms save, then really
  // navigate away. Only a lifecycle flush can deliver within this window.
  await b.evaluate(()=>{
    const start=window.setTimeout.bind(window);
    window.setTimeout=(callback,delay,...args)=>start(callback,delay===900?30000:delay,...args);
  });
  const leavingDraft='# phone navigation before debounce';
  await b.locator('#code-editor').fill(leavingDraft);
  await b.goto('about:blank');
  const deadline=Date.now()+6000;
  let arrived=false;
  while(!arrived && Date.now()<deadline){
    const [row]=await Promise.all([readWorkspace(reopened),reopened.reload()]);
    arrived=row.payload.drafts[draftKey]===leavingDraft;
    if(!arrived)await new Promise(resolve=>setTimeout(resolve,200));
  }
  assert.ok(arrived,'phone navigation flushed the pending draft before its debounce timer');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({
    checkedAt:new Date().toISOString(),elapsedMs:Date.now()-started,chrome:browser.version(),
    viewports:['1280x900','390x844'],separatePasswordSessions:true,
    projectDraft:true,overdueNextDayReview:true,timedDraft:true,originalExamDeadline:true,transferPaperResumed:true,
    desktopReadback:true,nextWeeklyReview:true,mobileHorizontalOverflow:false,
    mockDrillResolvedAcrossDevices:true,originalMockAnswerRetained:true,
    cloudDraftVisibleImmediatelyAfterTabClose:immediate,draftVisibleAfterOriginalDeviceReopens:true,
    localPendingStatus:true,smallWorkspaceKeepalive:true,largeWorkspaceNormalFetch:true,navigationFlushedBeforeDebounce:true
  }));
} finally {
  await browser?.close();
  gateway?.closeAllConnections();
  if(gateway?.listening)await new Promise(resolve=>gateway.close(resolve));
  preview?.kill();
}
