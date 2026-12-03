// node supabase/tests/verify-local-flows.mjs TOOL_DIRECTORY (requires a built web/public).
import {spawn} from 'node:child_process';
import {mkdtemp, readFile, readdir, realpath, rm, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {parseEnv} from 'node:util';

if (process.argv.length!==3) throw Error('Usage: node verify-local-flows.mjs TOOL_DIRECTORY');
const tools=await realpath(process.argv[2]);
const scripts=dirname(fileURLToPath(import.meta.url));
const work=await realpath(await mkdtemp(join(tmpdir(),'research-local-flows-')));
const processes=new Set();
const interrupted=new AbortController();
const environment={TMPDIR:work};
for (const name of ['HOME','PATH','LANG','PLAYWRIGHT_BROWSERS_PATH','PLAYWRIGHT_CHANNEL','DISPLAY','XAUTHORITY','XDG_RUNTIME_DIR']) {
  if (process.env[name]) environment[name]=process.env[name];
}
let stage='准备本机环境';
let signalCode=0;
function interrupt(signal) {
  signalCode=signal==='SIGINT'?130:143;
  process.exitCode=signalCode;
  interrupted.abort();
}
process.on('SIGTERM',interrupt);
process.on('SIGINT',interrupt);

function launch(script,args=[],extra={},onLine) {
  interrupted.signal.throwIfAborted();
  const child=spawn(process.execPath,[join(scripts,script+'.mjs'),...args],{
    cwd:resolve(scripts,'../..'),env:{...environment,...extra},detached:true,
    stdio:['ignore',onLine?'pipe':'ignore','ignore']
  });
  if (onLine) createInterface({input:child.stdout}).on('line',onLine);
  const done=new Promise(resolve=>{
    child.once('error',()=>resolve({code:null}));
    child.once('close',(code,signal)=>resolve({code,signal}));
  });
  const record={child,done};
  processes.add(record);
  return record;
}

async function bounded(promise,ms=240_000) {
  const signal=AbortSignal.any([interrupted.signal,AbortSignal.timeout(ms)]);
  signal.throwIfAborted();
  let reject;
  const halted=new Promise((_,fail)=>{reject=fail;});
  const onAbort=()=>reject(Error(interrupted.signal.aborted?'验收收到中断信号':'验收步骤超时'));
  signal.addEventListener('abort',onAbort,{once:true});
  try {return await Promise.race([promise,halted]);}
  finally {signal.removeEventListener('abort',onAbort);}
}

function groupSignal(pid,signal) {
  if (!pid) return false;
  try {process.kill(-pid,signal);return true;}
  catch(error) {if (error.code==='ESRCH') return false;throw error;}
}

function stop(record) {
  record.stopping ??= stopTree(record);
  return record.stopping;
}

async function stopTree(record) {
  const {child,done}=record;
  // Let the stack's finally blocks close PostgreSQL, Auth, REST and preview in order.
  if (child.pid && child.exitCode===null && !child.signalCode) {
    child.kill('SIGTERM');
    await Promise.race([done,delay(8000,undefined,{ref:false})]);
  }
  // Browser tests also spawn a preview. Reap any remaining process in our dedicated group.
  if (groupSignal(child.pid,'SIGTERM')) {
    for (let i=0;i<40 && groupSignal(child.pid,0);i++) await delay(50);
    if (groupSignal(child.pid,0)) groupSignal(child.pid,'SIGKILL');
  }
  await done;
  processes.delete(record);
}

async function run(script,args,extra) {
  const record=launch(script,args,extra);
  try {
    const result=await bounded(record.done);
    if (result.code!==0) throw Error('子进程未成功完成');
  } finally {await stop(record);}
}

function localOrigin(value) {
  const url=new URL(value);
  if (url.protocol!=='http:' || url.hostname!=='127.0.0.1' || !url.port ||
      url.username || url.password || url.pathname!=='/' || url.search || url.hash) {
    throw Error('配置指向非回环测试服务');
  }
  return url.origin;
}

async function fixtureEnv(dir,name,origin) {
  const path=join(dir,name+'.env');
  if (await realpath(path)!==path || !(await stat(path)).isFile()) throw Error('无效测试配置路径');
  const values=parseEnv(await readFile(path,'utf8'));
  if (localOrigin(values.RL_TEST_SUPABASE_URL)!==origin) throw Error('测试配置与已启动服务不匹配');
  for (const suffix of ['','_B']) {
    if (!/^rl-[a-f0-9]{24}@example\.invalid$/.test(values['RL_TEST_EMAIL'+suffix]) ||
        !/^[a-f0-9]{56}$/.test(values['RL_TEST_PASSWORD'+suffix])) throw Error('测试账号配置无效');
  }
  if (values.RL_TEST_EMAIL===values.RL_TEST_EMAIL_B || !/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(values.RL_TEST_ANON_KEY) ||
      !/^[a-f0-9]{64}$/.test(values.RL_TEST_GRADER_KEY)) throw Error('本机栈配置不完整');
  const result={RL_TEST_SUPABASE_URL:origin,RL_TEST_ANON_KEY:values.RL_TEST_ANON_KEY,
    RL_TEST_EMAIL:values.RL_TEST_EMAIL,RL_TEST_PASSWORD:values.RL_TEST_PASSWORD};
  if (name!=='study') Object.assign(result,{RL_TEST_EMAIL_B:values.RL_TEST_EMAIL_B,RL_TEST_PASSWORD_B:values.RL_TEST_PASSWORD_B});
  if (name==='graded') Object.assign(result,{RL_TEST_GRADER_KEY:values.RL_TEST_GRADER_KEY,RL_TEST_SCOPE:'full',RL_TEST_RUNNER_MODE:'local'});
  if (name==='history') {
    const expected=join(dir,'expected-history.json');
    if (values.RL_TEST_HISTORY_EXPECTED!==expected || await realpath(expected)!==expected ||
        !(await stat(expected)).isFile()) throw Error('预期历史数据不在本次测试目录内');
    result.RL_TEST_HISTORY_EXPECTED=expected;
  }
  return result;
}

async function withStack(args,checks) {
  let reportReady;
  const ready=new Promise(resolve=>{reportReady=resolve;});
  const sources=new Map();
  const record=launch('local-auth-stack',[tools,...args],{},line=>{
    const source=/^Account pair (history|graded|study) ready\. Source (.+)$/.exec(line);
    if (source) sources.set(source[1],source[2]);
    const gateway=/^Local GoTrue and PostgREST gateway ready at (\S+)$/.exec(line);
    if (gateway) reportReady(gateway[1]);
  });
  const stopped=record.done.then(()=>{throw Error('本机测试栈提前退出');});
  try {
    const origin=localOrigin(await bounded(Promise.race([ready,stopped]),120_000));
    for (const [name,script] of checks) {
      stage=script;
      const path=sources.get(name);
      if (!path) throw Error('本机栈没有生成所需的测试账号');
      const dir=dirname(path);
      if (dirname(dir)!==work || !/^research-auth-qa-[A-Za-z0-9]+$/.test(basename(dir)) ||
          basename(path)!==name+'.env' || await realpath(dir)!==dir) throw Error('测试账号目录不属于本轮');
      const values=await fixtureEnv(dir,name,origin);
      console.log('运行 '+stage);
      await Promise.race([run(script,[],values),stopped]);
      console.log('通过 '+stage);
    }
  } finally {await stop(record);}
}

try {
  for (const mode of ['--upgrade-check','--mail-check']) {
    stage=mode;
    console.log('运行 '+stage);
    await run('local-auth-stack',[tools,mode]);
    console.log('通过 '+stage);
  }
  stage='历史测试环境';
  await withStack(['--history'],[['history','browser-grade-history']]);
  stage='评测与续学测试环境';
  await withStack(['graded','study'],[['graded','browser-graded-flow'],['study','browser-study-resume']]);
  interrupted.signal.throwIfAborted();
  if ((await readdir(work)).some(name=>name.startsWith('research-auth-qa-'))) throw Error('本机测试栈未清理数据目录');
  console.log('五项本机服务流程验收通过。正式评测使用本地固定作答适配器。');
} catch {
  console.error('本机验收失败或中断，步骤为 '+stage+'。');
  process.exitCode=signalCode || 1;
} finally {
  for (const record of [...processes].reverse()) await stop(record);
  await rm(work,{recursive:true,force:true});
  process.off('SIGTERM',interrupt);
  process.off('SIGINT',interrupt);
}
