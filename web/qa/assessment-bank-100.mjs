// Exercise the built guest site and its actual public sample API.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {publicSuite} from '../lib/tasks.js';

const base = process.env.BASE_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHANNEL});
try {
  const page = await browser.newPage({viewport:{width:1440,height:1000}});
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  const response = await page.goto(base);
  assert.equal(response.status(),200);
  await page.locator('.learn-hero').waitFor();
  await page.locator('nav [data-page="code"]').click();
  const picker = page.getByLabel('选择评测题',{exact:true});
  const path = page.getByLabel('递进训练路径');
  await path.waitFor();
  assert.equal(await path.locator('option').count(),19);
  await path.selectOption({label:'图搜索与路径规划'});
  const values = ()=>picker.locator('option').evaluateAll(options=>options.map(o=>o.value));
  assert.deepEqual(await values(),['connected_components','bfs','union_find','topological_sort','dijkstra','astar']);
  await picker.selectOption('connected_components');
  assert.ok(await page.getByText(/第 1\/6 关/).count()>0);
  assert.ok(await page.getByText(/实际应用：/).count()>0);
  await page.getByRole('button',{name:/下一关：/}).click();
  assert.equal(await picker.inputValue(),'bfs');
  await path.selectOption('全部');

  const ids = await values();
  assert.equal(ids.length,100);
  assert.equal(new Set(ids).size,100);
  assert.ok(ids.includes('jump_game') && !ids.includes('longest_increasing_subsequence'));
  const categories = new Set(), levels = new Set(), ros = [];
  for (const id of ids) {
    await picker.selectOption(id);
    const [category,level] = (await page.locator('.task-header-title .pill').innerText()).split(' · ');
    categories.add(category);
    levels.add(level);
    const readiness = page.locator('details.assessment-readiness');
    await readiness.locator('summary').click();
    assert.ok(await readiness.locator('.assessment-path-row').count()>0,id);
    assert.ok(await readiness.getByRole('button',{name:/提前挑战|开始评测/}).isVisible(),id);
    const sample = page.locator('details.sample-panel');
    await sample.locator('summary').click();
    const run = page.getByRole('button',{name:'运行公开样例',exact:true});
    const langs = await page.locator('#code-language option').evaluateAll(options=>options.map(o=>o.value));
    assert.equal(await page.getByRole('button',{name:/提交完整测试集|等待前置关卡/}).count(),1,id);
    if (id.startsWith('ros_')) {
      ros.push(id);
      assert.deepEqual(langs,['ros2_python']);
      assert.ok(await run.isDisabled(),id);
      assert.match(await sample.innerText(),/ROS 2.*完整评测/);
      assert.equal(await sample.locator('.sample-case').count(),0);
      continue;
    }
    assert.deepEqual(langs.sort(),['cpp','python'],id);
    assert.ok(await run.isEnabled(),id);
    const http = await page.request.get(new URL('/api/samples?task_id='+encodeURIComponent(id),base).href);
    assert.equal(http.status(),200,id);
    const actual = await http.json();
    const expected = publicSuite(id).map(({name,input,expected})=>({name,input,expected}));
    assert.ok(expected.length>0,id);
    assert.equal(actual.task_id,id);
    // Compare the wire representation: JSON serializes -0 in numeric fixtures as 0.
    assert.deepEqual(actual.samples,JSON.parse(JSON.stringify(expected)),id);
    await sample.locator('.sample-case').first().waitFor();
    const displayed = await sample.locator('.sample-case').evaluateAll(cases=>cases.map(item=>{
      const [input,expected] = [...item.querySelectorAll('.sample-io pre')].map(node=>JSON.parse(node.textContent));
      return {name:item.querySelector('strong').textContent,input,expected};
    }));
    assert.deepEqual(displayed,actual.samples,id);
  }
  assert.deepEqual(ros.sort(),['ros_action','ros_service','ros_tf','ros_topic']);
  assert.ok(categories.size>=7);
  assert.ok(['入门','基础','进阶','综合挑战'].every(level=>levels.has(level)));
  const difficulty = page.getByLabel('原始难度标签');
  await difficulty.selectOption('综合挑战');
  const challengeIds = await values();
  assert.ok(challengeIds.length>0 && challengeIds.length<100);
  await difficulty.selectOption('全部');
  await page.locator('#code-search').fill('QA no matching task 67531');
  assert.equal((await values()).length,0);
  await page.getByRole('button',{name:'清除筛选',exact:true}).click();
  assert.equal((await values()).length,100);
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  await page.locator('nav [data-page="courses"]').click();
  await page.locator('.learn-course-list .course-item').first().waitFor();
  assert.equal(await page.locator('.learn-course-list .course-item').count(),96);
  for (const id of ['u2','u3']) {
    await page.locator('.course-item[data-unit="'+id+'"]').click();
    await page.locator('[data-stage="2"]').click();
    assert.match(await page.locator('#toast').innerText(),/先在讲解阶段/);
    await page.locator('[data-stage="1"]').click();
    const worked = page.locator('[data-check="worked"]');
    await worked.locator('input').fill('3');
    await worked.getByRole('button',{name:'核对答案',exact:true}).click();
    await page.locator('[data-stage="2"]').click();
    assert.ok(await page.locator('.learn-links .assessment-path-card').count()>0,id);
  }
  assert.ok(await page.getByText(/图搜索：从图表示到可验证的最短路/).count()>0);
  assert.ok(await page.getByText(/第 5 步｜A\*/).count()>0);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({tasks:ids.length,algorithmSampleLists:ids.length-ros.length,rosTasks:ros.length,paths:18,courses:96,mobileWidth:390}));
} finally {await browser.close();}
