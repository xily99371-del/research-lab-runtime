import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstat,mkdir,mkdtemp,readFile,readdir,rename,rm,rmdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const {positionals,values}=parseArgs({
  allowPositionals:true,
  options:{'native-tools':{type:'string'},'install-browser':{type:'boolean'}}
});
const [ref,directory]=positionals;
if (positionals.length!==2 || !ref || !directory) {
  throw Error('Usage: node scripts/verify-release.mjs GIT_REF NEW_DIRECTORY [--native-tools TOOL_DIRECTORY] [--install-browser]');
}
assert.equal(process.versions.node.split('.')[0],'22','Release verification requires Node.js 22.');
const repo=fileURLToPath(new URL('../',import.meta.url));
const destination=resolve(directory);
const nativeTools=values['native-tools'] ? resolve(values['native-tools']) : null;
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>
  !/^(?:VERCEL_|SUPABASE_|RL_TEST_|GRADER_SIGNING_KEY$|SANDBOX_SNAPSHOT_ID$|EXPECTED_SHA$|BASE_URL$|GIT_(?:DIR|COMMON_DIR|WORK_TREE|INDEX_FILE)$)/.test(key)));
const gitText=(cwd,args)=>execFileSync('git',args,{cwd,env,encoding:'utf8'}).trim();
const sha256=async path=>createHash('sha256').update(await readFile(path)).digest('hex');

try {
  await lstat(destination);
  throw Error('Verification destination already exists: '+destination);
} catch (error) {
  if (error.code!=='ENOENT') throw error;
}
const commitSha=gitText(repo,['rev-parse','--verify','--end-of-options',ref+'^{commit}']);
const checks=[];
const start=performance.now();
let child,stopSignal,forceStop;
const abort=()=>{if (stopSignal) throw Error('Verification interrupted by '+stopSignal);};

function killStep(signal) {
  if (!child?.pid) return;
  try {
    if (process.platform==='win32') child.kill(signal);
    else process.kill(-child.pid,signal);
  } catch (error) {
    if (error.code!=='ESRCH') throw error;
  }
}

function interrupt(signal) {
  if (stopSignal) return;
  stopSignal=signal;
  killStep(signal);
  forceStop=setTimeout(()=>killStep('SIGKILL'),10000);
  forceStop.unref();
}

async function check(name,command,args,cwd,options={}) {
  abort();
  console.log('\n'+name);
  const started=performance.now();
  try {
    await new Promise((done,reject)=>{
      child=spawn(command,args,{cwd,env:{...env,...options},stdio:'inherit',detached:process.platform!=='win32'});
      child.once('error',reject);
      child.once('close',(code,signal)=>code===0 ? done() : reject(Error(name+' ended with '+(signal || code))));
    });
  } finally {
    // An interrupted command can exit while a descendant still ignores the signal.
    if (stopSignal && process.platform!=='win32') killStep('SIGKILL');
    child=null;
  }
  abort();
  checks.push({name,status:'passed',elapsedMs:Math.round(performance.now()-started)});
}

