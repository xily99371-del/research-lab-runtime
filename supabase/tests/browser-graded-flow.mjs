// Run against a migrated loopback GoTrue/PostgREST database with confirmed synthetic accounts.
// npm ci --prefix web && npm run build --prefix web && node supabase/tests/browser-graded-flow.mjs
// RL_TEST_SUPABASE_URL, RL_TEST_ANON_KEY, RL_TEST_GRADER_KEY (hex), RL_TEST_EMAIL/PASSWORD;
// a fresh RL_TEST_EMAIL_B/PASSWORD_B pair enables full coverage. Set RL_TEST_SCOPE=python for the original smoke.
// By default only fixed Python runs natively. For native C++/ROS, provide RL_TEST_RUNNER_BRIDGE_DIR
// and RL_TEST_RUNNER_SNAPSHOT_ID to use a separately staffed, allowlisted sandbox bridge.
// With authorized project-scoped Vercel SDK credentials already available, use
// RL_TEST_RUNNER_MODE=vercel and RL_TEST_RUNNER_SNAPSHOT_ID instead. This starts paid disposable VMs.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile, realpath} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {extname, resolve, sep} from 'node:path';
import {mock} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import evaluate from '../../web/api/evaluate.js';
import config from '../../web/api/config.js';
import samples from '../../web/api/samples.js';
import {publicSuite, suite} from '../../web/lib/tasks.js';
import {gradedFixtures} from './graded-fixtures.mjs';
import {findFixture, makeRuntime} from './graded-fixture-runtime.mjs';

const webRequire = createRequire(new URL('../../web/package.json', import.meta.url));
const {chromium} = webRequire('playwright');
// Resolve the same ESM SDK instance that the deployed handler imports.
const sdkPackage = '@vercel/sandbox/package.json';
const sdkUrl = new URL(webRequire(sdkPackage).exports['.'].import, pathToFileURL(webRequire.resolve(sdkPackage)));
const {Sandbox} = await import(sdkUrl);
const root = await realpath(fileURLToPath(new URL('../../web/public/', import.meta.url)));
const release = JSON.parse(await readFile(resolve(root,'release.json'),'utf8'));
const upstream = new URL(process.env.RL_TEST_SUPABASE_URL);
assert.ok(['localhost','127.0.0.1','[::1]'].includes(upstream.hostname) &&
  upstream.protocol === 'http:' && upstream.pathname === '/' && !upstream.username && !upstream.password);
