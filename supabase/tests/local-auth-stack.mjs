// Node 22. Start a disposable, loopback-only native Supabase test stack:
// node supabase/tests/local-auth-stack.mjs /path/to/test-tools graded study
// The tool directory contains auth + its bundled migrations/, postgrest, and
// node_modules installed with pg@8.23.1 and @embedded-postgres/<platform>-<arch>@17.12.0-beta.19.
// Read a printed .env file with "source" before running the respective browser test.
// Pass --upgrade-check instead of account-pair names to verify an in-place 3→6 migration and exit.
// Pass --history for two synthetic accounts with 87/4 jobs and a private expected JSON fixture.
// Pass --mail-check for Chrome signup and recovery with an in-memory loopback SMTP inbox.
// Install smtp-server@3.21.9 and mailparser@3.15.2 in TOOL_DIRECTORY for this optional check.
// Ctrl-C stops children and removes this invocation's temporary database and accounts.
import {spawn, spawnSync} from 'node:child_process';
import {createHmac, randomBytes} from 'node:crypto';
import {closeSync, openSync} from 'node:fs';
import {mkdtemp, readFile, readdir, rm, symlink, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const [toolPath, ...options] = process.argv.slice(2);
const upgradeCheck = options.length===1 && options[0]==='--upgrade-check';
const historyFixture = options.length===1 && options[0]==='--history';
const mailCheck = options.length===1 && options[0]==='--mail-check';
const requestedGroups = mailCheck ? [] : historyFixture ? ['history'] : upgradeCheck ? [] : options;
if (!toolPath || requestedGroups.some(name => !/^[a-z][a-z0-9-]{0,30}$/.test(name)) ||
    new Set(requestedGroups).size !== requestedGroups.length) {
  throw new Error('Usage: node local-auth-stack.mjs TOOL_DIRECTORY [account-pair-name ... | --history | --upgrade-check | --mail-check]');
}
const tools = resolve(toolPath);
const {Client} = createRequire(join(tools, 'package.json'))('pg');
const native = join(tools, 'node_modules', '@embedded-postgres', process.platform+'-'+process.arch, 'native');
const auth = join(tools, 'auth'), postgrest = join(tools, 'postgrest');
const migrations = fileURLToPath(new URL('../migrations/', import.meta.url));
const host = '127.0.0.1';
process.umask(0o077);
const work = await mkdtemp(join(tmpdir(), 'research-auth-qa-'));
const database = join(work, 'pgdata');
const inherited = {HOME: work, PATH: process.env.PATH, LANG:'C', TMPDIR:work};
const log = openSync(join(work, 'services.log'), 'a', 0o600);
const dbPass = randomBytes(24).toString('hex'), jwtSecret = randomBytes(32).toString('hex');
const children = [];
let gateway, inboxServer, closing = false;
let finish;
const ended = new Promise(done => { finish = done; });
function end(signal) { finish(signal); }
process.on('SIGINT',end);
process.on('SIGTERM',end);

function run(command,args,env=inherited,cwd=work) {
  const result = spawnSync(command,args,{env,cwd,stdio:['ignore',log,log],timeout:60_000});
  if (result.error || result.status !== 0) throw Error('Fixture command failed: '+command.split('/').pop());
}
function start(command,args,env,cwd=work) {
  const child = spawn(command,args,{env,cwd,stdio:['ignore',log,log]});
  children.push(child);
  child.once('error',() => end('child failed'));
  child.once('exit',() => {if (!closing) end('child exited');});
  return child;
}
async function listen(server,port=0) {
  await new Promise((done,fail) => server.once('error',fail).listen(port,host,done));
  return server.address().port;
}
async function unusedPort() {
  const probe = createServer();
  const port = await listen(probe);
  await new Promise(resolve => probe.close(resolve));
  return port;
}
function signedAnonKey() {
  const part = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const data = part({alg:'HS256',typ:'JWT'})+'.'+part({role:'anon',exp:Math.floor(Date.now()/1000)+24*3600});
  return data+'.'+createHmac('sha256',jwtSecret).update(data).digest('base64url');
}
async function ready(url,process) {
  for (let i=0;i<80;i++) {
    if (process.exitCode !== null || process.signalCode) break;
    try { if ((await fetch(url,{signal:AbortSignal.timeout(1000)})).ok) return; } catch {}
    await delay(125);
  }
  throw Error('Service failed its readiness check at '+url);
}
async function signup(url) {
  const email = 'rl-'+randomBytes(12).toString('hex')+'@example.invalid';
  const password = randomBytes(28).toString('hex');
  const response = await fetch(url+'/signup',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({email,password}),redirect:'error'});
  if (!response.ok || (await response.json()).user?.email!==email) throw Error('Local synthetic signup failed');
  return {email,password};
}
async function runFixture() {
  const pgPort = await unusedPort(), authPort = await unusedPort(), restPort = await unusedPort();
  const authBase = 'http://'+host+':'+authPort, restBase = 'http://'+host+':'+restPort;
  let mail;
  if (mailCheck) {
    const sitePort = await unusedPort(), previewPort = await unusedPort();
    const site = 'http://'+host+':'+sitePort, preview = 'http://'+host+':'+previewPort;
    const toolRequire = createRequire(join(tools,'package.json'));
    const {SMTPServer} = toolRequire('smtp-server');
    const {simpleParser} = toolRequire('mailparser');
    const inbox = [];
    inboxServer = new SMTPServer({
      disabledCommands:['STARTTLS','AUTH'],authOptional:true,logger:false,reverseLookup:false,
      onRcptTo(address,session,done) {
        done(/^mail-[0-9a-f]+@example\.invalid$/.test(address.address) ? null : Error('Only local fixture recipients are accepted'));
      },
      onData(stream,session,done) {
        simpleParser(stream,{skipImageLinks:true}).then(message=>{
          inbox.push({to:session.envelope.rcptTo.map(item=>item.address),html:message.html});
          done();
        },done);
      }
    });
    await new Promise((resolve,reject)=>inboxServer.once('error',reject).listen(0,host,resolve));
    const smtpPort=inboxServer.server.address().port;
    const previewProcess=start(process.execPath,[fileURLToPath(new URL('../../web/preview.mjs',import.meta.url))],
      {...inherited,PORT:String(previewPort)});
    await ready(preview+'/',previewProcess);
    mail={smtpPort,inbox,site,sitePort,preview};
  }
  const dsn = role => 'postgresql://'+role+':'+dbPass+'@'+host+':'+pgPort+'/postgres?sslmode=disable';
  await writeFile(join(work,'init.pw'),dbPass+'\n',{mode:0o600});
  run(join(native,'bin','initdb'),['-D',database,'-U','postgres','-A','scram-sha-256',
    '--pwfile',join(work,'init.pw'),'--encoding=UTF8','--locale=C']);
  const dbProcess = start(join(native,'bin','postgres'),['-D',database,'-h',host,'-p',String(pgPort),'-k',''],inherited);
  let db;
  for (let i=0;i<80;i++) {
    db = new Client({connectionString:dsn('postgres'),connectionTimeoutMillis:1000});
    try { await db.connect(); break; } catch { await db.end(); db = null; }
    if(dbProcess.exitCode!==null) break;
    await delay(125);
  }
  if (!db) throw Error('PostgreSQL did not start');
  const files=(await readdir(migrations)).filter(name=>name.endsWith('.sql')).sort();
  const firstNewFile = '20261202114818_expand_grader_task_registry.sql';
  if(upgradeCheck && files.indexOf(firstNewFile)!==3) throw Error('Review the pre-upgrade migration boundary');
  const initialFiles = upgradeCheck ? files.slice(0,3) : files;
  let graderKey;
  try {
    // dbPass is generated in this invocation and contains only lowercase hexadecimal.
    await db.query(`create role anon nologin; create role authenticated nologin;
      create role supabase_auth_admin login password '${dbPass}'; create role authenticator noinherit login password '${dbPass}';
      grant anon, authenticated to authenticator;
      create schema auth authorization supabase_auth_admin; create schema extensions;
      create extension pgcrypto with schema extensions;
      alter role supabase_auth_admin set search_path=auth,public,extensions`);
    const authEnv = {...inherited,API_EXTERNAL_URL:authBase,GOTRUE_SITE_URL:authBase,
      DATABASE_URL:dsn('supabase_auth_admin'),GOTRUE_DB_DATABASE_URL:dsn('supabase_auth_admin'),
      DB_NAMESPACE:'auth',GOTRUE_DB_DRIVER:'postgres',GOTRUE_API_HOST:host,
      PORT:String(authPort),GOTRUE_API_PORT:String(authPort),GOTRUE_JWT_AUD:'authenticated',
      GOTRUE_JWT_DEFAULT_GROUP_NAME:'authenticated',GOTRUE_JWT_SECRET:jwtSecret,
      GOTRUE_MAILER_AUTOCONFIRM:'true',GOTRUE_EXTERNAL_EMAIL_ENABLED:'true',
      GOTRUE_SMTP_HOST:host,GOTRUE_SMTP_PORT:'1',GOTRUE_SMTP_ADMIN_EMAIL:'qa@example.invalid'};
    if (mail) Object.assign(authEnv,{
      API_EXTERNAL_URL:mail.site, GOTRUE_SITE_URL:authBase, GOTRUE_URI_ALLOW_LIST:mail.site,
      GOTRUE_MAILER_AUTOCONFIRM:'false', GOTRUE_SMTP_PORT:String(mail.smtpPort), GOTRUE_SMTP_MAX_FREQUENCY:'1s',
      GOTRUE_MAILER_URLPATHS_CONFIRMATION:'/auth/v1/verify', GOTRUE_MAILER_URLPATHS_RECOVERY:'/auth/v1/verify'
    });
    await symlink(join(tools,'migrations'),join(work,'migrations'),'dir');
    run(auth,['migrate'],authEnv);
    const authProcess = start(auth,['serve'],authEnv);
    await ready(authBase+'/health',authProcess);
    await db.query('grant usage on schema auth to anon,authenticated');
    for (const file of initialFiles) await db.query(await readFile(join(migrations,file),'utf8'));
    ({signing_key:graderKey}=(await db.query('select signing_key from rl_private.runtime_settings where id=1')).rows[0]);
    console.log('Fresh PostgreSQL with pgcrypto, GoTrue migrations and '+initialFiles.length+' application migrations');
  } finally { await db.end(); }
  const restProcess = start(postgrest,[],{...inherited,DYLD_LIBRARY_PATH:join(native,'lib'),
    PGRST_DB_URI:dsn('authenticator'),PGRST_DB_SCHEMAS:'public',PGRST_DB_ANON_ROLE:'anon',
    PGRST_SERVER_HOST:host,PGRST_SERVER_PORT:String(restPort),PGRST_JWT_SECRET:jwtSecret});
  await ready(restBase+'/',restProcess);
  gateway = createServer(async(req,res)=>{
    try {
      const target = req.url.startsWith('/auth/v1/')?authBase:req.url.startsWith('/rest/v1/')?restBase:null;
      if (!target && mail && (req.method==='GET'||req.method==='HEAD')) {
        if (req.url==='/api/config') {
          res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
          return res.end(JSON.stringify({supabaseUrl:mail.site,supabaseKey:anonKey,runnerConfigured:false}));
        }
        const view=await fetch(mail.preview+req.url,{method:req.method,redirect:'error'});
        res.writeHead(view.status,Object.fromEntries([...view.headers].filter(([key])=>!['connection','transfer-encoding','content-encoding','content-length'].includes(key))));
        return res.end(Buffer.from(await view.arrayBuffer()));
      }
      if (!target) {res.writeHead(404).end();return;}
      const headers={};
      for (const key of ['authorization','content-type','accept','prefer','range','accept-profile','content-profile','x-supabase-api-version']) {
        if (req.headers[key]) headers[key]=req.headers[key];
      }
      const body=[]; let bytes=0;
      for await(const chunk of req) {
        if((bytes+=chunk.length)>2_100_000){res.writeHead(413).end();return;}
        body.push(chunk);
      }
      const service=await fetch(target+req.url.slice('/auth/v1'.length),{method:req.method,headers,
        body:bytes?Buffer.concat(body):undefined,redirect:'manual',signal:AbortSignal.timeout(12_000)});
      res.statusCode=service.status;
      for(const key of ['content-type','content-range','location']) if(service.headers.has(key)) res.setHeader(key,service.headers.get(key));
      res.end(Buffer.from(await service.arrayBuffer()));
    } catch { res.writeHead(502).end(); }
  });
  const anonKey=signedAnonKey();
  const url='http://'+host+':'+await listen(gateway, mail?.sitePort);
  if (mail) {
    const {checkMailLinks} = await import('./browser-mail-links.mjs');
    await checkMailLinks(mail);
    return;
  }
  if (upgradeCheck) {
    const {checkUpgrade} = await import('./local-upgrade-check.mjs');
    await checkUpgrade({url,account:await signup(authBase),graderKey,upgrade:async () => {
      const admin = new Client({connectionString:dsn('postgres')});
      await admin.connect();
      try {
        for(const file of files.slice(3)) await admin.query(await readFile(join(migrations,file),'utf8'));
        await admin.query("notify pgrst, 'reload schema'");
      } finally { await admin.end(); }
    }});
    return;
  }
  for (const name of requestedGroups.length?requestedGroups:['browser']) {
    const a=await signup(authBase), b=await signup(authBase);
    const values={RL_TEST_SUPABASE_URL:url,RL_TEST_ANON_KEY:anonKey,RL_TEST_GRADER_KEY:graderKey,
      RL_TEST_EMAIL:a.email,RL_TEST_PASSWORD:a.password,RL_TEST_EMAIL_B:b.email,RL_TEST_PASSWORD_B:b.password};
    if (historyFixture) {
      const {seedHistory} = await import('./local-history-seed.mjs');
      const admin = new Client({connectionString:dsn('postgres')});
      await admin.connect();
      try {
        const fixture = await seedHistory(admin,[a.email,b.email]);
        values.RL_TEST_HISTORY_EXPECTED = join(work,'expected-history.json');
        await writeFile(values.RL_TEST_HISTORY_EXPECTED,JSON.stringify(fixture),{mode:0o600});
      } finally { await admin.end(); }
    }
    const path=join(work,name+'.env');
    await writeFile(path,Object.entries(values).map(([k,v])=>'export '+k+"='"+v+"'\n").join(''),{mode:0o600});
    console.log('Account pair '+name+' ready. Source '+path);
  }
  console.log('Local GoTrue and PostgREST gateway ready at '+url);
  const why=await ended;
  if (why!=='SIGINT' && why!=='SIGTERM') throw Error('Local service ended unexpectedly');
}
try {
  await runFixture();
} finally {
  closing=true;
  if(inboxServer?.server.listening) await new Promise(resolve=>inboxServer.close(resolve));
  if(gateway?.listening){gateway.closeAllConnections();await new Promise(resolve=>gateway.close(resolve));}
  for(const child of children.reverse()) {
    if(!child.pid || child.exitCode!==null || child.signalCode) continue;
    const stopped=new Promise(done=>child.once('exit',done));
    child.kill('SIGTERM');
    const timer=setTimeout(()=>child.kill('SIGKILL'),6000);
    await stopped;
    clearTimeout(timer);
  }
  closeSync(log);
  await rm(work,{recursive:true,force:true});
}