const staging=await mkdtemp(join(dirname(destination),'.research-lab-verification-'));
let scratch;
process.on('SIGINT',interrupt);
process.on('SIGTERM',interrupt);
try {
  scratch=await mkdtemp(join(tmpdir(),'research-lab-verification-'));
  const checkout=join(scratch,'source');
  const web=join(checkout,'web');
  const guest=join(staging,'guest');
  const node=process.execPath;
  await check('Clone committed source','git',['clone','--no-hardlinks','--no-checkout','--quiet','--',repo,checkout],repo);
  await check('Check out requested commit','git',['-c','core.hooksPath='+join(scratch,'no-hooks'),'checkout','--quiet','--detach',commitSha],checkout);
  assert.equal(gitText(checkout,['rev-parse','HEAD']),commitSha);
  assert.equal(gitText(checkout,['status','--porcelain']),'');
  await check('Install web lockfile','npm',['ci','--include=dev','--no-audit','--no-fund'],web);
  await check('Audit web dependencies','npm',['audit','--audit-level=high'],web);
  await check('Install database test lockfile','npm',['ci','--prefix','supabase/tests','--include=dev','--no-audit','--no-fund'],checkout);
  await check('Audit database test dependencies','npm',['audit','--prefix','supabase/tests','--audit-level=high'],checkout);
  await check('Build application and run unit tests','npm',['run','build'],web);
  const release=JSON.parse(await readFile(join(web,'public','release.json'),'utf8'));
  assert.equal(release.commitSha,commitSha,'Release manifest must match the checked-out commit.');
  await check('Compile and execute learning downloads',node,
    ['--test','qa/project-downloads.test.mjs','qa/mock-downloads.test.mjs'],web);
  await check('Verify migrations and grading contracts','npm',['test','--prefix','supabase/tests'],checkout);
  if (values['install-browser']) {
    const install=process.platform==='linux' ? ['install','--with-deps','chromium'] : ['install','chromium'];
    await check('Install Playwright Chromium',node,['node_modules/playwright/cli.js',...install],web);
  }
  await check('Open and exercise learning flows in a browser','npm',['run','qa'],web,{EXPECTED_SHA:commitSha});
  await check('Compare archived grader results',node,
    ['scripts/runner-regression.mjs','compare','runner/evidence/old.json','runner/evidence/rebuilt.json'],checkout);
  await check('Check Railway Python service syntax','python3',['-m','compileall','-q','app'],checkout);
  if (nativeTools) {
    await check('Verify disposable PostgreSQL, Auth and browser flows',node,
      ['supabase/tests/verify-local-flows.mjs',nativeTools],checkout);
  } else checks.push({name:'Verify disposable PostgreSQL, Auth and browser flows',status:'not-configured'});
  await check('Build guest package from the same commit',node,['scripts/pack-guest-preview.mjs',commitSha,guest],checkout);
  await check('Verify the guest package in a browser',node,['scripts/verify-guest-preview.mjs',guest],checkout);
  const packaged=JSON.parse(await readFile(join(guest,'.vercel','output','static','release.json'),'utf8'));
  assert.equal(packaged.commitSha,commitSha);
  assert.equal(packaged.version,release.version);
  assert.equal(gitText(checkout,['status','--porcelain']),'','Verification changed the checked-out sources.');

  const migrations='supabase/migrations';
  const files=['web/package-lock.json','supabase/tests/package-lock.json',
    ...(await readdir(join(checkout,migrations))).filter(file=>file.endsWith('.sql')).sort().map(file=>migrations+'/'+file)];
  const hashes=Object.fromEntries(await Promise.all(files.map(async file=>[file,await sha256(join(checkout,file))])));
  const report={format:1,scope:'isolated-local',commitSha,version:release.version,checkedAt:new Date().toISOString(),
    elapsedMs:Math.round(performance.now()-start),inputsSha256:hashes,checks,guestPackage:'guest/.vercel/output'};
  await writeFile(join(staging,'release-check.json'),JSON.stringify(report,null,2)+'\n');
  abort();
  await mkdir(destination);
  try {
    await rename(guest,join(destination,'guest'));
    abort();
    await rename(join(staging,'release-check.json'),join(destination,'release-check.json'));
  } catch (error) {
    // Only the two paths produced by this run may be cleaned up here.
    await rename(join(destination,'guest'),guest).catch(()=>{});
    await rmdir(destination).catch(()=>{});
    throw error;
  }
  console.log('\nVerified '+commitSha+' → '+join(destination,'release-check.json'));
} catch (error) {
  console.error(error.message);
  process.exitCode=stopSignal==='SIGINT' ? 130 : stopSignal ? 143 : 1;
} finally {
  clearTimeout(forceStop);
  if(scratch) await rm(scratch,{recursive:true,force:true});
  await rm(staging,{recursive:true,force:true});
  process.off('SIGINT',interrupt);
  process.off('SIGTERM',interrupt);
}
