// node scripts/verify-guest-preview.mjs /path/to/standalone-guest-project
// This loopback server models the small routing subset emitted by the guest packer.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {lstat,readFile,readdir,realpath} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {extname,join} from 'node:path';
import {ALGORITHMS,ROS,publicSuite} from '../web/lib/tasks.js';

const project=process.argv[2];
assert.ok(project && process.argv.length===3,'Usage: node scripts/verify-guest-preview.mjs GUEST_PROJECT');
const root=await realpath(project);
const output=join(root,'.vercel','output');
for (const dir of [join(root,'.vercel'),output,join(output,'static')]) {
  assert.ok((await lstat(dir)).isDirectory(),'Expected a real directory: '+dir);
}
assert.deepEqual((await readdir(output)).sort(),['config.json','static'],'Only static Build Output v3 artifacts may be shipped');

const blockedName=/^(?:\.env(?:\..*)?|\.npmrc|credentials(?:\..*)?|auth\.json|id_(?:rsa|ed25519)|.*\.(?:pem|key|p12|pfx))$/i;
const secretPatterns=[
  /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/,
  /\bsb_secret_[A-Za-z0-9_-]{20,}/,
  /\b(?:github_pat_|gh[pousr]_|vcp_)[A-Za-z0-9_]{30,}/,
  /\bpostgres(?:ql)?:\/\/[^\s/:]+:[^\s/@]+@/i
];
for (const dir of [root,join(root,'.vercel')]) {
  assert.ok(!(await readdir(dir)).some(name=>blockedName.test(name)),'Credential file in guest project metadata');
}
const files=new Map();
async function collect(directory,prefix='') {
  for (const entry of await readdir(directory,{withFileTypes:true})) {
    const name=prefix+'/'+entry.name;
    assert.ok(!entry.name.startsWith('.') && !blockedName.test(entry.name),'Unexpected private file: '+name);
    const path=join(directory,entry.name);
    if (entry.isDirectory()) await collect(path,name);
    else {
      assert.ok(entry.isFile(),'Expected a regular static file: '+name);
      const body=await readFile(path);
      assert.ok(!secretPatterns.some(pattern=>pattern.test(body.toString('latin1'))),'Credential marker in static asset: '+name);
      files.set(name,body);
    }
  }
}
await collect(join(output,'static'));
const configPath=join(output,'config.json');
assert.ok((await lstat(configPath)).isFile(),'Expected a regular config.json');
const configText=await readFile(configPath,'utf8');
assert.ok(!secretPatterns.some(pattern=>pattern.test(configText)),'Credential marker in guest routing manifest');
const config=JSON.parse(configText);
assert.equal(config.version,3);
assert.deepEqual(Object.keys(config).sort(),['routes','version'],'Unsupported deployment configuration');
const routeKeys=new Set(['src','methods','has','headers','continue','dest','status']);
const routes=config.routes.map(route=>{
  if ('handle' in route) {
    assert.deepEqual(route,{handle:'filesystem'});
    return route;
  }
  assert.ok(typeof route.src==='string' && Object.keys(route).every(key=>routeKeys.has(key)),'Unsupported guest routing rule');
  if (route.dest) {
    assert.match(route.dest,/^\/(?!\/)/,'Guest destinations must be local static files');
    assert.ok(files.has(route.dest),'Missing static destination: '+route.dest);
  }
  const has=(route.has || []).map(condition=>{
    assert.equal(condition.type,'query');
    assert.equal(condition.key,'task_id');
    return new RegExp(condition.value);
  });
  return {...route,match:new RegExp('^(?:'+route.src+')$'),queryValues:has};
});
const mime={'.js':'text/javascript','.css':'text/css','.json':'application/json','.html':'text/html','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.txt':'text/plain','.md':'text/plain','.py':'text/plain'};
function returnFile(req,res,asset,status) {
  if (asset && !res.hasHeader('content-type')) res.setHeader('content-type',mime[extname(asset)] || 'application/octet-stream');
  res.statusCode=status;
  res.end(req.method==='HEAD'?undefined:files.get(asset));
}
function servePlainFiles(req,res) {
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  const asset=pathname==='/'?'/index.html':pathname;
  returnFile(req,res,asset,files.has(asset)?200:404);
}
function serve(req,res) {
  const url=new URL(req.url,'http://127.0.0.1');
  const pathname=url.pathname;
  let status=200, asset;
  for (const rule of routes) {
    if (rule.handle==='filesystem') {
      if (files.has(pathname)) {asset=pathname;break;}
      continue;
    }
    if (!rule.match.test(pathname) || (rule.methods && !rule.methods.includes(req.method))) continue;
    if (rule.queryValues.some(re=>!url.searchParams.has('task_id') || !re.test(url.searchParams.get('task_id')))) continue;
    for (const [key,value] of Object.entries(rule.headers || {})) res.setHeader(key,value);
    if (rule.status) status=rule.status;
    if (rule.dest) asset=rule.dest;
    if (!rule.continue) break;
  }
  if (!asset && status===200) status=404;
  returnFile(req,res,asset,status);
}

