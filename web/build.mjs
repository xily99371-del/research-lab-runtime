import fs from 'node:fs/promises';
import {basename} from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {build} from 'esbuild';
import {enrichCourses,GUIDE_LIST} from './src/guided/catalog.js';
import {PROBLEMS} from './src/problems.js';
import {EXPANDED_PROBLEMS} from './src/expanded-problems.js';
import {HOT_PROBLEMS} from './src/hot100-problems.js';
import {ALGORITHMS,ROS} from './lib/tasks.js';
import {TRAINING_CHAPTERS} from './src/guided/training-catalog.js';
import {MOCK_FORMS} from './src/guided/mock-exams.js';
import {TASK_PATHS} from './src/guided/assessment-path.js';
import {TASK_PROGRESSIONS,TASK_META} from './src/task-progressions.js';

const source=await fs.readFile('src/index.html');
const html=new TextDecoder('utf-8',{fatal:true}).decode(source);
assert.match(html,/<meta\s+charset=["']UTF-8["']/i,'The document must declare UTF-8');
assert.doesNotMatch(html,/\\u[0-9a-fA-F]{4}/,'Literal JavaScript Unicode escapes must not appear in static HTML');
assert.doesNotMatch(html,/\uFFFD/,'Replacement characters found in HTML');
for(const label of ['学习驾驶舱','课程与讲解','任务中心 / 在线评测','研究与实验','论文笔记','周计划','导师联系','账户与数据'])assert.ok(html.includes(label),'Missing readable navigation: '+label);
const config=JSON.parse(await fs.readFile('vercel.json','utf8'));
for(const name of Object.keys(config.functions||{}))if(!name.includes('*'))await fs.access(name);
await fs.access('api/samples.js');
await fs.access('src/guided/interview-bank.js');
await fs.access('src/guided/derivation-labs.js');
await fs.access('src/guided/experiment-packs.js');
await fs.access('src/guided/research-source-map.js');
await fs.access('experiments/README.md');
await fs.access('experiments/requirements.txt');
await fs.access('src/task-complexity.js');
const tests=(await fs.readdir('tests')).filter(n=>n.endsWith('.test.mjs')).sort().map(n=>'tests/'+n);
assert.ok(tests.length,'A release must include regression tests');
const result=spawnSync(process.execPath,['--test',...tests],{stdio:'inherit'});
if(result.error||result.status!==0)throw result.error||new Error('Regression tests failed (exit '+result.status+')');
const pkg=JSON.parse(await fs.readFile('package.json','utf8'));
const original=JSON.parse(await fs.readFile('data/courses.json','utf8'));
assert.ok(original.length===96&&new Set(original.map(c=>c.id)).size===96,'Invalid course IDs');
const allProblems=[...PROBLEMS,...EXPANDED_PROBLEMS,...HOT_PROBLEMS];
const taskIds=allProblems.map(p=>p.id);
assert.equal(taskIds.length,100,'Phase-two task bank must contain exactly 100 tasks');
assert.equal(new Set(taskIds).size,100,'Duplicate task IDs');
assert.equal(ALGORITHMS.length,96,'All algorithm tasks must be registered server-side');
assert.equal(ROS.length,4,'ROS 2 tasks must remain registered');
for(const id of taskIds)assert.ok(TASK_PATHS[id],'Missing course readiness map for '+id);
const problemById=new Map(allProblems.map(p=>[p.id,p]));
const difficultyRank=new Map([['入门',0],['基础',1],['进阶',2],['综合挑战',3],['研究级',4]]);
for(const path of TASK_PROGRESSIONS){let previous=-1;for(const id of path.tasks){const rank=difficultyRank.get(problemById.get(id)?.level);assert.notEqual(rank,undefined,'Missing difficulty for '+id);assert.ok(rank>=previous,`Difficulty must not decrease in ${path.title}: ${id}`);previous=rank;}}
const progressionIds=TASK_PROGRESSIONS.flatMap(p=>p.tasks);
assert.equal(progressionIds.length,taskIds.length,'Every task must be in a progression');
assert.equal(new Set(progressionIds).size,taskIds.length,'Each task must appear exactly once in progression');
for(const id of taskIds)assert.ok(TASK_META[id],'Missing progression metadata for '+id);
for(const id of [...ALGORITHMS,...ROS])assert.ok(taskIds.includes(id),'Missing user-facing task metadata for '+id);
const courses=enrichCourses(original);
assert.equal(new Set(courses.map(c=>c.practice)).size,96,'Practice tasks must not be identical generic text');
await fs.mkdir('public',{recursive:true});
await fs.rm('public/experiments',{recursive:true,force:true});
await fs.cp('experiments','public/experiments',{recursive:true});
await fs.access('public/illustrations/bayes-optimization.svg');
await fs.access('public/illustrations/multiview-geometry.svg');
await fs.access('public/illustrations/pointcloud-icp.svg');
await fs.access('public/illustrations/slam-factor-graph.svg');
await fs.access('public/illustrations/transformer-attention.svg');
const displayVersion=pkg.version.split('.').slice(0,2).join('.');
const releaseLabel=`版本 ${displayVersion} · ${taskIds.length}道自动评测任务 · 分阶段学习与证据记录`;
const publicHtml=html.replace(/版本\s+\d+\.\d+(?:\.\d+)?[^<]*/,releaseLabel);
assert.ok(publicHtml.includes(releaseLabel),'Release label must reflect the current package and task bank');
await fs.writeFile('public/index.html',publicHtml,'utf8');
await fs.copyFile('src/style.css','public/style.css');
await fs.writeFile('public/courses.json',JSON.stringify(courses),'utf8');
const bundle={bundle:true,format:'esm',minify:true,charset:'utf8',target:'es2022'};
const pageEntries={
  'learning-tools':'src/learning-tools.js','course-materials':'src/course-materials.js',
  'account-client':'src/account-client.js','math-style':'katex/dist/katex.min.css'
};
const assets=await build({...bundle,entryPoints:pageEntries,outdir:'public/assets',entryNames:'[name]-[hash]',
  metafile:true,loader:{'.woff2':'file','.woff':'file','.ttf':'file'},assetNames:'fonts/[name]-[hash]'});
const urls={};
for (const [path,output] of Object.entries(assets.metafile.outputs)) {
  if (!output.entryPoint) continue;
  const name=basename(path).replace(/-[A-Z0-9]+\.(js|css)$/,'');
  urls[name]='/assets/'+basename(path);
}
for (const name of Object.keys(pageEntries)) assert.ok(urls[name],'Missing built asset '+name);
await build({...bundle,entryPoints:['src/app.js'],outfile:'public/app.js',define:{__PAGE_ASSETS__:JSON.stringify(urls)}});
let commitSha=process.env.VERCEL_GIT_COMMIT_SHA||null;
if (!commitSha) {
  const gitOptions={encoding:'utf8',stdio:['ignore','pipe','ignore']};
  try {
    // A working-copy build may contain unpublished sources and must not claim HEAD.
    const changes=execFileSync('git',['status','--porcelain=v1','--untracked-files=normal'],gitOptions);
    if (!changes) commitSha=execFileSync('git',['rev-parse','HEAD'],gitOptions).trim();
  } catch {
    // The committed guest packager supplies its source revision even without .git.
  }
}
const release={version:pkg.version,packageVersion:pkg.version,guestPreviewFormat:1,commitSha,branch:process.env.VERCEL_GIT_COMMIT_REF||null,buildTime:new Date().toISOString(),curriculum:{projectChapters:TRAINING_CHAPTERS.length,mixedExams:MOCK_FORMS.length,units:GUIDE_LIST.length,stages:5,onlineTasks:taskIds.length,progressivePaths:TASK_PROGRESSIONS.length,algorithmTasks:ALGORITHMS.length,rosTasks:ROS.length,assessment:'all 100 online tasks mapped to prerequisite lessons; readiness is advisory and early challenge remains available'},checks:{utf8:true,readableNavigation:true,functionFiles:true,regressionTests:true,uniquePracticeTasks:true,difficultyOrderedPaths:true}};
await fs.writeFile('public/release.json',JSON.stringify(release),'utf8');
console.log(`Built Research Lab ${pkg.version}: ${taskIds.length} tasks including 40 high-frequency interview algorithms, organized into ${TASK_PROGRESSIONS.length} difficulty-ordered, application-oriented learning paths; legacy records retained.`);
