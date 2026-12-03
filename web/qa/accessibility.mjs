import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {chromium} from 'playwright';

const require = createRequire(import.meta.url);
const browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL});
try {
  const width=Number(process.env.RL_ACCESSIBILITY_WIDTH || 390);
  const page = await browser.newPage({viewport:{width,height:844}});
  const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:4173').origin;
  // The email dialog is available on a configured site. This fixture never signs in.
  await page.route(base+'/api/config',route=>route.fulfill({json:{supabaseUrl:base,supabaseKey:'local-only',runnerConfigured:true}}));
  await page.goto(base);
  await page.getByRole('button',{name:'开始起点诊断'}).waitFor();
  const axeUrl=new URL('/__qa/axe.min.js',page.url()).href;
  await page.route(axeUrl,route=>route.fulfill({path:require.resolve('axe-core/axe.min.js'),contentType:'text/javascript'}));
  await page.addScriptTag({url:axeUrl});
  const failures = [];
  let screens = 0;
  async function check(screen) {
    const actualWidth=await page.evaluate(()=>document.documentElement.scrollWidth);
    assert.equal(actualWidth,width,`Unexpected horizontal overflow at ${width}px on ${screen}`);
    const violations = await page.evaluate(async()=>{
      const results = await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}});
      return results.violations.map(({id,nodes})=>({id,elements:nodes.map(n=>n.target.join(' '))}));
    });
    failures.push(...violations.map(issue=>({screen,...issue})));
    screens++;
  }
  const nav = page.getByRole('navigation',{name:'主导航'});
  for (const item of await nav.getByRole('button').all()) {
    const name = await item.innerText();
    await item.click();
    await nav.locator('button.active').filter({hasText:name}).waitFor();
    await page.locator('#page h2').first().waitFor();
    await check(name);
  }
  await nav.getByRole('button',{name:'任务中心 / 在线评测'}).click();
  await page.getByRole('button',{name:'运行公开样例'}).click();
  await page.getByRole('dialog',{name:'邮箱账户'}).waitFor();
  await check('邮箱登录');
  await page.getByRole('button',{name:'关闭邮箱账户'}).click();
  await nav.getByRole('button',{name:'学习驾驶舱'}).click();
  await page.getByRole('button',{name:'开始起点诊断'}).click();
  await page.getByRole('heading',{name:'起点诊断'}).waitFor();
  await check('项目诊断');
  await page.getByRole('button',{name:'← 学习驾驶舱'}).click();
  await page.getByRole('button',{name:'进入限时模拟'}).click();
  await page.getByRole('button',{name:'开始计时作答'}).click();
  await page.getByLabel('写下实现').waitFor();
  await check('限时作答');
  assert.equal(screens,11);
  assert.deepEqual(failures,[],JSON.stringify(failures));
  console.log(screens+' 个 '+width+'px 页面状态通过自动可访问性及宽度检查。');
} finally {
  await browser.close();
}