function checkHeaders(response) {
  const csp=response.headers.get('content-security-policy') || '';
  const directives=csp.split(';').map(part=>part.trim().split(/\s+/));
  assert.deepEqual(directives.filter(parts=>parts[0]==='connect-src'),[['connect-src',"'self'"]]);
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  assert.equal(response.headers.get('x-frame-options'),'DENY');
}
async function checkHttp(base) {
  const get=(path,method='GET')=>fetch(base+path,{method,redirect:'error'});
  const landing=await get('/');
  assert.equal(landing.status,200);checkHeaders(landing);await landing.body.cancel();
  const settings=await get('/api/config');
  assert.equal(settings.status,200);checkHeaders(settings);
  assert.match(settings.headers.get('content-type'),/application\/json/);
  assert.match(settings.headers.get('cache-control') || '',/no-store/i);
  const guest=await settings.json();
  assert.deepEqual(Object.keys(guest).filter(key=>key!=='version').sort(),['runnerConfigured','supabaseKey','supabaseUrl']);
  assert.equal(guest.supabaseUrl,null);assert.equal(guest.supabaseKey,null);assert.equal(guest.runnerConfigured,false);
  const packagedRelease=JSON.parse(files.get('/release.json').toString());
  if ('version' in guest) assert.equal(guest.version,packagedRelease.version);
  let count=0;
  assert.equal(ALGORITHMS.length,96);assert.equal(ROS.length,4);
  for (const task_id of ALGORITHMS) {
    const response=await get('/api/samples?task_id='+encodeURIComponent(task_id));
    assert.equal(response.status,200,task_id);
    assert.match(response.headers.get('content-type'),/application\/json/);
    const samples=publicSuite(task_id).map(({name,input,expected})=>({name,input,expected}));
    assert.ok(samples.length>0,task_id);count+=samples.length;
    assert.deepEqual(await response.json(),JSON.parse(JSON.stringify({task_id,samples})),task_id);
  }
  assert.equal(count,145);
  for (const id of [...ROS,'unknown_task','two_sum_extra','two_sum/other','']) {
    assert.equal((await get('/api/samples?task_id='+encodeURIComponent(id))).status,404,id);
  }
  assert.equal((await get('/api/samples')).status,404);
  for (const api of ['evaluate','runtime-check','base-snapshot']) {
    for (const method of ['GET','POST']) assert.equal((await get('/api/'+api,method)).status,404,api+' '+method);
  }
  for (const api of ['/api/config','/api/samples?task_id=two_sum']) assert.equal((await get(api,'POST')).status,405,api);
  return count;
}