const accounts = [
  {email:process.env.RL_TEST_EMAIL, password:process.env.RL_TEST_PASSWORD},
  {email:process.env.RL_TEST_EMAIL_B, password:process.env.RL_TEST_PASSWORD_B}
];
const scope = process.env.RL_TEST_SCOPE || (accounts[1].email ? 'full' : 'python');
assert.ok(['full','python'].includes(scope));
for (const account of accounts.slice(0,scope === 'full' ? 2 : 1)) {
  assert.ok(account.email?.endsWith('@example.invalid') && account.password && process.env.RL_TEST_ANON_KEY);
}
if (scope === 'full') assert.notEqual(accounts[0].email,accounts[1].email);
assert.match(process.env.RL_TEST_GRADER_KEY || '', /^[0-9a-f]{64}$/i);
const directory = process.env.RL_TEST_RUNNER_BRIDGE_DIR;
const mode = process.env.RL_TEST_RUNNER_MODE || (directory ? 'bridge' : 'local');
assert.ok(['local','bridge','vercel'].includes(mode));
assert.equal(mode === 'bridge',Boolean(directory),'Use one runner mode');
const snapshotId = mode === 'local' ? 'local-reference-only' : process.env.RL_TEST_RUNNER_SNAPSHOT_ID;
if (mode !== 'local') assert.match(snapshotId || '', /^snap_[A-Za-z0-9]+$/);
const counts = {runs:0, stops:0};
const replaceRuntime = mock.method(Sandbox,'create',makeRuntime({mode,directory,snapshotId,create:Sandbox.create.bind(Sandbox)},counts));
const fixtures = Object.fromEntries(gradedFixtures.map(f => [f.id,f]));
const invalid = {task_id:'ros_topic',language:'python',code:fixtures.wrong.code,mode:'submit'};
const output = [];
const types = {'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf'};
const server = createServer(async (req,res) => {
  res.status = status => {res.statusCode = status;return res;};
  res.json = body => {res.setHeader('Content-Type','application/json');res.end(JSON.stringify(body));};
  try {
    const url = new URL(req.url,'http://127.0.0.1');
    if (url.pathname === '/api/config') return config(req,res);
    if (url.pathname === '/api/samples') {
      req.query = Object.fromEntries(url.searchParams);
      return samples(req,res);
    }
    let body = '';
    for await (const chunk of req) {
      body += chunk.toString();
      if (Buffer.byteLength(body) > 2_100_000) return res.status(413).end();
    }
    if (url.pathname === '/api/evaluate') {
      req.body = JSON.parse(body);
      if ((!findFixture(req.body) && !Object.keys(invalid).every(key => req.body[key] === invalid[key])) ||
          !['sample','submit'].includes(req.body.mode)) return res.status(400).json({error:'Unregistered test fixture'});
      return await evaluate(req,res);
    }
    if (url.pathname.startsWith('/auth/v1/') || url.pathname.startsWith('/rest/v1/')) {
      const headers = {};
      for (const key of ['authorization','apikey','content-type','accept','prefer','range','accept-profile','content-profile','x-supabase-api-version']) {
        if (req.headers[key]) headers[key] = req.headers[key];
      }
      const upstreamReply = await fetch(upstream.origin + url.pathname + url.search, {
        method:req.method, headers, body:body || undefined, redirect:'error', signal:AbortSignal.timeout(12_000)
      });
      res.statusCode = upstreamReply.status;
      for (const key of ['content-type','content-range']) if (upstreamReply.headers.has(key)) res.setHeader(key,upstreamReply.headers.get(key));
      return res.end(Buffer.from(await upstreamReply.arrayBuffer()));
    }
    if (req.method !== 'GET') return res.status(405).end();
    const target = await realpath(resolve(root,'.'+decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
    if (!target.startsWith(root+sep)) return res.status(404).end();
    res.setHeader('Content-Type',types[extname(target)] || 'application/octet-stream');
    res.end(await readFile(target));
  } catch {
    res.status(500).json({error:'Local acceptance adapter failed'});
  }
});

function waitForApi(page, pathname) {
  return page.waitForResponse(r => new URL(r.url()).pathname === pathname, {timeout:100_000});
}
const jobsPath = '/rest/v1/rl_jobs';
const passesPath = '/rest/v1/rpc/rl_passed_task_ids';
const evaluatePath = '/api/evaluate';
const fullBudget = {python:17, cpp:suite('binary_search').length, rotation:suite('quaternion_rotate').length, topic:5, service:5, action:4, tf:4};

let browser;
try {
  await new Promise((ready,reject) => server.once('error',reject).listen(0,'127.0.0.1',ready));
  const base = 'http://127.0.0.1:' + server.address().port;
  Object.assign(process.env,{SUPABASE_URL:base,SUPABASE_ANON_KEY:process.env.RL_TEST_ANON_KEY,
    GRADER_SIGNING_KEY:process.env.RL_TEST_GRADER_KEY,SANDBOX_SNAPSHOT_ID:snapshotId});
  browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL});
  async function historyOn(page, action) {
    const [jobs,passed] = await Promise.all([waitForApi(page,jobsPath),waitForApi(page,passesPath),action()]);
    assert.equal(jobs.status(),200); assert.equal(passed.status(),200);
    return {rows:await jobs.json(),passed:await passed.json()};
  }
  async function freshLogin(account) {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await page.route('**/*',route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    await page.goto(base);
    await page.locator('#auth-open').click();
    await page.locator('#email').fill(account.email);
    await page.locator('#password').fill(account.password);
    const [token,history] = await Promise.all([waitForApi(page,'/auth/v1/token'),
      historyOn(page, () => page.locator('#auth-form button[type=submit]').click())]);
    assert.equal(token.status(),200);
    await page.waitForFunction(email => document.querySelector('#identity').textContent === email, account.email);
    return {context,page,history,access:(await token.json()).access_token};
  }
  async function select(page, fixture) {
    await page.locator('nav [data-page="code"]').click();
    await page.getByLabel('选择评测题').selectOption(fixture.task_id);
    await page.locator('#code-language').selectOption(fixture.language);
    await page.locator('#code-editor').fill(fixture.code);
  }
  function checkReport(fixture, mode, reply, report) {
    const pass = fixture.id !== 'wrong';
    const total = mode === 'sample' ? publicSuite(fixture.task_id).length : fullBudget[fixture.id === 'wrong' ? 'python' : fixture.id];
    assert.equal(reply.status(),200,fixture.id+' '+mode+' status '+(report.error || ''));
    assert.equal(report.task_id,fixture.task_id,fixture.id+' returned '+(report.error || 'no task'));
    assert.equal(report.language,fixture.language);
    assert.equal(report.pass,pass,fixture.id+' '+(report.error || 'unexpected verdict'));
    assert.equal(report.status,pass ? 'passed' : 'failed');
    assert.equal(report.total,total);
    assert.equal(report.total,report.cases.length);
    assert.equal(report.passed,report.cases.filter(c => c.pass).length);
    if (pass) { assert.equal(report.passed,total); assert.equal(report.score,100); }
    else { assert.ok(report.passed < total && report.score < 100); }
    assert.equal(report.warning,undefined);
    if (mode === 'submit') { assert.equal(report.persisted,true); assert.ok(report.id); }
    else { assert.equal(report.mode,'sample'); assert.equal(report.id,undefined); }
    output.push({fixture:fixture.id,mode,status:report.status,passed:report.passed,total:report.total});
    console.log(fixture.task_id+' / '+fixture.id+' '+mode+': '+report.status+' '+report.passed+'/'+total);
    return report;
  }
  async function uiSubmit(client, fixture, mode='submit') {
    const {page} = client;
    await select(page,fixture);
    const button = page.getByRole('button',{name:mode === 'sample' ? '运行公开样例' : '提交完整测试集',exact:true});
    if (fixture.language === 'ros2_python') {
      assert.equal(await page.getByRole('button',{name:'运行公开样例',exact:true}).isDisabled(),true);
    }
    const [response] = await Promise.all([waitForApi(page,evaluatePath),button.click()]);
    const report = checkReport(fixture,mode,response,await response.json());
    const target = page.locator(mode === 'sample' ? '#sample-result' : '#code-result');
    await target.getByText('通过 '+report.passed+'/'+report.total+(mode === 'sample' ? ' 个公开样例。' : ' 个测试，评分 '+report.score+'。'),{exact:true}).waitFor();
    return report;
  }
  async function saveAnalysis(page,text) {
    await page.getByText('复杂度分析（完成本关后解锁下一关）',{exact:true}).click();
    await page.getByLabel('我的时间复杂度、空间复杂度与推导').fill(text);
    await page.getByRole('button',{name:'保存复杂度分析',exact:true}).click();
  }
  const localRequest = (client, payload) => client.context.request.post(base+evaluatePath,{
    headers:{authorization:'Bearer '+client.access}, data:payload, timeout:100_000
  });
  async function verifyStored(client, history, expected, foreign) {
    for (const absent of foreign) assert.ok(!history.rows.some(row => row.id === absent.id),'Foreign grade visible');
    for (const report of expected) {
      const row = history.rows.find(item => item.id === report.id);
      const {id,persisted,...signed} = report;
      assert.ok(row,'Grade missing from own history');
      assert.equal(row.status,report.status);
      assert.equal(row.language,report.language);
      assert.ok(!('report' in row) && !('source_code' in row),'History loaded an unexpected full payload');
      if (report.pass) assert.ok(history.passed.includes(report.task_id),'Passed ID missing');
      await client.page.locator('nav [data-page="account"]').click();
      const record = client.page.locator('#grade-history .record[data-job-id="'+id+'"]');
      const [detail] = await Promise.all([
        client.page.waitForResponse(response => {
          const url = new URL(response.url());
          return url.pathname === jobsPath && url.searchParams.get('id') === 'eq.'+id;
        }),
        record.getByRole('button',{name:'打开题目与报告',exact:true}).click()
      ]);
      assert.equal(detail.status(),200);
      const json = await detail.json();
      const full = Array.isArray(json) ? json[0] : json;
      assert.equal(full.id,id);
      assert.ok(!('source_code' in full));
      assert.deepEqual(full.report,signed);
      const raw = client.page.locator('#code-result details').filter({has:client.page.getByText('查看原始评测报告',{exact:true})});
      assert.deepEqual(JSON.parse(await raw.locator('pre').textContent()),signed);
      assert.equal(await client.page.locator('#code-result time[datetime]').getAttribute('datetime'),row.created_at);
    }
  }
  const reportsA = [], reportsB = [];
  const a = await freshLogin(accounts[0]);
  if (scope === 'full') assert.equal(a.history.rows.length,0,'Full acceptance needs fresh synthetic accounts');
  await uiSubmit(a,fixtures.python,'sample');
  const postSample = await freshLogin(accounts[0]);
  assert.deepEqual(postSample.history,a.history,'Sample changed signed history or passed IDs');
  await postSample.context.close();
  if (scope === 'full') {
    const before = counts.runs;
    const rejected = await localRequest(a,invalid);
    assert.equal(rejected.status(),400);
    assert.equal((await rejected.json()).error,'题目和语言不匹配');
    assert.equal(counts.runs,before);
    reportsA.push(await uiSubmit(a,fixtures.wrong));
    await saveAnalysis(a.page,'时间 O(1)，空间 O(1)，直接返回空下标列表。');
    await a.page.getByLabel('选择评测题').selectOption('max_subarray');
    assert.ok(await a.page.getByRole('button',{name:'等待前置关卡',exact:true}).isDisabled());
    const afterWrong = await freshLogin(accounts[0]);
    assert.deepEqual(afterWrong.history.rows.map(row => row.id),[reportsA[0].id]);
    assert.deepEqual(afterWrong.history.passed,[]);
    await afterWrong.context.close();
    await a.page.locator('nav [data-page="account"]').click();
    const historyPanel=a.page.getByRole('region',{name:'正式评测历史'});
    await historyPanel.getByLabel('筛选题目').fill('two_sum');
    await historyPanel.getByLabel('筛选结果').selectOption('passed');
    await historyPanel.getByRole('button',{name:'筛选记录',exact:true}).click();
    await historyPanel.getByText('没有符合条件的正式提交。',{exact:true}).waitFor();
  }
  reportsA.push(await uiSubmit(a,fixtures.python));
  if (scope === 'full') {
    await a.page.locator('nav [data-page="account"]').click();
    const historyPanel=a.page.getByRole('region',{name:'正式评测历史'});
    assert.equal(await historyPanel.getByLabel('筛选题目').inputValue(),'two_sum');
    assert.equal(await historyPanel.getByLabel('筛选结果').inputValue(),'passed');
    await historyPanel.locator('.record[data-job-id="'+reportsA.at(-1).id+'"]').waitFor();
    reportsA.push(await uiSubmit(a,fixtures.cpp));
    const b = await freshLogin(accounts[1]);
    assert.deepEqual(b.history,{rows:[],passed:[]},'Second account must start empty and cannot read first account jobs');
    // Set up only the immediate signed prerequisite via the real authenticated API.
    // Each of the four ROS transitions below uses the visible student controls.
    const f = fixtures.rotation;
    const prereq = await localRequest(b,{task_id:f.task_id,language:f.language,code:f.code,mode:'submit'});
    reportsB.push(checkReport(f,'submit',prereq,await prereq.json()));
    await historyOn(b.page,() => b.page.reload());
    await select(b.page,f);
    await saveAnalysis(b.page,'时间 O(1)，空间 O(1)，向量和四元数各有固定维数。');
    for (const [step,analysis] of [
      ['topic','时间 O(n)，空间 O(n)，转换和发布一条长 n 的消息。'],
      ['service','时间 O(1)，空间 O(1)，服务回调只做一次固定宽度整数相加。'],
      ['action','时间 O(n)，空间 O(n)，依次生成并保存请求的 n 个数。'],
      ['tf',null]
    ]) {
      reportsB.push(await uiSubmit(b,fixtures[step]));
      if (analysis) await saveAnalysis(b.page,analysis);
    }
    await b.context.close();
  }
  await a.context.close();
  for (const [account,expected,foreign] of [[accounts[0],reportsA,reportsB],...(scope === 'full' ? [[accounts[1],reportsB,reportsA]] : [])]) {
    const peer = await freshLogin(account);
    await verifyStored(peer,peer.history,expected,foreign);
    const refreshed = await historyOn(peer.page,() => peer.page.reload());
    await verifyStored(peer,refreshed,expected,foreign);
    await peer.context.close();
  }
  assert.equal(counts.runs,output.length);
  assert.equal(counts.stops,counts.runs);
  console.log(JSON.stringify({release:release.version,commit:release.commitSha,chrome:browser.version(),scope,
    execution:mode === 'local' ? 'local fixture (native fixed Python, simulated C++/ROS)' : 'Vercel Sandbox '+mode,
    results:output,confirmedStops:counts.stops,rejectedBeforeRun:scope === 'full',storedReports:reportsA.length+reportsB.length,
    newContextAndRefresh:true,crossAccountIsolation:scope === 'full',matchingSubmissionRefreshesFilter:scope === 'full'}));
} finally {
  await browser?.close();
  replaceRuntime.mock.restore();
  server.closeAllConnections();
  if(server.listening) await new Promise(resolve => server.close(resolve));
}
