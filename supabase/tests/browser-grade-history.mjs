// npm ci --prefix web && npm run build --prefix web
// node supabase/tests/local-auth-stack.mjs /path/to/native-test-tools --history
// Source its printed history.env, then run: node supabase/tests/browser-grade-history.mjs
// PLAYWRIGHT_CHANNEL=chrome uses an installed Chrome. All requests stay on loopback.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';

const {chromium} = createRequire(new URL('../../web/package.json',import.meta.url))('playwright');
const upstream = new URL(process.env.RL_TEST_SUPABASE_URL);
assert.ok(upstream.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(upstream.hostname) &&
  !upstream.username && !upstream.password && upstream.pathname === '/' && !upstream.search && !upstream.hash);
const accounts = ['', '_B'].map(suffix => ({
  email:process.env['RL_TEST_EMAIL'+suffix], password:process.env['RL_TEST_PASSWORD'+suffix]
}));
assert.ok(accounts.every(a => a.email?.endsWith('@example.invalid') && a.password));
assert.notEqual(accounts[0].email,accounts[1].email);
const key = process.env.RL_TEST_ANON_KEY;
assert.ok(key);
const expected = JSON.parse(await readFile(process.env.RL_TEST_HISTORY_EXPECTED,'utf8')).accounts.map(a => a.rows);
const [own,foreign] = expected;
const size = 20, jobs = '/rest/v1/rl_jobs', passed = '/rest/v1/rpc/rl_passed_task_ids';
const summaryKeys = ['id','task_id','language','status','created_at'].sort();
const detailKeys = ['id','task_id','language','status','report'].sort();
const button = (scope,name) => scope.getByRole('button',{name,exact:true});
assert.ok(own.length > 80 && foreign.length > 0 && foreign.length <= size);
for (let i=size;i<own.length;i+=size) assert.equal(own[i].created_at,own[i-1].created_at,'fixture must cross timestamp ties');
const release = JSON.parse(await readFile(new URL('../../web/public/release.json',import.meta.url),'utf8'));
const pageErrors = [], external = [];
let preview,browser,base;

async function startPreview() {
  preview = spawn(process.execPath,[fileURLToPath(new URL('../../web/preview.mjs',import.meta.url))],{
    env:{PORT:'0'},stdio:['ignore','pipe','inherit']
  });
  for await (const line of createInterface({input:preview.stdout})) {
    const match = line.match(/http:\/\/127\.0\.0\.1:\d+/);
    if (match) return match[0];
  }
  throw Error('Build web/ before running browser-grade-history');
}

// Forward only the preview's same-origin Auth/REST routes to the private stack.
// Capture field names, filters and result counts, never tokens or submitted source.
async function openAccount(account,phone=false) {
  const context = await browser.newContext(phone ? {viewport:{width:390,height:844},isMobile:true,hasTouch:true} : {});
  const page = await context.newPage();
  const trace = [], inject = {kind:null};
  page.on('pageerror',error => pageErrors.push(error.message));
  page.setDefaultTimeout(12_000);
  await context.route('**/*',async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== base) { external.push(url.origin); return route.abort(); }
    if (url.pathname === '/api/config') return route.fulfill({json:{supabaseUrl:base,supabaseKey:key,runnerConfigured:false}});
    if (url.pathname === '/api/evaluate') throw Error('History attempted to run a grader');
    if (!url.pathname.startsWith('/auth/v1/') && !url.pathname.startsWith('/rest/v1/')) return route.continue();
    const read = req.method() === 'GET' && url.pathname === jobs;
    const kind = read && (url.searchParams.has('id') ? 'detail' : 'list');
    if (kind && inject.kind === kind) {
      trace.push({kind,failed:true});
      return route.fulfill({status:403,json:{code:'42501',message:'Synthetic retry fixture'}});
    }
    const response = await route.fetch({url:upstream.origin+url.pathname+url.search,maxRedirects:0,timeout:12_000});
    if (kind && response.ok()) {
      const json = await response.json();
      const rows = Array.isArray(json) ? json : json ? [json] : [];
      trace.push({kind,query:url.searchParams,
        fields:[...new Set(rows.flatMap(row => Object.keys(row)))].sort(),ids:rows.map(r => r.id),
        times:kind==='list' ? rows.map(r => r.created_at) : []});
    }
    if (url.pathname === passed && req.method() === 'POST') trace.push({kind:'passed'});
    return route.fulfill({response});
  });
  await page.goto(base);
  await page.locator('#auth-open').click();
  await page.locator('#email').fill(account.email);
  await page.locator('#password').fill(account.password);
  const [auth] = await Promise.all([page.waitForResponse(r => new URL(r.url()).pathname === '/auth/v1/token'),
    page.locator('#auth-form button[type=submit]').click()]);
  assert.equal(auth.status(),200);
  const {user} = await auth.json();
  await page.waitForFunction(email => document.querySelector('#identity').textContent === email,account.email);
  await page.locator('nav [data-page="account"]').click();
  const region = page.getByRole('region',{name:'正式评测历史',exact:true});
  await region.waitFor();
  return {context,page,region,trace,inject,userId:user.id};
}

