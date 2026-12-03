// Operator CLI. --check reads local files only. Build modes use the SDK's project-scoped authentication.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

const [mode,...extra]=process.argv.slice(2);
if(!['--check','--verify-only','--snapshot'].includes(mode)||extra.length)
  throw Error('Usage: node runner/rebuild.mjs --check | --verify-only | --snapshot');
const read=file=>readFile(new URL(file,import.meta.url));
const lock=JSON.parse(await read('runtime-lock.json'));
const sha=buffer=>createHash('sha256').update(buffer).digest('hex');
const inputs=new Map();
for(const [file,digest] of Object.entries(lock.projectFiles)){
  const bytes=await read(file);
  assert.equal(sha(bytes),digest,file);
  inputs.set(file,bytes);
}
for(const item of lock.packages){
  const file='vendor/'+new URL(item.url).pathname.split('/').at(-1);
  const bytes=await read(file);
  assert.equal(sha(bytes),item.sha256,file);
  inputs.set(file,bytes);
}
for(const file of ['prepare.py','runtime-lock.json'])inputs.set(file,await read(file));
if(mode==='--check'){
  console.log(JSON.stringify({valid:true,verifiedInputs:inputs.size-2,outerImage:lock.outerImage,rosImage:lock.rosImage}));
}else{
  await rebuild();
}

async function rebuild(){
  const {Sandbox,Snapshot}=createRequire(new URL('../web/package.json',import.meta.url))('@vercel/sandbox');
  const vm=await Sandbox.create({
    image:lock.outerImage,persistent:false,resources:{vcpus:1},timeout:30*60*1000,
    ...(process.env.RUNNER_REGION?{region:process.env.RUNNER_REGION}:{}),
    networkPolicy:{allow:['snapshot.ubuntu.com','github.com','release-assets.githubusercontent.com',
      'index.docker.io','auth.docker.io','registry-1.docker.io','docker-images-prod.s3.dualstack.us-east-1.amazonaws.com']}
  });
  let captured;
  const session=vm.currentSession();
  console.error('Candidate session '+session.sessionId);
  async function command(cmd,args){
    const run=await vm.runCommand({cmd,args,sudo:true,cwd:'/tmp'});
    if(run.exitCode!==0)throw Error(cmd+' exited '+run.exitCode+'\n'+(await run.stderr()).slice(-2000));
    return run.stdout();
  }
  try{
    const stage=(await command('mktemp',['-d','/tmp/rl-build-XXXXXXXX'])).trim();
    assert.match(stage,/^\/tmp\/rl-build-[A-Za-z0-9]+$/);
    await command('mkdir',['-p',stage+'/trusted',stage+'/vendor',stage+'/lists/partial',stage+'/archives/partial']);
    await command('chown',['ubuntu:ubuntu',stage,stage+'/trusted',stage+'/vendor']);
    await command('chmod',['0755',stage]);
    await vm.writeFiles([...inputs].map(([file,content])=>({path:stage+'/'+file,content})));
    // Use only Ubuntu's dated and signed archive for the bare outer interpreter.
    // Its Release date is historical, so Valid-Until is disabled just for this frozen source.
    const source=['Types: deb','URIs: https://snapshot.ubuntu.com/ubuntu/'+lock.outerUbuntuSnapshot+'/',
      'Suites: resolute resolute-updates resolute-security','Components: main','Architectures: amd64',
      'Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg','Check-Valid-Until: no',''].join('\n');
    await vm.writeFiles([{path:stage+'/bootstrap.sources',content:Buffer.from(source)}]);
    const apt=['-o','Dir::Etc::sourcelist='+stage+'/bootstrap.sources','-o','Dir::Etc::sourceparts=-',
      '-o','Dir::State::lists='+stage+'/lists','-o','Dir::Cache::archives='+stage+'/archives','-o','Acquire::Retries=2'];
    await command('apt-get',[...apt,'update']);
    await command('env',['DEBIAN_FRONTEND=noninteractive','apt-get',...apt,'-y','--no-install-recommends','install',...lock.outerPythonPackages]);
    await command('python3',['-B',stage+'/prepare.py']);
    assert.equal(await vm.updateNetworkPolicy('deny-all'),'deny-all');
    const evidence=JSON.parse(await command('python3',['-B',stage+'/prepare.py','--verify-installed']));
    await command('rm',['-rf','--',stage]);
    const summary={mode,sessionId:session.sessionId,networkPolicy:'deny-all',...evidence};
    if(mode==='--snapshot'){
      captured=await vm.snapshot({expiration:0});
      const saved=await Snapshot.get({snapshotId:captured.snapshotId});
      assert.equal(saved.status,'created');
      assert.equal(saved.expiresAt,undefined);
      console.log(JSON.stringify({...summary,snapshotId:saved.snapshotId,expiresAt:null}));
    }else{
      console.log(JSON.stringify({...summary,snapshotId:null}));
    }
  }finally{
    if(!captured)await vm.stop();
    console.error('Stopped candidate session '+session.sessionId);
  }
}
