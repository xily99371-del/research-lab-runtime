// Run with the same local guest preview and Playwright setup as project-learning.mjs.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {TRAINING_CHAPTERS,saveTrainingRecord} from '../src/guided/training-catalog.js';
import {TRANSFER_CHALLENGES} from '../src/guided/project-transfer.js';
import {emptyState} from '../src/state.js';

const base = process.env.BASE_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL});
try {
  const page = await browser.newPage({viewport:{width:390,height:844}});
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  const data = emptyState();
  const ctx = {data,changed(){}};
  const tomorrow = new Date(Date.now()+86400000).toISOString();
  TRAINING_CHAPTERS.forEach((chapter,index)=>{
    saveTrainingRecord(ctx,chapter,index===0 ? {stage:'review',reviewDue:tomorrow} : {stage:'done'});
  });
  await page.addInitScript(data=>{
    const key = 'research-lab-v34:guest';
    if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify({data,base:data,version:0,dirty:false}));
  },data);
  await page.route('**/api/config',route=>route.fulfill({json:{supabaseUrl:null,supabaseKey:null}}));
  await page.goto(base);
  for (const chapter of TRAINING_CHAPTERS) {
    await page.locator('#training-chapter').selectOption(chapter.id);
    await page.locator('#retrieval-start').click();
    const experiment = page.locator('[data-transfer-challenge="'+chapter.id+'"]');
    const challenge = TRANSFER_CHALLENGES[chapter.id];
    await experiment.locator('summary').click();
    assert.equal(await experiment.getByRole('table').getByRole('row').count(),challenge.rows.length+1);
    assert.equal(await experiment.getByText(challenge.findings).count(),0);
    await experiment.getByLabel('实验假设与对照条件').fill('保持其他条件相同，改变一项。');
    await experiment.getByRole('button',{name:'保存自述实验并对照要点'}).click();
    assert.equal(await experiment.getByText(challenge.findings).count(),0);
    await page.reload();
    await experiment.locator('summary').click();
    assert.equal(await experiment.getByLabel('实验假设与对照条件').inputValue(),'保持其他条件相同，改变一项。');
    const observation = chapter.id==='camera-buffer' ?
      '1 槽接收 4 帧且全部及时；2 槽接收 5 帧，仅 2 帧及时。G 的时延从 8 ms 增到 12 ms。' :
      '已在合成输入上完成手算，结果已记录。';
    await experiment.getByLabel('实际观测（手算或本地运行的数值）').fill(observation);
    await experiment.getByLabel('反例、假设边界或局限').fill('改变采样条件后仍需复测。');
    await experiment.getByRole('button',{name:'保存自述实验并对照要点'}).click();
    assert.equal(await experiment.getByText(challenge.findings).isVisible(),true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.getByRole('button',{name:'← 学习驾驶舱'}).click();
  }
  const first = TRAINING_CHAPTERS[0];
  await page.clock.setFixedTime(new Date(Date.now()+2*86400000));
  await page.reload();
  await page.locator('#training-chapter').selectOption(first.id);
  await page.locator('#retrieval-start').click();
  await page.getByLabel(first.review.prompt).fill(first.review.expected);
  await page.getByRole('button',{name:'核对复习结果'}).click();
  const firstExperiment = page.locator('[data-transfer-challenge="'+first.id+'"]');
  await firstExperiment.locator('summary').click();
  assert.equal(await firstExperiment.getByLabel('反例、假设边界或局限').inputValue(),'改变采样条件后仍需复测。');
  await firstExperiment.getByLabel('反例、假设边界或局限').fill('次日复测发现 Q2 的结果不同。');
  await firstExperiment.getByRole('button',{name:'保存自述实验并对照要点'}).click();
  await page.reload();
  await firstExperiment.locator('summary').click();
  assert.equal(await firstExperiment.getByLabel('反例、假设边界或局限').inputValue(),'次日复测发现 Q2 的结果不同。');
  assert.deepEqual(errors,[]);
  console.log(TRAINING_CHAPTERS.length+' mobile transfer experiments passed: drafts, self-reports, references, and next-day revision.');
} finally {
  await browser.close();
}
