// Run against a local build. All auth, evaluator and database responses are synthetic.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:4173').origin;
if (!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname)) throw Error('Use a local test server');
const user = {id:'11111111-1111-4111-8111-111111111111',aud:'authenticated',role:'authenticated',email:'local@example.invalid',app_metadata:{provider:'email'},user_metadata:{},identities:[],created_at:new Date().toISOString()};
const pack = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = [pack({alg:'HS256',typ:'JWT'}),pack({sub:user.id,exp:Math.round(Date.now()/1000)+3600,role:'authenticated'}),'bG9jYWw'].join('.');
const browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || process.env.CHROME_CHANNEL});
try {
  const page = await browser.newPage();
  const requests = [];
  const errors = [];
  const limitMessage='本分钟运行次数已达上限，请稍后再试。';
  const limitedModes=new Set(['sample','submit']);
  const pendingSample=Promise.withResolvers();
  let summaryUnavailable = true;
  const passedTasks = new Set(['quaternion_rotate']);
  const jobs = Array.from({length:80}, (_, i) => ({id:'old-'+i,task_id:'bfs',status:'failed',language:'python',created_at:user.created_at}));
  const payload = {progress:{__taskAnalysis__:{quaternion_rotate:{submittedAt:user.created_at}}}};
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== base) return route.abort();
    const json = value => route.fulfill({json:value});
    if (url.pathname === '/api/config') return json({supabaseUrl:base,supabaseKey:'local-placeholder',runnerConfigured:true});
    if (url.pathname === '/auth/v1/token') return json({access_token:token,refresh_token:'local-only',token_type:'bearer',expires_in:3600,user});
    if (url.pathname === '/auth/v1/user') return json(user);
    if (url.pathname === '/rest/v1/user_workspace') return json([{payload,version:1}]);
    if (url.pathname === '/rest/v1/rpc/rl_save_workspace') return json({ok:true,version:2});
    if (url.pathname === '/rest/v1/rpc/rl_passed_task_ids') {
      if (summaryUnavailable) return route.fulfill({status:503,json:{message:'local fixture unavailable'}});
      return json([...passedTasks]);
    }
    if (url.pathname === '/rest/v1/rl_jobs') {
      const selected = url.searchParams.get('id');
      if (selected) return json(jobs.filter(job => selected === 'eq.'+job.id)
        .map(({id,task_id,language,status,report}) => ({id,task_id,language,status,report})));
      const limit = Number(url.searchParams.get('limit') || 21);
      return json(jobs.slice(0,limit).map(({id,task_id,language,status,created_at}) =>
        ({id,task_id,language,status,created_at})));
    }
    if (url.pathname === '/api/samples') return json({samples:[{name:'公开样例 1',input:{},expected:0}]});
    if (url.pathname === '/api/evaluate') {
      assert.equal(request.headers().authorization, 'Bearer ' + token);
      const body = request.postDataJSON();
      requests.push(body);
      if(limitedModes.delete(body.mode)){
        if(body.mode==='sample')await pendingSample.promise;
        return route.fulfill({status:429,json:{error:limitMessage}});
      }
      if(body.mode==='sample')return json({mode:'sample',task_id:body.task_id,language:body.language,stage:'run',pass:true,status:'passed',passed:1,total:1,score:100});
      const id = 'fixture-' + requests.length;
      const report = {id,task_id:body.task_id,language:body.language,status:'passed',stage:'run',score:100,pass:true,persisted:true};
      passedTasks.add(body.task_id);
      jobs.unshift({...report,report,created_at:user.created_at});
      return json(report);
    }
    return route.continue();
  });
  await page.goto(base);
  await page.locator('#auth-open').click();
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill('local-test-only');
  await page.locator('#auth-form [type=submit]').click();
  await page.getByText(user.email,{exact:true}).first().waitFor();

  await page.locator('nav [data-page="code"]').click();
  const picker = page.getByLabel('选择评测题');
  await picker.selectOption('two_sum');
  const editor=page.getByLabel('代码编辑器');
  const sample=page.getByRole('button',{name:'运行公开样例',exact:true});
  const submit=page.getByRole('button',{name:'提交完整测试集',exact:true});
  await page.locator('.task-editor-pane').getByText(/公开样例与正式提交共用运行额度，只有正式提交写入成绩/).waitFor();
  await editor.fill('# first question');
  const sent=page.waitForRequest(req=>new URL(req.url()).pathname==='/api/evaluate');
  await sample.click();
  await sent;
  await picker.selectOption('bfs');
  pendingSample.resolve();
  await sample.waitFor();
  assert.match(await page.locator('#sample-result').innerText(),/尚未运行/);
  await picker.selectOption('two_sum');
  await page.locator('#sample-result').getByRole('heading',{name:'公开样例暂未运行'}).waitFor();
  await submit.click();
  await page.locator('#code-result').getByRole('heading',{name:'正式提交暂未运行'}).waitFor();
  for(const panel of ['#sample-result','#code-result']){
    const content=await page.locator(panel).innerText();
    assert.ok(content.includes(limitMessage));
    assert.match(content,/草稿已保留，可稍后重试/);
    assert.doesNotMatch(content,/部分测试未通过|能力验收失败|评分|差异/);
  }
  assert.equal(await editor.inputValue(),'# first question');
  assert.equal(await page.evaluate(id=>JSON.parse(localStorage.getItem('research-lab-v34:'+id)).data.drafts['two_sum-python'],user.id),'# first question');
  await sample.click();
  await page.locator('#sample-result .notice.ok').waitFor();
  assert.match(await page.locator('#sample-result').innerText(),/通过 1\/1 个公开样例/);
  assert.doesNotMatch(await page.locator('#sample-result').innerText(),/评分/);
  assert.equal(await page.locator('.task-editor-pane .record').count(),0);
  await submit.click();
  await page.waitForFunction(() => document.querySelector('#code-result .notice.ok'));
  assert.deepEqual(requests,['sample','submit','sample','submit'].map(mode=>({task_id:'two_sum',language:'python',code:'# first question',mode})));
  assert.equal(await page.locator('.task-editor-pane .record').count(),1);
  assert.equal(await page.locator('.sample-panel summary').innerText(),'公开样例与预期输入输出');
  await page.getByLabel('递进训练路径').selectOption({label:'机器人状态与导航'});
  await picker.selectOption('ros_topic');
  assert.ok(await page.getByRole('button',{name:'等待核对通过记录'}).isDisabled());
  summaryUnavailable = false;
  await page.getByRole('button',{name:'重新读取通过记录'}).click();
  assert.equal(await page.getByRole('button',{name:'运行公开样例'}).isDisabled(),true);
  await page.locator('#code-editor').fill('# node fixture');
  await page.getByRole('button',{name:'提交完整测试集',exact:true}).click();
  await page.waitForFunction(() => document.querySelector('#code-result .notice.ok'));
  assert.deepEqual(requests[4],{task_id:'ros_topic',language:'ros2_python',code:'# node fixture',mode:'submit'});
  await picker.selectOption('ros_service');
  assert.ok(await page.getByRole('button',{name:'等待前置关卡'}).isDisabled());

  // Follow a historical submission outside the previously selected path.
  await page.locator('nav [data-page="account"]').click();
  await page.locator('#grade-history .record').filter({hasText:'two_sum'}).getByRole('button',{name:'打开题目与报告'}).click();
  assert.equal(await picker.inputValue(),'two_sum');
  assert.equal(requests.length,5);
  assert.deepEqual(errors,[]);
  console.log('Shared quota feedback, retained drafts, retry and grade isolation, sign-in, algorithm and ROS submissions, stage lock and history link passed.');
} finally {
  await browser.close();
}
