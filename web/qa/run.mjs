import {spawn,spawnSync} from 'node:child_process';
import {createInterface} from 'node:readline';

const server=spawn(process.execPath,['preview.mjs'],{env:{...process.env,PORT:'0'},stdio:['ignore','pipe','inherit']});
try {
  const lines=createInterface({input:server.stdout});
  let base;
  for await (const line of lines) {
    base=line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if(base) break;
  }
  if(!base) throw Error('访客预览未能启动，请先 npm run build');
  const checks=[
    ['project-learning.mjs'],['project-transfer.mjs'],['weekly-review.mjs'],
    ['accessibility.mjs',{RL_ACCESSIBILITY_WIDTH:'390'}],
    ['accessibility.mjs',{RL_ACCESSIBILITY_WIDTH:'320'}],
    ['mixed-exam.mjs'],['grader-submission.mjs'],['workspace-recovery.mjs'],
    ['lazy-loading.mjs'],['assessment-bank-100.mjs'],['staged-browser.mjs']
  ];
  for (const [script,settings] of checks) {
    const run=spawnSync(process.execPath,['qa/'+script],{stdio:'inherit',env:{...process.env,...settings,BASE_URL:base}});
    if(run.error||run.status!==0) throw run.error||new Error(script+' 未通过');
  }
} finally {server.kill();}