function uiIds(region) {
  return region.locator('.record[data-job-id]').evaluateAll(nodes => nodes.map(node => node.dataset.jobId));
}
async function expectPage(client,rows) {
  const ids = rows.map(row => row.id);
  await client.page.waitForFunction(expectedIds => {
    const ids = Array.from(document.querySelectorAll('#grade-history .record[data-job-id]'),r => r.dataset.jobId);
    return JSON.stringify(ids) === JSON.stringify(expectedIds);
  },ids);
  assert.deepEqual(await uiIds(client.region),ids);
}
function expectProjection(client) {
  for (const item of client.trace.filter(t => t.query)) {
    const columns = item.kind === 'detail' ? detailKeys : summaryKeys;
    assert.deepEqual(item.query.get('select')?.split(',').sort(),columns);
    if (item.ids.length) assert.deepEqual(item.fields,columns);
    assert.equal(item.query.get('user_id'),'eq.'+client.userId,'signed-in account predicate missing');
    if (item.kind === 'list') assert.equal(item.query.get('order'),'created_at.desc,id.desc');
    else assert.equal(item.query.get('id'),'eq.'+item.ids[0]);
  }
}
async function terminal(scope,name) {
  const action=button(scope,name);
  return !await action.count() || await action.isDisabled() || !await action.isVisible();
}
async function forward(client,rows,offset) {
  const before=client.trace.length;
  await button(client.region,'下一页').click();
  await expectPage(client,rows.slice(offset,offset+size));
  const fetched=client.trace.slice(before).find(t => t.kind === 'list' && t.query);
  assert.ok(fetched,'Missing keyset request');
  const anchor=rows[offset-1], predicate=fetched.query.get('or');
  const previous=client.trace.slice(0,before).findLast(t => t.kind==='list' && t.ids?.includes(anchor.id));
  assert.ok(previous);
  const timestamp=previous.times[previous.ids.indexOf(anchor.id)];
  assert.match(timestamp,/\.\d{6}/);
  assert.equal(fetched.query.get('limit'),String(size+1));
  assert.ok(!fetched.query.has('offset'));
  assert.ok(predicate?.includes('created_at.lt.'+timestamp) && predicate.includes('created_at.eq.'+timestamp)
    && predicate.includes('id.lt.'+anchor.id),'Cursor lost timestamp precision or tie-break ID');
}
async function filter(client,task,status,rows) {
  const {region}=client;
  await region.getByLabel('筛选题目').fill(task);
  await region.getByLabel('筛选结果').selectOption(status);
  const [response]=await Promise.all([client.page.waitForResponse(r => {
    const url=new URL(r.url());
    return url.pathname===jobs && !url.searchParams.has('id') &&
      url.searchParams.get('task_id')===(task ? 'eq.'+task : null) &&
      url.searchParams.get('status')===(status ? 'eq.'+status : null);
  }),button(region,'筛选记录').click()]);
  assert.ok(response.ok());
  await expectPage(client,rows.slice(0,size));
}
async function openDetail(client,row) {
  const line = client.region.locator('.record[data-job-id="'+row.id+'"]');
  await button(line,'打开题目与报告').click();
  const raw = client.page.locator('#code-result details').filter({has:client.page.getByText('查看原始评测报告',{exact:true})});
  await raw.locator('pre').waitFor({state:'attached'});
  assert.deepEqual(JSON.parse(await raw.locator('pre').textContent()),row.report);
  const summary=client.trace.findLast(t=>t.kind==='list' && t.ids?.includes(row.id));
  assert.ok(summary);
  const timestamp=summary.times[summary.ids.indexOf(row.id)];
  assert.equal(await client.page.locator('#code-result time[datetime]').getAttribute('datetime'),timestamp);
  assert.equal(await client.page.getByLabel('选择评测题').inputValue(),row.task_id);
  assert.equal(await client.page.locator('#code-language').inputValue(),row.language);
}
function withStatus(rows,task,status) {
  return rows.filter(row => (!task || row.task_id === task) && (!status || row.status === status));
}

