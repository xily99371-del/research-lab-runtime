// Run on the guest preview. Seed one pre-weekly workspace as created by the earlier build.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {TRAINING_CHAPTERS} from '../src/guided/training-catalog.js';
import {legacyWeeklyPrompt,makeWeeklyPrompt} from '../src/guided/weekly-practice.js';

const legacy = TRAINING_CHAPTERS[0];
const camera = TRAINING_CHAPTERS.find(chapter=>chapter.id==='camera-buffer');
const base = process.env.BASE_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL});
try {
  const app = await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];
  app.on('pageerror',error=>errors.push(error.message));
  let day = new Date(2027,1,1,14);
  await app.clock.setFixedTime(day);
  await app.addInitScript(({legacy,camera})=>{
    if (localStorage.getItem('research-lab-v34:guest')) return;
    const progress = {
      [legacy.courseId]:{learning:{retrievalPractice:{stage:'done',code:'preserved',reviewCheck:{correct:true,answer:'75%'}}}},
      [camera.courseId]:{learning:{projectPractice:{[camera.id]:{stage:'review',reviewDue:'2027-01-31T00:00:00Z'}}}}
    };
    const state={progress,drafts:{},research:[],papers:[],weeks:[],attempts:[],mentors:[],projects:[]};
    localStorage.setItem('research-lab-v34:guest',JSON.stringify({data:state,base:state,version:0,dirty:false}));
  },{legacy,camera});
  await app.goto(base);
  const picker = app.getByLabel('项目训练单元');
  const panel = app.locator('.retrieval-session');
  const weekly = panel.locator('.weekly-review');
  const action = name=>panel.getByRole('button',{name,exact:true}).click();
  const home = ()=>action('← 学习驾驶舱');
  const advanceDays = async days=>{
    day = new Date(day.getFullYear(),day.getMonth(),day.getDate()+days,14);
    await app.clock.setFixedTime(day);
    await app.reload();
  };

  await app.getByRole('button',{name:'开始今日复习',exact:true}).click();
  await panel.getByLabel(camera.review.prompt).fill(camera.review.expected);
  await action('核对复习结果');
  assert.equal(await panel.getAttribute('data-retrieval-stage'),'done');
  assert.match(await weekly.locator('summary').first().innerText(),/下次跨周复习/);
  await home();
  await picker.selectOption(legacy.id);
  await app.locator('#retrieval-start').click();
  await weekly.locator('summary').click();
  await action('安排一周后复习');
  await action('暂停每周安排');
  assert.match(await weekly.locator('summary').first().innerText(),/已暂停/);
  await action('恢复每周安排');
  assert.match(await weekly.locator('summary').first().innerText(),/下次跨周复习/);
  await action('暂停每周安排');
  await home();

  // A deliberate selection works now. Opening the dashboard next week considers newly due work.
  await picker.selectOption(legacy.id);
  assert.equal(await picker.inputValue(),legacy.id);
  await advanceDays(7);
  assert.equal(await picker.inputValue(),camera.id);
  await app.getByText('我的学习记录',{exact:true}).click();
  const row = app.locator('.training-history-row').first();
  assert.equal(await row.getAttribute('data-chapter'),camera.id);
  assert.match(await row.innerText(),/跨周复习已到期/);
  await row.getByRole('button',{name:'开始到期复测'}).click();
  await panel.getByRole('heading',{name:'跨周复习',exact:true}).waitFor();
  const first = makeWeeklyPrompt(camera.id,1);
  const second = makeWeeklyPrompt(camera.id,2);
  const retry = makeWeeklyPrompt(camera.id,1,1);
  const cameraRecord=()=>app.evaluate(({courseId,id})=>JSON.parse(localStorage.getItem('research-lab-v34:guest')).data.progress[courseId].learning.projectPractice[id],camera);
  await weekly.getByLabel(first.prompt).fill('不确定');
  await app.reload();
  assert.equal(await weekly.getByLabel(first.prompt).inputValue(),'不确定');
  await action('核对跨周变式');
  assert.match(await weekly.innerText(),/次日换数据再练/);
  assert.equal(await weekly.getByRole('button',{name:'核对跨周变式'}).count(),0);
  const afterMiss=(await cameraRecord()).weeklyPractice;
  await home();
  await app.getByText('我的学习记录',{exact:true}).click();
  const cameraRow=app.locator('.training-history-row[data-chapter="camera-buffer"]');
  const weak=camera.steps.find(step=>step.id===first.stepId);
  const practice=cameraRow.getByRole('button',{name:'复练 · '+weak.title,exact:true});
  await practice.click();
  await panel.getByLabel(weak.check.prompt).fill(weak.check.expected);
  await action('核对这道题');
  assert.match(await panel.getByRole('status').innerText(),/核对正确/);
  assert.deepEqual((await cameraRecord()).weeklyPractice,afterMiss);
  await home();
  await app.getByText('我的学习记录',{exact:true}).click();
  assert.equal(await practice.count(),0);
  await advanceDays(1);
  await app.getByRole('button',{name:'开始跨周复习',exact:true}).click();
  assert.notEqual(retry.prompt,first.prompt);
  assert.notEqual(retry.expected,first.expected);
  assert.equal(await weekly.getByLabel(first.prompt).count(),0);
  assert.equal(await weekly.getByText(/参考答案：/).count(),0);
  assert.equal(await weekly.getByLabel(retry.prompt).inputValue(),'');
  await weekly.getByLabel(retry.prompt).fill(retry.expected);
  await action('核对跨周变式');
  await weekly.getByText('查看跨周作答记录（2）',{exact:true}).click();
  assert.equal(await weekly.locator('.weekly-attempt').count(),2);
  assert.match(await weekly.innerText(),/不确定/);
  await home();
  await advanceDays(7);
  await app.getByRole('button',{name:'开始跨周复习',exact:true}).click();
  await weekly.getByLabel(second.prompt).fill(String(second.expected));
  await action('核对跨周变式');
  const records = await app.evaluate(()=>JSON.parse(localStorage.getItem('research-lab-v34:guest')).data.progress);
  const current = records[camera.courseId].learning.projectPractice[camera.id];
  assert.equal(current.stage,'done');
  assert.equal(current.reviewCheck.answer,camera.review.expected);
  assert.equal(current.weeklyPractice.round,3);
  assert.deepEqual(Object.values(current.weeklyPractice.attempts).map(x=>[x.round,x.correct]),[[1,false],[1,true],[2,true]]);
  assert.deepEqual(Object.values(current.weeklyPractice.attempts).map(x=>[x.prompt,x.stepId]),[first,retry,second].map(q=>[q.prompt,q.stepId]));
  assert.equal(records[legacy.courseId].learning.retrievalPractice.code,'preserved');
  assert.equal(await app.evaluate(()=>document.documentElement.scrollWidth),390);

  // An older build allowed drafting the same question again after an incorrect answer.
  const upgraded=await browser.newPage({viewport:{width:390,height:844}});
  const grid=TRAINING_CHAPTERS.find(item=>item.id==='grid-shortest-path');
  const old=legacyWeeklyPrompt(grid.id,5);
  await upgraded.clock.setFixedTime(day);
  await upgraded.addInitScript(({grid,old})=>{
    if (localStorage.getItem('research-lab-v34:guest')) return;
    const weeklyPractice={round:5,draft:'旧题推到第二步',dueAt:'2027-01-03T00:00:00Z',
      attempts:{old:{round:5,answer:'1',correct:false,at:'2027-01-02T00:00:00Z',prompt:old.prompt,expected:old.expected,explanation:old.explanation}}};
    const progress={[grid.courseId]:{learning:{projectPractice:{[grid.id]:{stage:'done',weeklyPractice}}}}};
    localStorage.setItem('research-lab-v34:guest',JSON.stringify({data:{progress},version:0,dirty:false}));
  },{grid,old});
  await upgraded.goto(base);
  await upgraded.getByRole('button',{name:'开始跨周复习',exact:true}).click();
  const currentQuestion=upgraded.locator('.weekly-review form input');
  assert.equal(await currentQuestion.inputValue(),'');
  assert.notEqual(await currentQuestion.locator('..').innerText(),old.prompt);
  await upgraded.getByText('查看旧题未提交的草稿',{exact:true}).click();
  await upgraded.getByText('旧题推到第二步',{exact:true}).waitFor();
  await currentQuestion.fill('新的手算');
  await upgraded.reload();
  assert.equal(await currentQuestion.inputValue(),'新的手算');
  await upgraded.close();
  assert.deepEqual(errors,[]);
  console.log('首轮记录兼容、周复习安排与暂停、首页到期排序、错题专项回练、次日陌生变式与跨周历史通过。');
} finally {await browser.close();}
