import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {MOCK_FORMS,makeMockPrompts,mockDownload,resolveMockPaper} from '../src/guided/mock-exams.js';

const base=process.env.BASE_URL || 'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL});
try {
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await page.route('**/api/config',r=>r.fulfill({json:{supabaseUrl:null,supabaseKey:null}}));
  const errors=[];page.on('pageerror',err=>errors.push(err.message));
  await page.goto(base);
  const action=name=>page.getByRole('button',{name,exact:true}).click();
  await action('进入限时模拟');await action('开始计时作答');
  const section=page.locator('.mock-session');
  await section.getByLabel('写下实现').fill('// saved draft');
  await section.getByRole('button',{name:'← 学习驾驶舱'}).press('Enter');
  const firstControl=page.locator('#page button, #page select, #page summary').first();
  assert.equal(await firstControl.innerText(),'继续本次模拟');
  assert.equal(await firstControl.evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Tab');
  assert.equal(await page.getByLabel('项目训练单元').evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  assert.equal(await section.getByLabel('写下实现').inputValue(),'// saved draft');
  // A later submitted paper must not hide an earlier paper that is still running.
  await action('← 学习驾驶舱');
  await page.getByText('我的学习记录',{exact:true}).click();
  await action('查看限时模拟记录');
  await section.getByRole('combobox',{name:'试卷',exact:true}).selectOption(MOCK_FORMS[2].id);
  await action('开始计时作答');await action('准备交卷');await action('确认交卷并复盘');
  await action('← 学习驾驶舱');await action('继续本次模拟');
  assert.equal(await section.getByLabel('写下实现').inputValue(),'// saved draft');
  await page.reload();
  assert.equal(await section.getByLabel('写下实现').inputValue(),'// saved draft');
  const download=page.waitForEvent('download');await action('下载实现和公开测试');
  assert.equal((await download).suggestedFilename(),'nearest.cpp');
  const questions=makeMockPrompts(MOCK_FORMS[0].id,0);
  await section.getByLabel(questions[0].prompt).fill(questions[0].expected);
  await section.getByLabel(questions[1].prompt).fill('0');
  await section.getByLabel(MOCK_FORMS[0].oral).fill('一个代价为 10 的直达边。');
  await action('准备交卷');await action('确认交卷并复盘');
  await section.getByRole('heading',{name:'手算核对 · 1 / 2'}).waitFor();
  const gap=section.getByLabel('这次最需要补哪一环？');
  await gap.selectOption('coding');
  await section.locator('.mock-actions').getByRole('button',{name:'补练 · 区分发现和处理'}).click();
  const codingDrill=page.locator('[data-training-chapter="grid-shortest-path"][data-retrieval-stage="follow-up"]');
  await codingDrill.getByRole('heading',{name:'区分发现和处理'}).waitFor();
  const drillInput=codingDrill.locator('form input');
  await drillInput.fill('2');
  await codingDrill.getByRole('button',{name:'核对这道题'}).click();
  await codingDrill.getByText(/核对正确/).waitFor();
  await page.reload();
  await codingDrill.getByRole('button',{name:'返回本次模拟复盘'}).press('Enter');
  assert.equal(await gap.inputValue(),'coding');
  await section.getByText('查看实现与本人记录的测试输出',{exact:true}).click();
  assert.equal(await section.locator('details[open] pre').textContent(),'// saved draft');
  await gap.selectOption('contract');
  await section.locator('.mock-actions').getByRole('button',{name:/补练/}).click();
  const followUp=page.locator('[data-training-chapter="visual-place-retrieval"][data-retrieval-stage="follow-up"]');
  await followUp.getByRole('heading',{name:'把候选命中换成查询命中率'}).waitFor();
  await action('返回本次模拟复盘');
  assert.equal(await gap.inputValue(),'contract');
  await action('← 学习驾驶舱');await action('进入限时模拟');
  await section.getByRole('combobox',{name:'试卷',exact:true}).selectOption(MOCK_FORMS[1].id);
  await section.getByRole('combobox',{name:'时长',exact:true}).selectOption('20');
  await action('开始计时作答');
  const future=Date.now()+21*60000;
  await page.clock.setFixedTime(new Date(future));await page.reload();
  await section.getByText(/时间到，已收卷/).waitFor();
  assert.equal(await section.getByLabel('写下实现').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  await action('返回试卷与历史');
  await section.getByText('我的模拟记录（3）',{exact:true}).click();
  assert.equal(await section.locator('.mock-history button').count(),3);
  const systems=MOCK_FORMS.find(form=>form.id==='camera-deadline-v1');
  await section.getByRole('combobox',{name:'试卷',exact:true}).selectOption(systems.id);
  await action('开始计时作答');
  await section.getByText('c++ -std=c++17 latest_frame.cpp -o exam && ./exam',{exact:true}).waitFor();
  await section.getByText('看一组输入与输出',{exact:true}).click();
  await section.getByText(systems.example,{exact:true}).waitFor();
  const packet=page.waitForEvent('download');
  await action('下载实现和公开测试');
  assert.equal((await packet).suggestedFilename(),systems.filename);
  const [latency,pose]=makeMockPrompts(systems.id,0);
  await section.getByLabel(latency.prompt).fill('4');
  await section.getByLabel(pose.prompt).fill(pose.expected);
  await action('准备交卷');await action('确认交卷并复盘');
  await section.getByRole('heading',{name:'手算核对 · 1 / 2'}).waitFor();
  await section.getByText('第 1 题 · 待补练',{exact:true}).click();
  await section.locator('details[open]').getByRole('button',{name:/补练/}).click();
  await page.locator('[data-training-chapter="camera-buffer"][data-retrieval-stage="follow-up"]').waitFor();
  await action('返回本次模拟复盘');
  await action('返回试卷与历史');
  await section.getByRole('combobox',{name:'试卷',exact:true}).selectOption(systems.id);
  await action('开始计时作答');
  const secondSystems=resolveMockPaper({formId:systems.id,paperVersion:'transfer-v1'});
  await section.getByText('迁移卷',{exact:true}).waitFor();
  await section.getByText(secondSystems.signature,{exact:true}).waitFor();
  await section.getByLabel(secondSystems.oral,{exact:true}).waitFor();
  const secondPacket=page.waitForEvent('download');
  await action('下载实现和公开测试');
  assert.equal((await secondPacket).suggestedFilename(),secondSystems.filename);
  assert.deepEqual(errors,[]);
  await verifyPaperVersions(browser);
  await verifyMockFollowUp(browser);
  console.log('混合模拟已验证原卷和迁移卷的作答、下载、刷新续考、封卷复盘、首页待补练与旧备份恢复。');
} finally {await browser.close();}

async function verifyPaperVersions(browser) {
  const context=await browser.newContext({viewport:{width:390,height:844}});
  try {
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/api/config',r=>r.fulfill({json:{supabaseUrl:null,supabaseKey:null}}));
    const form=MOCK_FORMS[0], futureForm=MOCK_FORMS[1];
    const transfer=resolveMockPaper({formId:form.id,paperVersion:'transfer-v1'});
    const now=Date.now();
    // Literal old schema. An odd numeric variant is still the original coding paper.
    const active={id:'old-active',formId:form.id,variant:3,startedAt:now-120_000,
      deadline:now+20*60_000,answers:{},code:'// old handwritten code',oral:'old explanation',output:'',transfer:''};
    const older={...active,id:'old-finished',variant:1,startedAt:now-7_200_000,
      deadline:now-6_000_000,finishedAt:now-6_010_000,code:'// earlier code'};
    const unknown={...older,id:'future-format',formId:futureForm.id,paperVersion:'future-v9'};
    const attempts=Object.fromEntries([active,older,unknown].map(a=>[a.id,a]));
    const backup={version:4,scope:'user_workspace',data:{progress:{__mockPractice__:{attempts}},papers:[]}};
    const button=(label,scope=page)=>scope.getByRole('button',{name:label,exact:true});
    const panel=page.locator('.mock-session');
    await page.goto(base);
    await page.locator('nav [data-page="account"]').click();
    page.once('dialog',dialog=>dialog.accept());
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),button('导入备份').click()]);
    await chooser.setFiles({name:'practice.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
    await page.getByText('学习工作区已导入。',{exact:true}).waitFor();
    await page.locator('nav [data-page="dashboard"]').click();
    await button('继续本次模拟').click();
    await panel.getByText('原卷',{exact:true}).waitFor();
    assert.equal(await panel.getByLabel('写下实现').inputValue(),active.code);
    assert.equal(await panel.getByLabel(form.oral).inputValue(),active.oral);
    async function downloadIs(paper,source) {
      const [download]=await Promise.all([page.waitForEvent('download'),button('下载实现和公开测试',panel).click()]);
      assert.equal(download.suggestedFilename(),paper.filename);
      assert.equal(await readFile(await download.path(),'utf8'),mockDownload(paper,source));
    }
    await downloadIs(form,active.code);
    await button('准备交卷',panel).click();
    await button('确认交卷并复盘',panel).click();
    await panel.getByText('第一轮口试 · 回答与核对要点',{exact:true}).click();
    await panel.getByText(form.oral,{exact:true}).waitFor();
    await panel.getByText(active.oral,{exact:true}).waitFor();
    await button('返回试卷与历史',panel).click();
    await panel.getByText('我的模拟记录（3）',{exact:true}).click();
    await panel.locator('.mock-history').getByRole('button',{name:/未识别版本/}).click();
    await panel.getByText(/当前应用无法打开这份试卷版本/).waitFor();
    assert.equal(await panel.getByLabel('写下实现').count(),0);
    assert.equal(await panel.getByRole('heading',{name:/手算核对/}).count(),0);
    await button('← 学习驾驶舱',panel).click();
    await button('进入限时模拟').click();
    await panel.getByRole('combobox',{name:'试卷',exact:true}).selectOption(form.id);
    await button('开始计时作答',panel).click();
    const newCode='// handwritten solution for the transfer problem';
    const newOral='My second explanation';
    async function checkTransferAttempt() {
      await panel.getByText('迁移卷',{exact:true}).waitFor();
      await panel.getByText(transfer.signature,{exact:true}).waitFor();
      assert.equal(await panel.getByLabel(form.oral,{exact:true}).count(),0);
      await panel.getByLabel(transfer.transfer,{exact:true}).waitFor();
    }
    await checkTransferAttempt();
    await panel.getByLabel('写下实现').fill(newCode);
    await panel.getByLabel(transfer.oral).fill(newOral);
    await page.reload();
    await checkTransferAttempt();
    assert.equal(await panel.getByLabel('写下实现').inputValue(),newCode);
    assert.equal(await panel.getByLabel(transfer.oral).inputValue(),newOral);
    await downloadIs(transfer,newCode);
    await button('准备交卷',panel).click();
    await button('确认交卷并复盘',panel).click();
    await page.reload();
    await panel.getByText('迁移卷',{exact:true}).waitFor();
    await panel.getByText('第一轮口试 · 回答与核对要点',{exact:true}).click();
    await panel.getByText(transfer.oral,{exact:true}).waitFor();
    await panel.getByText(transfer.rubric,{exact:true}).waitFor();
    await panel.getByText(newOral,{exact:true}).waitFor();
    await panel.getByText('第二轮口试 · 项目迁移',{exact:true}).click();
    await panel.getByText(transfer.transfer,{exact:true}).waitFor();
    await panel.getByText(transfer.transferRubric,{exact:true}).waitFor();
    assert.equal(await panel.getByLabel('写下实现').count(),0);
    await button('返回试卷与历史',panel).click();
    await panel.getByRole('combobox',{name:'试卷',exact:true}).selectOption(form.id);
    await button('开始计时作答',panel).click();
    await panel.getByText('原卷',{exact:true}).waitFor();
    await panel.getByLabel(form.oral,{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
  } finally {await context.close();}
}

async function verifyMockFollowUp(browser) {
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try {
    const page=await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.route('**/api/config',route=>route.fulfill({json:{supabaseUrl:null,supabaseKey:null}}));
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const form=MOCK_FORMS.find(item=>item.id==='search-vpr-v1');
    const skill='从第零层开始数边';
    const queue=page.getByRole('region',{name:'模拟待补练',exact:true});
    const paper=page.locator('.mock-session');
    const drill=page.locator('[data-training-chapter="grid-shortest-path"][data-retrieval-stage="follow-up"]');
    const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
    const enter=(scope,name)=>button(scope,name).press('Enter');
    const skillButton=button(queue,'补练 · '+skill);
    async function submitOneMiss(variant,answer) {
      await enter(page,'进入限时模拟');
      await paper.getByRole('combobox',{name:'试卷',exact:true}).selectOption(form.id);
      await enter(paper,'开始计时作答');
      const prompts=makeMockPrompts(form.id,variant);
      await paper.getByLabel(prompts[0].prompt,{exact:true}).fill(answer);
      assert.equal(await paper.getByLabel(prompts[1].prompt,{exact:true}).inputValue(),'');
      await enter(paper,'准备交卷');
      await enter(paper,'确认交卷并复盘');
      await paper.getByRole('heading',{name:'手算核对 · 0 / 2'}).waitFor();
    }
    async function seeSource(version) {
      await skillButton.waitFor();
      const text=await queue.innerText();
      assert.ok(text.includes(form.title) && text.includes(version) && /手算/.test(text));
      assert.ok(!text.includes('把候选命中换成查询命中率'),'Unanswered question should not be a recorded miss');
    }
    async function checkInDrill(answer,correct) {
      await skillButton.press('Enter');
      await drill.getByRole('heading',{name:skill}).waitFor();
      const field=drill.getByRole('textbox');
      await field.fill(answer);
      await field.press('Tab');
      const check=button(drill,'核对这道题');
      assert.equal(await check.evaluate(node=>document.activeElement===node),true);
      await page.keyboard.press('Enter');
      await drill.getByRole('status').filter({hasText:correct?'核对正确':'再试一次'}).waitFor();
    }

    await page.goto(base);
    await submitOneMiss(0,'-901');
    await enter(paper,'← 学习驾驶舱');
    await seeSource('原卷');
    assert.equal(await queue.getByRole('button').count(),1);
    await page.reload();
    await seeSource('原卷');
    const width=await page.evaluate(()=>({viewport:innerWidth,content:document.documentElement.scrollWidth}));
    assert.deepEqual(width,{viewport:390,content:390});
    await checkInDrill('42',false);
    await enter(drill,'← 学习驾驶舱');
    await page.reload();
    await seeSource('原卷');
    await checkInDrill('3',true);
    await page.reload();
    await enter(drill,'返回本次模拟复盘');
    await paper.getByText('原卷',{exact:true}).waitFor();
    const originalAnswer=paper.getByText('第 1 题 · 待补练',{exact:true});
    await originalAnswer.press('Enter');
    await paper.getByText(/你的答案：-901/).waitFor();
    await paper.getByRole('heading',{name:'手算核对 · 0 / 2'}).waitFor();
    await enter(paper,'← 学习驾驶舱');
    await page.reload();
    await button(page,'进入限时模拟').waitFor();
    assert.equal(await skillButton.count(),0,'Correct later practice should clear the old task');

    await submitOneMiss(1,'-902');
    await enter(paper,'← 学习驾驶舱');
    await seeSource('迁移卷');
    await skillButton.press('Enter');
    await enter(drill,'返回本次模拟复盘');
    await paper.getByText('迁移卷',{exact:true}).waitFor();
    await originalAnswer.press('Enter');
    await paper.getByText(/你的答案：-902/).waitFor();

    // A self-assessment adds a separate reason the learner selected.
    await paper.getByLabel('这次最需要补哪一环？').selectOption('coding');
    await enter(paper,'← 学习驾驶舱');
    await queue.locator('summary').filter({hasText:/其余/}).press('Enter');
    await button(queue,'补练 · 区分发现和处理').waitFor();
    assert.ok((await queue.innerText()).includes('自选复盘'));
    assert.deepEqual(errors,[]);
  } finally {await context.close();}
}