try {
  base=await startPreview();
  browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL});
  const a=await openAccount(accounts[0]);
  await expectPage(a,own.slice(0,size));
  const passedCount=a.trace.filter(t => t.kind==='passed').length;
  assert.ok(passedCount>0);
  assert.ok(await terminal(a.region,'上一页'));
  // Fail once and recover on the same page, without replacing authentic data.
  a.inject.kind='list';
  await button(a.region,'下一页').click();
  await button(a.region,'重试读取历史').waitFor();
  assert.ok(a.trace.some(t => t.kind==='list' && t.failed));
  a.inject.kind=null;
  await button(a.region,'重试读取历史').click();
  await expectPage(a,own.slice(size,size*2));
  await button(a.region,'上一页').click();
  await expectPage(a,own.slice(0,size));
  const seen=[...await uiIds(a.region)];
  for (let offset=size;offset<own.length;offset+=size) {
    await forward(a,own,offset);
    seen.push(...await uiIds(a.region));
  }
  assert.deepEqual(seen,own.map(row => row.id));
  assert.equal(new Set(seen).size,own.length);
  assert.ok(await terminal(a.region,'下一页'));
  assert.equal(a.trace.filter(t=>t.kind==='detail').length,0,'A report was prefetched');
  assert.equal(a.trace.filter(t=>t.kind==='passed').length,passedCount,'Browsing history reloaded the passed-ID aggregate');
  const old=own.slice(80).find(row=>row.report?.cases?.length) || own.slice(80).find(row=>row.report && Object.keys(row.report).length);
  assert.ok(old,'Need an old report with distinguishable content');
  a.inject.kind='detail';
  const line=a.region.locator('.record[data-job-id="'+old.id+'"]');
  const [failed]=await Promise.all([a.page.waitForResponse(r=>r.status()===403 && new URL(r.url()).pathname===jobs),
    button(line,'打开题目与报告').click()]);
  assert.equal(new URL(failed.url()).searchParams.get('id'),'eq.'+old.id);
  await line.getByRole('status').filter({hasText:/重试|失败|无法读取/}).waitFor();
  a.inject.kind=null;
  await openDetail(a,old);
  const byTask=withStatus(own,old.task_id,'');
  await button(a.page,'查看本题全部提交').click();
  await expectPage(a,byTask.slice(0,size));
  assert.equal(await a.region.getByLabel('筛选题目').inputValue(),old.task_id);
  assert.equal(await a.region.getByLabel('筛选结果').inputValue(),'');
  const deep=withStatus(own,'two_sum','');
  assert.ok(deep.length>size);
  await filter(a,'two_sum','',deep);
  await forward(a,deep,size);
  const shallow=withStatus(own,'parentheses','');
  assert.ok(shallow.length>0 && shallow.length<size);
  await filter(a,'parentheses','',shallow);
  assert.ok(await terminal(a.region,'下一页'));
  const combined=withStatus(own,'two_sum','failed');
  assert.ok(combined.length);
  await filter(a,'two_sum','failed',combined);
  await filter(a,'ros_tf','timeout',[]);
  const running=withStatus(own,'','running');
  await filter(a,'','running',running);
  const pending=a.region.locator('.record[data-job-id="'+running[0].id+'"]');
  await button(pending,'打开题目与报告').click();
  await pending.getByRole('status').getByText('正在评测，报告生成后可再打开。',{exact:true}).waitFor();
  assert.equal(a.trace.filter(t=>t.kind==='passed').length,passedCount);
  expectProjection(a);
  const returning=await openAccount(accounts[0],true);
  await expectPage(returning,own.slice(0,size));
  const phoneLayout=await returning.page.evaluate(() => ({
    viewport:window.innerWidth,content:document.documentElement.scrollWidth
  }));
  assert.equal(phoneLayout.viewport,390);
  assert.ok(phoneLayout.content<=phoneLayout.viewport,'Signed-in account history overflows the phone viewport');
  const oldPassed=own.slice(80).find(row => row.status==='passed');
  assert.ok(oldPassed);
  await filter(returning,oldPassed.task_id,oldPassed.status,withStatus(own,oldPassed.task_id,oldPassed.status));
  await openDetail(returning,oldPassed);
  expectProjection(returning);
  await returning.context.close();
  const b=await openAccount(accounts[1]);
  await expectPage(b,foreign);
  assert.ok(!b.trace.some(t=>t.ids?.some(id => seen.includes(id))));
  const peer=foreign.find(row=>row.report && Object.keys(row.report).length);
  assert.ok(peer);
  await openDetail(b,peer);
  expectProjection(b);
  assert.deepEqual(pageErrors,[]);
  assert.deepEqual(external,[]);
  console.log(JSON.stringify({release:release.version,chrome:browser.version(),localOnly:true,ownRows:own.length,
    foreignRows:foreign.length,pageSize:size,distinctVisited:seen.length,tiedPageBoundaries:Math.floor((own.length-1)/size),
    oldestPageOpened:true,filters:['task','status','status+task','empty'],listAndDetailRetried:true,
    taskLinksToFilteredHistory:true,runningWithoutReport:true,freshAccountSessionReadOldReport:true,phoneLayout,
    summariesExcludeReportAndSource:true,exactDetailRead:true,originalSubmissionTimestamp:true,separateAuthenticatedContexts:true}));
} finally {
  await browser?.close();
  preview?.kill();
}