async function checkBrowser(base) {
  const require=createRequire(new URL('../web/package.json',import.meta.url));
  const {chromium}=require('playwright');
  const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL});
  try {
    const context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
    const violations=[], errors=[], seen=new Set();
    await context.route('**/*',route=>{
      const url=new URL(route.request().url());
      seen.add(url.pathname);
      const foreign=url.origin!==base, backend=/^\/(api|auth|rest|storage|realtime)\//.test(url.pathname);
      if (foreign || backend) {
        violations.push(url.origin+url.pathname);return route.abort();
      }
      return route.continue();
    });
    await context.routeWebSocket('**/*',socket=>{violations.push('WebSocket request');socket.close();});
    await context.addInitScript(()=>{
      window.guestConnectViolations=[];
      document.addEventListener('securitypolicyviolation',event=>{
        if (event.effectiveDirective==='connect-src') window.guestConnectViolations.push(event.blockedURI);
      });
    });
    const page=await context.newPage();
    page.setDefaultTimeout(15_000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(base);
    assert.ok(await page.locator('html').evaluate(html=>html.hasAttribute('data-static-guest')),'Missing static guest marker');
    await page.locator('#identity').getByText('访客 · 本机学习',{exact:true}).waitFor();
    await page.locator('#retrieval-start').click();
    const panel=page.locator('.retrieval-session');
    await panel.locator('input[value=ready]').check();
    await panel.getByRole('button',{name:'核对起点',exact:true}).click();
    await panel.getByRole('button',{name:'开始空白手写',exact:true}).click();
    const draft='# 访客试学：先按余弦降序排列候选地点。';
    await panel.locator('textarea').fill(draft);
    assert.deepEqual(await page.evaluate(()=>window.guestConnectViolations),[]);
    await page.reload();
    assert.equal(await panel.locator('textarea').inputValue(),draft);
    await page.locator('nav [data-page=code]').click();
    const picker=page.getByLabel('选择评测题',{exact:true});
    await picker.waitFor();
    const ids=await picker.locator('option').evaluateAll(options=>options.map(option=>option.value));
    assert.deepEqual(ids.sort(),[...ALGORITHMS,...ROS].sort(),'Guest task inventory');
    await picker.selectOption('two_sum');
    const samples=page.locator('details.sample-panel');
    await samples.locator('summary').click();
    await samples.locator('.sample-case').first().waitFor();
    assert.equal(await samples.locator('.sample-case').count(),publicSuite('two_sum').length);
    const editor=page.locator('#code-editor');
    await editor.fill('# 访客代码草稿');
    assert.equal(await editor.inputValue(),'# 访客代码草稿');
    const restriction=/未启用在线运行与正式提交/;
    assert.match(await page.locator('#code-run-hint').innerText(),restriction);
    for (const name of ['运行公开样例','提交完整测试集']) {
      await page.getByRole('button',{name,exact:true}).click();
      assert.match(await page.locator('#toast').innerText(),restriction);
      assert.ok(!await page.locator('#auth-dialog').isVisible(),'Guest action opened an unavailable login dialog');
      assert.ok(!await page.locator('#password').isVisible(),'Guest action opened a password prompt');
      assert.equal(await editor.inputValue(),'# 访客代码草稿');
    }
    for (const id of ROS) {
      await picker.selectOption(id);
      await samples.locator('summary').click();
      assert.match(await samples.innerText(),/ROS 2.*完整评测/);
      assert.equal(await samples.locator('.sample-case').count(),0);
      assert.ok(await page.getByRole('button',{name:'运行公开样例',exact:true}).isDisabled());
    }
    for (const path of ['/guest-data/config.json','/guest-data/two_sum.json','/courses.json']) {
      assert.ok(seen.has(path),'Plain static browser did not request '+path);
    }
    assert.deepEqual(await page.evaluate(()=>window.guestConnectViolations),[]);
    assert.deepEqual(violations,[],'Guest browser attempted to use a remote or account service');
    assert.deepEqual(errors,[]);
    return browser.version();
  } finally {await browser.close();}
}

async function onLoopback(handler,check) {
  const server=createServer(handler);
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  try {return await check('http://127.0.0.1:'+server.address().port);}
  finally {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
}
const samples=await onLoopback(serve,checkHttp);
const chrome=await onLoopback(servePlainFiles,checkBrowser);
console.log('本机访客包验收通过：逐题核对 96 道算法题、'+samples+' 组公开样例及路由。纯文件服务下，Chrome '+chrome+' 保留访客草稿、展示 4 道 ROS 题说明，未请求云服务或 /api。Vercel Edge 未参与。');
