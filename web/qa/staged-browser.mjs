// Run after installing Playwright in a disposable QA environment.
// BASE_URL may point to a local build or the deployed site. No real login/data writes.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {GUIDES} from '../src/guided/catalog.js';
import deployment from '../vercel.json' with {type:'json'};
const base=process.env.BASE_URL||'http://127.0.0.1:4173';
const browser=await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHANNEL});
const errors=[];
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 page.on('pageerror',e=>errors.push(e.message));
 const cspViolations=[];
 await page.exposeFunction('recordPolicyViolation',issue=>cspViolations.push(issue));
 await page.addInitScript(()=>{
  document.addEventListener('securitypolicyviolation',event=>window.recordPolicyViolation({
   page:location.href,directive:event.effectiveDirective,blocked:event.blockedURI
  }));
 });
 const response=await page.goto(base,{waitUntil:'networkidle'});assert.equal(response.status(),200);
 const expectedHeaders=deployment.headers.find(rule=>rule.source==='/(.*)').headers;
 for(const {key,value} of expectedHeaders)assert.equal(await response.headerValue(key),value,key);
 await page.waitForSelector('.learn-hero');
 assert.doesNotMatch(await page.locator('body').innerText(),/\\u[0-9a-f]{4}/i);
 await page.locator('nav button[data-page="courses"]').click();
 await page.locator('.learn-course-list .course-item').first().waitFor();
 assert.equal(await page.locator('.learn-course-list .course-item').count(),96);
 const mathErrors=[];let renderedMath=0;
 for(let i=0;i<96;i++){
  await page.locator('.learn-course-list .course-item').nth(i).click();
  assert.equal(await page.locator('.learn-stages [role="tab"]').count(),5);
  await page.locator('[data-stage="1"]').click();
  renderedMath+=await page.locator('.learn-main .katex').count();
  if(await page.locator('.math-parse-error,.katex-error').count())mathErrors.push(await page.locator('.learn-main h2').innerText());
 }
 assert.deepEqual(mathErrors,[]);assert.ok(renderedMath>450);
 await page.locator('.course-item[data-unit="u9"]').click();await page.locator('[data-stage="1"]').click();
 const positionedMath=await page.locator('.learn-main .katex-html .vlist > span[style]').evaluateAll(nodes=>nodes.some(node=>{
  const top=node.style.top;
  const rendered=getComputedStyle(node);
  return top.endsWith('em') && parseFloat(top)!==0 && node.closest('.katex-html').getBoundingClientRect().height>0
   && Math.abs(parseFloat(rendered.top)-parseFloat(top)*parseFloat(rendered.fontSize))<0.1;
 }));
 assert.ok(positionedMath,'数学上下标或分式须按 KaTeX 指定的字号与位置显示');
 const check=page.locator('[data-check="worked"]');
 await check.locator('input').fill('0');await check.getByRole('button',{name:'核对答案',exact:true}).click();assert.match(await check.locator('.learn-feedback').innerText(),/暂未通过/);
 await check.locator('input').fill('[11,4]');await check.getByRole('button',{name:'核对答案',exact:true}).click();assert.match(await check.locator('.learn-feedback').innerText(),/核对正确/);
 await page.locator('[data-stage="2"]').click();await page.getByRole('button',{name:'展开第1层提示'}).click();
 await page.reload({waitUntil:'networkidle'});await page.locator('.course-item[data-unit="u9"]').click();await page.locator('[data-stage="2"]').click();assert.match(await page.locator('.learn-stage-content').innerText(),/提示1/);
 const stage = n=>page.locator('[data-stage="'+n+'"]');
 const active = async n=>assert.equal(await stage(n).getAttribute('aria-selected'),'true');
 const independentEvidence=id=>page.evaluate(id=>JSON.parse(localStorage.getItem('research-lab-v34:guest')).data.progress[id].learning.evidence.independent,id);
 const saveEvidence = async values=>{
  const form=page.locator('.learn-evidence');
  const fields=form.locator('textarea');
  assert.equal(await fields.count(),values.length);
  for (const [i,value] of values.entries()) await fields.nth(i).fill(value);
  await form.getByRole('button',{name:'提交本阶段证据',exact:true}).click();
 };
 await stage(3).click();
 await active(2);
 assert.match(await page.locator('#toast').innerText(),/先提交带提示练习/);
 await saveEvidence(['输入 [1,2]，记录公开算例的实际输出','手工核对每一行的内积']);
 await stage(3).click();
 await active(3);
 assert.equal(await page.locator('.learn-code').count(),0);
 await stage(4).click();
 await active(3);
 assert.match(await page.locator('#toast').innerText(),/先提交独立实现/);
 await saveEvidence(['QA example source','QA test outputs','QA explanation']);
 const unassisted=await independentEvidence('u9');
 assert.equal(unassisted.assisted,false);
 assert.deepEqual(unassisted.helpSources,[]); // Initial guided practice included a hint.
 await page.reload({waitUntil:'networkidle'});
 await page.locator('.course-item[data-unit="u9"]').click();
 assert.match(await page.locator('.course-item[data-unit="u9"] small').innerText(),/实现已提交/);
 assert.equal(await page.locator('.learn-evidence textarea').first().inputValue(),'QA example source');
 assert.match(await page.locator('.learn-evidence').innerText(),/提交前未记录到站内帮助/);
 await stage(2).click();await active(2);
 await stage(3).click();await active(3);
 await page.getByRole('button',{name:'提交本阶段证据',exact:true}).click();
 assert.deepEqual(await independentEvidence('u9'),unassisted);
 await stage(4).click();
 await active(4);
 await saveEvidence(['固定样例与扰动变量','手算基线与观测','说明适用范围']);
 await page.reload({waitUntil:'networkidle'});
 await page.locator('.course-item[data-unit="u9"]').click();
 assert.match(await page.locator('.course-item[data-unit="u9"] small').innerText(),/迁移已记录/);
 await page.locator('.course-item[data-unit="u1"]').click();
 await stage(1).click();
 const u1Check=page.locator('[data-check="worked"]');
 await u1Check.locator('input').fill(GUIDES.u1.worked.answer);
 await u1Check.getByRole('button',{name:'核对答案',exact:true}).click();
 await stage(2).click();await active(2);
 await saveEvidence(['记录样例输出','核对预期结果']);
 await stage(3).click();await active(3);
 await page.getByRole('button',{name:'回到带提示练习',exact:true}).click();
 await page.getByRole('button',{name:'展开第1层提示'}).click();
 await stage(1).click();
 await page.locator('summary').filter({hasText:'查看分步答案'}).click();
 await stage(3).click();await active(3);
 const direct=page.locator('details').filter({has:page.locator('summary').filter({hasText:'需要帮助：查看定位问题提示'})});
 assert.equal(await direct.evaluate(node=>node.open),false);
 await saveEvidence(['独立实现草稿','记录测例和修复','解释核心逻辑']);
 const assisted=await independentEvidence('u1');
 assert.equal(assisted.assisted,true);
 assert.deepEqual(assisted.helpSources,['practice','practiceHint','explain','workedAnswer']);
 await direct.locator('summary').first().click();
 assert.equal(await direct.locator('details[open]').count(),0);
 assert.deepEqual(await independentEvidence('u1'),assisted);
 await page.locator('.learn-evidence textarea').first().fill('看过定位提示后修订的实现');
 await page.getByRole('button',{name:'提交本阶段证据',exact:true}).click();
 assert.ok((await independentEvidence('u1')).helpSources.includes('direct'));
 await page.locator('#learning-search').pressSequentially('相机');assert.equal(await page.locator('#learning-search').inputValue(),'相机');assert.equal(await page.locator('#learning-search').evaluate(node=>node===document.activeElement),true);assert.ok(await page.locator('.course-item').count()>=1);await page.locator('#learning-search').fill('');
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
 await page.locator('nav button[data-page="code"]').click();
 const picker=page.getByLabel('选择评测题',{exact:true});
 await picker.waitFor();
 assert.equal(await picker.locator('option').count(),100);
 await page.getByLabel('评测语言').selectOption('ROS 2 Python');
 assert.equal(await picker.locator('option').count(),4);
 await picker.selectOption('ros_tf');
 assert.equal(await page.locator('#code-language').inputValue(),'ros2_python');
 assert.ok(await page.getByRole('button',{name:'运行公开样例',exact:true}).isDisabled());
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
 for(const route of ['research','papers','weeks','mentors','account','dashboard'])await page.locator('nav button[data-page="'+route+'"]').click();
 assert.deepEqual(errors,[]);
 const release=await page.evaluate(()=>fetch('/release.json',{cache:'no-store'}).then(r=>r.json()));
 if(process.env.EXPECTED_SHA)assert.equal(release.commitSha,process.env.EXPECTED_SHA);
 assert.deepEqual(cspViolations,[]);
 console.log(JSON.stringify({base,commit:release.commitSha,version:release.version,coursePages:96,stagesPerCourse:5,renderedMath,positionedMath,mathErrors,cspViolations,autoTasks:100,rosTasks:4,wrongThenCorrectCheck:true,hintPersistence:true,guidedIndependentTransferEvidence:true,evidencePersistence:true,searchFocus:true,mobileWidth:390,browserErrors:errors,realAccountCreated:false,productionDatabaseWritten:false}));
}finally{await browser.close();}
