// Package a committed revision as an isolated, static Vercel preview project.
// No project link, server functions or environment provisioning are needed.
import {execFileSync} from 'node:child_process';
import {access,cp,mkdir,mkdtemp,readFile,rename,rm,rmdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const [ref,requestedPath]=process.argv.slice(2);
if (!ref || !requestedPath || process.argv.length!==4) {
  throw Error('Usage: node scripts/pack-guest-preview.mjs GIT_REF NEW_DIRECTORY');
}
const repo=fileURLToPath(new URL('../',import.meta.url));
const destination=resolve(requestedPath);
try {
  await access(destination);
  throw Error('The preview destination already exists: '+destination);
} catch (error) {
  if (error.code!=='ENOENT') throw error;
}
const sha=execFileSync('git',['rev-parse','--verify','--end-of-options',ref+'^{commit}'],{cwd:repo,encoding:'utf8'}).trim();
const staging=await mkdtemp(join(dirname(destination),'.research-lab-guest-'));
let checkout,createdDestination=false;
try {
  checkout=await mkdtemp(join(tmpdir(),'research-lab-guest-build-'));
  const archive=join(checkout,'source.tar');
  execFileSync('git',['archive','--output',archive,sha,'web'],{cwd:repo});
  execFileSync('tar',['-xf',archive,'-C',checkout]);
  const web=join(checkout,'web');
  execFileSync('npm',['ci','--include=dev','--prefer-offline'],{cwd:web,stdio:'inherit'});
  execFileSync(process.execPath,['build.mjs'],{cwd:web,stdio:'inherit',
    env:{...process.env,VERCEL_GIT_COMMIT_SHA:sha,VERCEL_GIT_COMMIT_REF:ref}});

  // The archive excludes ignored files and old assets from the user's working tree.
  const output=join(staging,'.vercel','output');
  const files=join(output,'static');
  await mkdir(output,{recursive:true});
  await cp(join(web,'public'),files,{recursive:true});
  const release=JSON.parse(await readFile(join(files,'release.json'),'utf8'));
  if (release.commitSha!==sha) throw Error('Build does not match the requested commit.');
  if (release.guestPreviewFormat!==1) throw Error('This revision does not support the static guest preview.');
  const indexPath=join(files,'index.html');
  const html=await readFile(indexPath,'utf8');
  if (!/<html\s/i.test(html)) throw Error('Cannot locate the guest document root.');
  await writeFile(indexPath,html.replace(/<html\s/i,'<html data-static-guest '),'utf8');
  await writeFile(join(files,'README.txt'),[
    'Research Lab '+release.version+' · 访客试学包 · '+sha.slice(0,12),'',
    '在包含本说明和 index.html 的文件夹打开终端，运行',
    'python3 -m http.server 8000 --bind 127.0.0.1','',
    '在浏览器打开 http://127.0.0.1:8000/ 。关闭服务时按 Ctrl+C。',
    '下次用同一个浏览器和地址打开，可继续之前的训练。换浏览器前可在「账户与数据」导出学习工作区。',
    '从驾驶舱选择熟悉的项目，先做诊断，再独立写出实现。题目、公开样例和复习记录都可在本机使用。',
    '本试学包提供访客模式。在线账户同步和服务端判题需使用已配置这些服务的站点。',''
  ].join('\n'),'utf8');
  const guestData=join(files,'guest-data');
  await mkdir(guestData);
  const writeJSON=(filename,value)=>writeFile(filename,JSON.stringify(value)+'\n','utf8');
  await writeJSON(join(guestData,'config.json'),{version:release.version,supabaseUrl:null,supabaseKey:null,runnerConfigured:false});
  await writeJSON(join(guestData,'unknown-task.json'),{error:'题目不存在'});

  const deployment=JSON.parse(await readFile(join(web,'vercel.json'),'utf8'));
  const headers=Object.fromEntries(deployment.headers.filter(rule=>rule.source==='/(.*)')
    .flatMap(rule=>rule.headers.map(({key,value})=>[key,value])));
  const csp=headers['Content-Security-Policy'].split(';').map(part=>part.trim()).filter(Boolean);
  headers['Content-Security-Policy']=[...csp.filter(part=>!/^connect-src\b/i.test(part)),"connect-src 'self'"].join('; ');
  const methods=['GET','HEAD'];
  const routes=[
    {src:'^/.*$',headers,continue:true},
    {src:'^/$',methods,dest:'/index.html'},
    {src:'^/api/config$',methods,dest:'/guest-data/config.json',headers:{'Cache-Control':'no-store'}}
  ];
  const {ALGORITHMS}=await import(pathToFileURL(join(web,'lib','tasks.js')));
  const {default:samples}=await import(pathToFileURL(join(web,'api','samples.js')));
  for (const taskId of ALGORITHMS) {
    if (!/^[a-z0-9_]+$/.test(taskId)) throw Error('Unexpected task ID: '+taskId);
    let status,payload;
    samples({method:'GET',query:{task_id:taskId}},{
      setHeader(){},status(code){status=code;return this;},json(body){payload=body;}
    });
    if (status!==200 || payload?.task_id!==taskId) throw Error('Cannot package public cases for '+taskId);
    await writeJSON(join(guestData,taskId+'.json'),payload);
    routes.push({src:'^/api/samples$',methods,has:[{type:'query',key:'task_id',value:'^'+taskId+'$'}],dest:'/guest-data/'+taskId+'.json'});
  }
  routes.push(
    {src:'^/api/samples$',methods,status:404,dest:'/guest-data/unknown-task.json'},
    {src:'^/api/(?:config|samples)$',status:405,headers:{Allow:'GET, HEAD'}},
    {src:'^/api/.*$',status:404},
    {handle:'filesystem'}
  );
  await writeJSON(join(output,'config.json'),{version:3,routes});
  await mkdir(destination);
  createdDestination=true;
  await rename(join(staging,'.vercel'),join(destination,'.vercel'));
  console.log('Guest preview '+sha.slice(0,12)+' ('+ALGORITHMS.length+' algorithm tasks): '+destination);
} catch (error) {
  if (createdDestination) await rmdir(destination).catch(()=>{});
  throw error;
} finally {
  await rm(staging,{recursive:true,force:true});
  if (checkout) await rm(checkout,{recursive:true,force:true});
}
