// Usage: node qa/cold-dashboard.mjs /absolute/path/to/built/public
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readdir,readFile} from 'node:fs/promises';
import {extname,join,resolve} from 'node:path';
import {brotliCompressSync,constants} from 'node:zlib';
import {chromium} from 'playwright';
import deployment from '../vercel.json' with {type:'json'};

const root=resolve(process.argv[2]||'public'),samples=7;
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2'};
const assets=new Map();
function asset(path,raw,type,compress=true){
 const body=compress?brotliCompressSync(raw,{params:{[constants.BROTLI_PARAM_QUALITY]:5}}):raw;
 assets.set(path,{body,type,compress});
}
for(const entry of await readdir(root,{recursive:true})){
 const type=mime[extname(entry)];
 if(type)asset('/'+entry,await readFile(join(root,entry)),type,!entry.endsWith('.woff2'));
}
assert.ok(assets.has('/index.html'),'先构建 web/public');
const headers=Object.fromEntries(deployment.headers.find(rule=>rule.source==='/(.*)').headers.map(({key,value})=>[key,value]));
const server=createServer((req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 const file=assets.get(path==='/'?'/index.html':path);
 if(!file){res.writeHead(404);res.end();return;}
 res.writeHead(200,{...headers,'Content-Type':file.type,'Content-Length':file.body.length,'Cache-Control':'no-store',...(file.compress?{'Content-Encoding':'br'}:{})});
 res.end(file.body);
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+server.address().port;
// Exercise the normal signed-out branch using a local, configured Auth endpoint.
asset('/api/config',Buffer.from(JSON.stringify({supabaseUrl:origin,supabaseKey:'local-test-only',runnerConfigured:true})),'application/json');
const records=[];
try{
 for(let i=0;i<samples;i++){
  const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome'});
  try{
   const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
   const page=await context.newPage(),cdp=await context.newCDPSession(page);
   await cdp.send('Network.enable');
   await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
   await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:100,downloadThroughput:200000,uploadThroughput:93750});
   await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
   await page.addInitScript(()=>{
    document.addEventListener('click',event=>{
     if(!event.isTrusted||!event.target.closest('#retrieval-start'))return;
     const now=performance.now();
     const resources=[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')]
      .filter(entry=>entry.responseEnd>0&&entry.responseEnd<=now&&!entry.name.endsWith('/favicon.ico'))
      .map(entry=>({path:new URL(entry.name).pathname,compressed:entry.encodedBodySize,decoded:entry.decodedBodySize}));
     window.dashboardClick={ms:Math.round(now),resources};
    },{capture:true});
    new MutationObserver(()=>{
     if(!window.diagnosticMs&&document.querySelector('[data-retrieval-stage="diagnostic"]'))window.diagnosticMs=Math.round(performance.now());
    }).observe(document,{childList:true,subtree:true});
   });
   await page.goto(origin,{waitUntil:'commit'});
   await page.getByRole('button',{name:'开始起点诊断',exact:true}).click();
   await page.waitForFunction(()=>!!window.diagnosticMs);
   const row=await page.evaluate(()=>({...window.dashboardClick,diagnosticMs:window.diagnosticMs}));
   assert.ok(row.resources.find(item=>item.path==='/app.js'&&item.compressed<item.decoded));
   const bytes=row.resources.reduce((sum,item)=>sum+item.compressed,0);
   records.push({clickMs:row.ms,diagnosticMs:row.diagnosticMs,bodyBytes:bytes});
   if(i===0)console.log(JSON.stringify({chrome:browser.version(),viewport:'390x844',rttMs:100,downBytesPerSec:200000,upBytesPerSec:93750,cpuSlowdown:4,brotliQuality:5,resources:row.resources}));
   console.log(JSON.stringify(records.at(-1)));
  }finally{await browser.close();}
 }
 const median=key=>records.map(row=>row[key]).sort((a,b)=>a-b)[Math.floor(records.length/2)];
 console.log(JSON.stringify({samples,medianClickMs:median('clickMs'),medianDiagnosticMs:median('diagnosticMs'),medianBodyBytes:median('bodyBytes')}));
}finally{await new Promise(ok=>server.close(ok));}
