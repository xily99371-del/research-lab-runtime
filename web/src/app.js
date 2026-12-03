import {emptyState,normalize,merge3,assertWorkspaceFits,readBackup} from './state.js';
import {renderJourneyHome} from './guided/journey-home.js';
import {stageUnlockReason} from './guided/model.js';
import {diagnoseReport,humanizeReport} from './guided/feedback.js';
import {loadAsset,loadedAssets,repeatedlyFailed} from './page-assets.js';
import {PAGE_SIZE,firstGradePage,queryGrades,applyGradePage,gradeRow,mountGradeHistory} from './grade-history.js';
const $=id=>document.getElementById(id);
const staticGuest=document.documentElement.hasAttribute('data-static-guest');
const pages={dashboard:'学习驾驶舱',courses:'课程与讲解',code:'任务中心 / 在线评测',research:'研究与实验',papers:'论文笔记',weeks:'周计划',mentors:'导师联系',account:'账户与数据'};
const el=(tag,text='',cls='')=>{const n=document.createElement(tag);if(text!==null)n.textContent=text;if(cls)n.className=cls;return n;};
const box=(cls,...children)=>{const n=el('div',null,cls);n.append(...children.filter(Boolean));return n;};
const btn=(text,fn,cls='')=>{const b=el('button',text,cls);b.type='button';b.onclick=()=>Promise.resolve().then(fn).catch(e=>notify(e.message));return b;};
const field=(label,value='',type='text',id='')=>{const l=el('label',label,'learn-field'),x=el(type==='textarea'?'textarea':'input');if(type!=='textarea')x.type=type;x.id=id;x.value=value;l.append(x);return {l,x};};
const note=(text,kind='')=>el('div',text,'notice '+kind);
const hero=(h,p)=>box('hero',el('small','PERSONAL RESEARCH WORKSPACE'),el('h2',h),el('p',p));
let sb=null,user=null,session=null,courses=[],data=emptyState(),base=emptyState(),version=0,dirty=false,inFlight=false,pendingConflict=null,jobs=[];
let accountConfig=null,authStorageKey=null,accountConnection=null,localOnly=false;
const localRunHint='本站仅供本机学习。可以查看公开样例、编辑并保存草稿，请在本机运行代码。本站未启用在线运行与正式提交。';
let epoch=0,revision=0,timer=null,toastTimer=null,page='dashboard',selectedTask='attention',taskTrack='全部',taskLevel='全部',taskPath='全部',taskLang='全部',taskQuery='',language='python',running=false;
let passedTaskIds=new Set(),passedTasksWarning='',historyRequest=0;
let grades=firstGradePage(),paintGrades=null,reportRequest=0;
let cacheWriteFailed=false;
let flushAfterFlight=false;
const pendingSaveMessage='已保存到本机，正等待云端确认。换设备前请等待云端保存成功。';
const reports=new Map(),sampleReports=new Map(),sampleCache=new Map(),sampleLoading=new Map();
const historicalDates=new WeakMap();
// Keep the old cache namespace so guest drafts and logged-in offline edits survive.
const cacheKey=()=> 'research-lab-v34:'+(user?.id||'guest');
function persistCache(workspace,unsynced) {
 localStorage.setItem(cacheKey(),JSON.stringify({data:workspace,base,version,dirty:unsynced}));
}
function cache() {
 try{persistCache(data,dirty);cacheWriteFailed=false;return true;}
 catch{cacheWriteFailed=true;setBanner('本机缓存写入失败。关闭页面前请导出学习工作区备份。','warn');return false;}
}
function loadCache(){
 data=emptyState();base=emptyState();version=0;dirty=false;cacheWriteFailed=false;
 try{
  const saved=JSON.parse(localStorage.getItem(cacheKey())||'null');
  if(!saved)return;
  data=normalize(saved.data);dirty=!!saved.dirty;version=Number(saved.version)||0;
  base=normalize(saved.base);
 }catch{setBanner('本机缓存无法解析，请保留原有备份。','warn');}
}
function setBanner(text,kind=''){
 const n=$('banner');
 if(n.textContent!==text)n.textContent=text;
 const className='notice '+kind;
 if(n.className!==className)n.className=className;
}
function notify(text){$('toast').textContent=text;$('toast').classList.add('on');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('on'),3200);}
function syncInBackground(){
 const account=epoch;
 void sync().catch(error=>{
  if(account===epoch)setBanner('云端同步失败：'+error.message,'bad');
 });
}
function changed() {
 dirty=true;revision++;
 const cached=cache();
 clearTimeout(timer);
 if(user&&!pendingConflict){
  if(cached)setBanner(pendingSaveMessage,'warn');
  timer=setTimeout(syncInBackground,900);
 }
 else if(!user&&cached){
  if(accountConfig)setBanner('访客模式：记录保存在这台设备；同一邮箱登录后可使用云端同步。','warn');
  timer=setTimeout(()=>{try{assertWorkspaceFits(data);}catch(e){setBanner('当前内容仅保存在本机。'+e.message,'warn');}},900);
 }
}
async function remote(){const {data:r,error}=await sb.from('user_workspace').select('payload,version').eq('user_id',user.id).maybeSingle();if(error)throw error;return {payload:normalize(r?.payload),version:r?.version||0};}
function conflict(r){pendingConflict=r;cache();setBanner('其他设备修改了相同字段，已暂停保存。请在“账户与数据”选择冲突字段的取值。','warn');if(page==='account')render();}
async function loadCloud(){const e=epoch,r=await remote();if(e!==epoch)return;if(dirty){const m=merge3(base,data,r.payload);if(m.conflicts.length){conflict(r);return;}data=normalize(m.value);base=r.payload;version=r.version;cache();await sync();}else{data=r.payload;base=structuredClone(data);version=r.version;cache();setBanner('已从云端加载学习档案；旧笔记与新阶段记录同时保留。');}}
async function sync(){
 if(!user||!sb){cache();return;}if(inFlight||pendingConflict)return;
 inFlight=true;const e=epoch;let retry=false;
 try{
  if(!dirty){const rev=revision,r=await remote();if(e!==epoch||rev!==revision||dirty)return;if(r.version!==version){data=r.payload;base=structuredClone(data);version=r.version;cache();if(!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName))render();}setBanner('云端已同步 · '+new Date().toLocaleTimeString('zh-CN'));return;}
  for(let i=0;i<3;i++){
   retry=false;
   assertWorkspaceFits(data);
   const sent=structuredClone(data),rev=revision;
   const {data:r,error}=await sb.rpc('rl_save_workspace',{p_payload:sent,p_expected:version});if(e!==epoch)return;if(error)throw error;
   if(r.ok){base=sent;version=r.version;dirty=revision!==rev;retry=dirty;if(cache())setBanner(dirty?pendingSaveMessage:'云端保存成功 · '+new Date().toLocaleTimeString('zh-CN'),dirty?'warn':'ok');return;}
   const m=merge3(base,data,normalize(r.payload));if(m.conflicts.length){conflict({payload:normalize(r.payload),version:r.version});return;}
   data=normalize(m.value);base=normalize(r.payload);version=r.version;cache();retry=true;
  }
 }finally{
  if(e===epoch){
   inFlight=false;
   const flush=flushAfterFlight;flushAfterFlight=false;
   if(dirty&&user&&!pendingConflict){
    if(flush)syncInBackground();
    else if(retry){clearTimeout(timer);timer=setTimeout(syncInBackground,1600);}
   }
  }
 }
}
async function history(afterSubmission=false){
 if(!user)return;
 const account=epoch,request=++historyRequest,uid=user.id;
 const filtered=!!(grades.task || grades.status);
 const refreshPage=grades.cursors.length===1 && (!filtered || afterSubmission);
 const pageRequest=refreshPage?++grades.sequence:null;
 const [recent,passed,filteredPage]=await Promise.all([
  queryGrades(sb,uid,firstGradePage()),
  sb.rpc('rl_passed_task_ids'),
  refreshPage && filtered?queryGrades(sb,uid,grades):null
 ]);
 if(account!==epoch||request!==historyRequest)return;
 if(!recent.error)jobs=(recent.data || []).slice(0,PAGE_SIZE);
 if(grades.sequence===pageRequest){
  applyGradePage(grades,filteredPage || recent);paintGrades?.();
 }
 if(passed.error||!Array.isArray(passed.data)){
  passedTasksWarning='完整通过清单读取失败，已读取的通过记录仍可使用。';
  const fallback=await queryGrades(sb,uid,firstGradePage(),80);
  if(account!==epoch||request!==historyRequest)return;
  if(!fallback.error)jobs=fallback.data || [];
 }else{
  passedTaskIds=new Set(passed.data);passedTasksWarning='';
 }
 for(const job of jobs)if(job.status==='passed')passedTaskIds.add(job.task_id);
}
async function browseGrades(task,status,cursors){
 if(!user)return;
 const state=grades,request=++state.sequence;
 Object.assign(state,{task,status,cursors,loading:true,rows:[],hasNext:false,error:''});
 paintGrades?.();
 const reply=await queryGrades(sb,user.id,state);
 if(grades!==state || state.sequence!==request)return;
 applyGradePage(state,reply);
 for(const job of state.rows)if(job.status==='passed')passedTaskIds.add(job.task_id);
 paintGrades?.();
}
async function openGradeReport(job,button,notice){
 if(!user)return;
 const account=epoch,request=++reportRequest;
 const active=()=>account===epoch && request===reportRequest && button.isConnected;
 try{
  const reply=await sb.from('rl_jobs').select('id,task_id,language,status,report')
   .eq('user_id',user.id).eq('id',job.id).maybeSingle();
  if(!active())return;
  const row=reply.data;
  if(reply.error || !row || row.id!==job.id || row.task_id!==job.task_id || row.language!==job.language){
   notice.textContent='报告暂时无法读取，请重试。';return;
  }
  if(!row.report || typeof row.report!=='object' || Array.isArray(row.report) || !Object.keys(row.report).length){
   notice.textContent=row.status==='running'?'正在评测，报告生成后可再打开。':'这条历史记录没有已保存的报告。';return;
  }
  const [catalogue]=await Promise.all([loadAsset('learning-tools'),loadAsset('math-style')]);
  if(!active())return;
  const task=catalogue.problems.find(item=>item.id===row.task_id);
  if(!task?.langs.includes(row.language)){
   notice.replaceChildren(el('p','这条提交的题目或语言已归档。'),el('pre',JSON.stringify(row.report,null,2),'code-output'));return;
  }
  historicalDates.set(row.report,job.created_at);
  reports.set(row.task_id+'-'+row.language,row.report);
  language=row.language;openTask(row.task_id);
  const result=$('code-result');result.tabIndex=-1;result.focus();
 }catch{
  if(active())notice.textContent='报告或题目暂时无法打开，请重试。';
 }finally{
  if(button.isConnected && request!==reportRequest && notice.textContent==='正在读取报告…')notice.textContent='';
 }
}
function retryPassedTasks(){
 return btn('重新读取通过记录',async()=>{try{await history();}finally{render();}});
}
async function activate(s,recovery=false){
 const next=s?.user||null;session=s||null;
 if(user&&next&&user.id===next.id&&!recovery)return;
 if(!user&&!next)return;
 if(!user&&next&&cacheWriteFailed&&!cache()){
  showAccountRetry('访客 · 本机保存失败','访客草稿尚未写入本机。可在“账户与数据”导出备份，释放空间后重试账户连接。');
  return;
 }
 epoch++;clearTimeout(timer);inFlight=false;flushAfterFlight=false;pendingConflict=null;user=next;jobs=[];passedTaskIds=new Set();passedTasksWarning='';grades=firstGradePage();paintGrades=null;reports.clear();sampleReports.clear();loadCache();
 if(user&&dirty)setBanner(pendingSaveMessage,'warn');
 const account=epoch;
 $('identity').textContent=user?.email||'访客 · 本机保存';$('auth-open').hidden=!!user;$('logout').hidden=!user;
 if(user){$('auth-dialog').close();render();try{await loadCloud();if(account!==epoch)return;await history();}catch(e){if(account===epoch)setBanner('已登录，但云端档案读取失败：'+e.message,'bad');}}
 else setBanner('访客可学习、核对例题和保存本机草稿；在线评测需要邮箱登录。');
 if(account!==epoch)return;
 render();if(recovery)$('recovery-dialog').showModal();
}
async function auth(action){
 const buttons=[...$('auth-form').querySelectorAll('button')];
 try{
  const email=$('email').value.trim(),password=$('password').value;
  if(!email.includes('@'))throw Error('请填写有效邮箱');if(action!=='reset'&&password.length<8)throw Error('密码至少8位');
  buttons.forEach(b=>b.disabled=true);$('auth-message').textContent='正在连接认证服务…';
  await accountClient();
  let r;if(action==='login')r=await sb.auth.signInWithPassword({email,password});else if(action==='signup')r=await sb.auth.signUp({email,password,options:{emailRedirectTo:location.origin}});else r=await sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin});
  if(r.error)throw r.error;$('auth-message').textContent=action==='reset'?'已提交重置请求，请检查邮箱。':r.data?.session?'登录成功。':'已提交注册请求，请完成邮箱验证。';
 }catch(e){$('auth-message').textContent=e.message;}finally{buttons.forEach(b=>b.disabled=false);}
}
$('auth-close').onclick=()=>$('auth-dialog').close();$('auth-form').onsubmit=e=>{e.preventDefault();void auth('login');};$('register').onclick=()=>auth('signup');$('reset').onclick=()=>auth('reset');
$('logout').onclick=async()=>{
 try{
  if(running)return notify('当前正在评测，待本次结果返回后再退出。');
  if(dirty){
   try{await sync();}catch(e){setBanner('云端同步失败：'+e.message,'bad');}
   if(dirty&&!confirm(cache()?'仍有未同步改动，已保存在本机账户缓存中。确定退出？':'本机和云端均未保存最新改动。可取消并导出备份。仍要退出？'))return;
  }
  const {error}=await sb.auth.signOut();if(error)throw error;await activate(null);
 }catch(e){notify(e.message);}
};
$('change-password').onclick=async()=>{try{const p=$('new-password').value;if(p.length<8)throw Error('密码至少8位');const {error}=await sb.auth.updateUser({password:p});if(error)throw error;$('recovery-message').textContent='密码已更新';$('recovery-dialog').close();}catch(e){$('recovery-message').textContent=e.message;}};$('recovery-close').onclick=()=>$('recovery-dialog').close();
window.addEventListener('online',()=>{if(user)sync().catch(e=>setBanner(e.message,'bad'));});window.addEventListener('focus',()=>{if(user&&!running&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName))sync().catch(()=>{});});
// Edits are saved as they happen. Closing an untouched tab must preserve a
// newer draft already saved by another tab in the same guest workspace.
function flushWorkspace(){
 if(cacheWriteFailed)cache();
 if(!user||!dirty||pendingConflict)return;
 clearTimeout(timer);
 if(inFlight)flushAfterFlight=true;
 else syncInBackground();
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushWorkspace();});
window.addEventListener('pagehide',flushWorkspace);
let renderRevision=0;
let pendingCourse=null;
const pageAssets={courses:['learning-tools','course-materials','math-style'],code:['learning-tools','math-style']};
function versionHint(names){
 if(!names.some(repeatedlyFailed))return '';
 return cacheWriteFailed?'请先在“账户与数据”导出未保存的草稿，再刷新浏览器获取当前版本。':'如果站点已更新，请刷新浏览器获取当前版本。';
}
function context(){
 const materials=loadedAssets.get('course-materials');
 return {courses,materials,lessons:materials?.lessons,problems:loadedAssets.get('learning-tools')?.problems,
   data,jobs,passedTaskIds,passedTasksWarning,changed,refresh:render,notify,navigate,openTask,openCourse};
}
function render(){
 if(!courses.length)return;
 const root=$('page'),revision=++renderRevision;
 root.replaceChildren();
 $('title').textContent=pages[page]||pages.dashboard;
 document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
 const missing=(pageAssets[page]||[]).filter(name=>!loadedAssets.has(name));
 if(missing.length){
  const status=el('p','正在加载'+pages[page]+'…','muted');status.setAttribute('role','status');root.append(status);
  Promise.all(missing.map(loadAsset)).then(()=>{
   if(revision===renderRevision)render();
  },()=>{
   if(revision===renderRevision)root.replaceChildren(note(pages[page]+'的学习资源暂时无法加载。'+versionHint(missing),'warn'),btn('重试加载',render));
  });
  return;
 }
 if(page==='dashboard')renderJourneyHome(root,context());
 else if(page==='courses'){
  const tools=loadedAssets.get('learning-tools');
  if(pendingCourse){tools.focusCourse(pendingCourse);pendingCourse=null;}
  tools.renderLearningCourses(root,context());
 }
 else if(page==='code')renderCode(root);
 else if(page==='account')renderAccount(root);
 else renderRecords(root,page);
}
function navigate(p){
 page=pages[p]?p:'dashboard';
 // Leave an email sign-in or recovery fragment intact until Auth consumes it.
 const params=new URLSearchParams(location.hash.slice(1));
 if(!['access_token','error','error_code','error_description'].some(key=>params.has(key)))location.hash=page;
 render();
}
for(const b of document.querySelectorAll('nav button'))b.onclick=()=>navigate(b.dataset.page);
document.querySelector('.brand').onclick=event=>{
 if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
 event.preventDefault();navigate('dashboard');
};
window.addEventListener('hashchange',()=>{const p=location.hash.slice(1);if(pages[p]&&p!==page){page=p;render();}});

function openCourse(id,stage){
 pendingCourse=id;
 if(stage===undefined){navigate('courses');return;}
 const reason=stageUnlockReason(data.progress,id,stage);if(reason){notify(reason);stage=stage<=2?1:stage===3?2:3;}
 const old=data.progress[id]||{},learning={...(old.learning||{}),stage,startedAt:(old.learning||{}).startedAt||new Date().toISOString()};
 data.progress[id]={...old,learning};changed();navigate('courses');
}
function openTask(id){
 selectedTask=id;
 taskTrack=taskLevel=taskPath=taskLang='全部';taskQuery='';
 navigate('code');
}
function taskStage(taskId){
 const {TASK_META,TASK_PROGRESSIONS}=loadedAssets.get('learning-tools');
 const meta=TASK_META[taskId];
 const path=TASK_PROGRESSIONS.find(item=>item.id===meta?.pathId);
 const previousId=path?.tasks[meta.stage-2];
 const passed=passedTaskIds.has(previousId);
 const analyzed=!!data.progress.__taskAnalysis__?.[previousId]?.submittedAt;
 return {meta,path,previousId,unconfirmed:!!(previousId&&!passed&&passedTasksWarning),locked:!!previousId&&!(passed&&analyzed)};
}
function rerenderWithFocus(id){const a=$(id),start=a?.selectionStart,end=a?.selectionEnd;render();const b=$(id);if(b){b.focus();if(start!=null)try{b.setSelectionRange(start,end);}catch{}}}
function reportView(report){
 const wrap=box('learn-report');wrap.setAttribute('role','status');
 if(report.stage==='rate_limited'){
  wrap.append(el('h3',report.mode==='sample'?'公开样例暂未运行':'正式提交暂未运行'),note(report.error,'warn'),el('p','本次未产生成绩。草稿已保留，可稍后重试。','muted'));
  return wrap;
 }
 const human=humanizeReport(report);
 wrap.append(el('h3',report.mode==='sample'?'公开样例运行结果':human.title),note(human.message+(report.persisted===false?' 成绩尚未成功入库；请保存本次原始报告。':''),report.pass?'ok':'warn'),el('p',report.mode==='sample'?'本次仅运行公开样例。正式提交后可查看完整测试成绩。':human.help,'muted'));
 if(Number.isFinite(report.passed) && Number.isFinite(report.total))wrap.append(el('p','通过 '+report.passed+'/'+report.total+(report.mode==='sample'?' 个公开样例。':' 个测试'+(Number.isFinite(report.score)?'，评分 '+report.score:'')+'。'),'muted'));
 if(report.warning)wrap.append(note(report.warning,'warn'));const diagnosis=diagnoseReport(report);if(diagnosis)wrap.append(box('assessment-path-card',el('strong',diagnosis.title),el('p',diagnosis.detail,'muted'),el('p','建议：先用该输入手算关键中间量，再检查对应循环、维度或边界。','muted')));
 if(report.stderr)wrap.append(el('pre',report.stderr,'code-output'));
 for(const c of report.cases||[]){const d=el('details',null,'learn-details');d.append(el('summary',(c.pass?'✓ ':'× ')+(c.name||c.test||'测试')));if(c.input!==undefined)d.append(el('pre',JSON.stringify({input:c.input,expected:c.expected,actual:c.actual},null,2),'code-output'));else d.append(el('p','隐藏测试只展示结果，不泄露完整输入与答案。','muted'));wrap.append(d);}
 const raw=el('details',null,'learn-details');raw.append(el('summary','查看原始评测报告'),el('pre',JSON.stringify(report,null,2),'code-output'));wrap.append(raw);return wrap;}
function renderSampleList(panel,samples){
 panel.replaceChildren(el('h3','公开样例：输入与预期输出'));
 if(!samples?.length){panel.append(note('该题没有独立函数样例。ROS 2 题目会在完整评测中启动节点并进行真实通信验证。','neutral'));return;}
 for(const [i,s] of samples.entries()){
  const card=box('sample-case',el('strong',s.name||('公开样例 '+(i+1))));
  card.append(box('sample-io',el('small','Sample Input'),el('pre',JSON.stringify(s.input,null,2),'code-output')),
   box('sample-io',el('small','Expected Output'),el('pre',JSON.stringify(s.expected,null,2),'code-output')));
  panel.append(card);
 }
}
function loadPublicSamples(taskId,panel){
 panel.append(el('h3','公开样例：输入与预期输出'),el('p','正在加载样例…','muted'));
 if(sampleCache.has(taskId)){renderSampleList(panel,sampleCache.get(taskId));return;}
 let pending=sampleLoading.get(taskId);
 const sampleUrl=staticGuest?'/guest-data/'+encodeURIComponent(taskId)+'.json':'/api/samples?task_id='+encodeURIComponent(taskId);
 if(!pending){pending=fetch(sampleUrl,{cache:'force-cache'}).then(async r=>{const body=await r.json();if(!r.ok)throw Error(body.error||'样例加载失败');return body.samples||[];}).then(samples=>{sampleCache.set(taskId,samples);return samples;}).finally(()=>sampleLoading.delete(taskId));sampleLoading.set(taskId,pending);}
 pending.then(samples=>{if(panel.isConnected)renderSampleList(panel,samples);}).catch(err=>{if(panel.isConnected)panel.replaceChildren(el('h3','公开样例'),note(err.message,'warn'));});
}
function renderCode(root){
 const {problems:PROBLEMS,starter,richText,TASK_PROGRESSIONS,TASK_META,TASK_PATHS,taskReadiness,COMPLEXITY_GUIDES}=loadedAssets.get('learning-tools');
 root.append(hero('任务中心：按知识路径逐级训练。','从高频基础题到真实AI、视觉与机器人模块；每道题都有明确应用背景、分级目标和自动测试。'));
 root.append(note('按递进路径完成自动评测；数学推导、开放实践和面试训练均从对应课程进入，避免重复维护两套课程目录。'));
 const filter=(values,current,label,callback)=>{const s=el('select');s.setAttribute('aria-label',label);for(const value of values){const o=el('option',value);s.append(o);}s.value=current;s.onchange=()=>{callback(s.value);render();};return s;};
 const search=el('input');search.id='code-search';search.placeholder='搜索题目、输入输出或概念';search.value=taskQuery;const searchUpdate=e=>{if(e.isComposing)return;taskQuery=search.value;rerenderWithFocus('code-search');};search.oninput=searchUpdate;search.oncompositionend=searchUpdate;
 root.append(box('learn-toolbar',filter(['全部',...new Set(PROBLEMS.map(p=>p.track))],taskTrack,'评测方向',v=>taskTrack=v),filter(['全部',...TASK_PROGRESSIONS.map(x=>x.title)],taskPath,'递进训练路径',v=>taskPath=v),filter(['全部','入门','基础','进阶','综合挑战','研究级'],taskLevel,'原始难度标签',v=>taskLevel=v),filter(['全部','Python','C++17','ROS 2 Python'],taskLang,'评测语言',v=>taskLang=v),search));
 const langKey={'Python':'python','C++17':'cpp','ROS 2 Python':'ros2_python'};
 const ps=PROBLEMS.filter(p=>(taskTrack==='全部'||p.track===taskTrack)&&(taskLevel==='全部'||p.level===taskLevel)&&(taskPath==='全部'||TASK_META[p.id]?.pathTitle===taskPath)&&(taskLang==='全部'||p.langs.includes(langKey[taskLang]))&&(p.title+' '+p.desc+' '+p.concept+' '+(TASK_META[p.id]?.application||'')).toLowerCase().includes(taskQuery.toLowerCase())).sort((a,b)=>{if(taskPath==='全部')return 0;return (TASK_META[a.id]?.stage||99)-(TASK_META[b.id]?.stage||99);});
 if(!ps.some(p=>p.id===selectedTask))selectedTask=ps[0]?.id;
 const detail=box('task-grid'),problemPane=box('card task-problem-pane'),editorPane=box('card task-editor-pane');detail.append(problemPane,editorPane);
 const picker=el('select');picker.setAttribute('aria-label','选择评测题');for(const item of ps){const option=el('option',item.title);option.value=item.id;picker.append(option);}picker.value=selectedTask;picker.onchange=()=>{selectedTask=picker.value;render();};$('page').querySelector('.learn-toolbar')?.append(box('task-picker-wrap',el('label','当前题目'),picker));
 const p=PROBLEMS.find(p=>p.id===selectedTask);
 if(!p){
  root.append(box('card',el('p','没有匹配的评测题。可以清除筛选，或按课程选择练习。'),
   btn('清除筛选',()=>{taskTrack=taskLevel=taskPath=taskLang='全部';taskQuery='';render();}),
   btn('查看课程',()=>navigate('courses'))));
  return;
 }
 if(!p.langs.includes(language))language=p.langs[0];if(taskLang!=='全部'&&p.langs.includes(langKey[taskLang]))language=langKey[taskLang];
 const {meta,path,previousId,locked,unconfirmed}=taskStage(p.id);
 if(passedTasksWarning)root.append(box('notice warn',el('span',passedTasksWarning),retryPassedTasks()));
 const openStage=id=>{if(ps.some(item=>item.id===id)){selectedTask=id;render();}else openTask(id);};
 const taskIndex=ps.findIndex(x=>x.id===p.id),prevVisible=ps[taskIndex-1],nextVisible=ps[taskIndex+1];
 const taskHeader=box('task-workspace-header',box('task-header-title',el('span',p.track+' · '+p.level+(meta?' · 第 '+meta.stage+'/'+meta.stages+' 关':''),'pill blue'),el('h2',p.title),el('p',(taskIndex+1)+' / '+ps.length+' 道评测题','muted')),box('actions',btn('上一题',()=>{if(prevVisible){selectedTask=prevVisible.id;render();}},'secondary'),btn('下一题',()=>{if(nextVisible){selectedTask=nextVisible.id;render();}},'secondary')));
 problemPane.append(taskHeader,box('task-detail-intro',richText(p.desc)));if(meta&&path){const stage=box('assessment-readiness');stage.append(el('h3','递进路径：'+path.title),el('p','第 '+meta.stage+' 关，共 '+meta.stages+' 关。'+path.audience+'。','muted'),el('p','实际应用：'+meta.application,'muted'));if(locked&&!unconfirmed){const prev=PROBLEMS.find(x=>x.id===previousId);stage.append(note('本关尚未解锁：先通过上一关「'+(prev?.title||previousId)+'」，并提交上一关的复杂度分析。你仍可阅读题目和运行公开样例。','warn'),btn('回到上一关',()=>openStage(previousId)));}const nav=box('actions');if(meta.stage>1){const prev=path.tasks[meta.stage-2],prevTask=PROBLEMS.find(x=>x.id===prev);nav.append(btn('上一关：'+(prevTask?.title||prev),()=>openStage(prev)));}if(meta.stage<meta.stages){const next=path.tasks[meta.stage],nextTask=PROBLEMS.find(x=>x.id===next);nav.append(btn('下一关：'+(nextTask?.title||next),()=>openStage(next),'primary'));}stage.append(nav);problemPane.append(stage);}const conceptPanel=el('details',null,'task-collapsible');conceptPanel.append(el('summary','题目背景与解题思路'),richText(p.concept));problemPane.append(conceptPanel);const samplePanel=el('details',null,'sample-panel task-collapsible');const sampleBody=el('div');samplePanel.append(el('summary','公开样例与预期输入输出'),sampleBody);problemPane.append(samplePanel);if(p.langs.includes('ros2_python'))renderSampleList(sampleBody,[]);else loadPublicSamples(p.id,sampleBody);
 const readiness=taskReadiness(p.id,data.progress),pathPanel=el('details',null,'assessment-readiness task-collapsible');
 pathPanel.append(el('summary','课程准备度 · '+readiness.checksDone+'/'+readiness.checksTotal+' 项证据'),el('h3','开始自动评测前：你的课程准备度'));
 pathPanel.append(el('p',readiness.why+'。建议达到：关联课程的例题核对正确，并完成带提示练习、提交实际输出与解释。','muted'));
 pathPanel.append(box('assessment-path-head',el('strong',readiness.ready?'已达到建议准备程度':'建议先完成课程准备'),el('span',readiness.checksDone+'/'+readiness.checksTotal+' 项准备证据','assessment-state '+(readiness.ready?'ready':''))));
 for(const item of readiness.items){
  const course=courses.find(c=>c.id===item.id),row=box('assessment-path-row');
  row.append(el('strong',course?.title||item.id),el('span',(item.theory?'✓ 例题已核对':'○ 例题待核对')+'　'+(item.practice?'✓ 带提示练习已提交':'○ 带提示练习待提交'),'assessment-checks'));
  if(!item.complete)row.append(btn(item.theory?'去完成带提示练习':'去核对课程例题',()=>openCourse(item.id,item.next)));
  pathPanel.append(row);
 }
 if(readiness.ready)pathPanel.append(note('建议准备已完成，可以开始自动评测。测试失败时，根据错误类型回到对应课程，不必从头重学。','ok'));
 else pathPanel.append(note('这是一条学习建议，不是强制门槛。你可以提前挑战；若暂时做不出来，先补上方标出的课程步骤。','warn'));
 pathPanel.append(box('actions',btn(readiness.ready?'准备好了，开始评测':'我想提前挑战这道题',()=>{$('code-editor')?.scrollIntoView({block:'center',behavior:'smooth'});$('code-editor')?.focus();},'primary')));
 const related=(TASK_PATHS[p.id]?.courses||[]).map(id=>courses.find(c=>c.id===id)).filter(Boolean);const relatedPanel=el('details',null,'task-collapsible');relatedPanel.append(el('summary','相关课程 · '+related.length+' 门'));for(const c of related)relatedPanel.append(btn('回到分步课程：'+c.title,()=>openCourse(c.id)));
 const lang=el('select');lang.id='code-language';lang.setAttribute('aria-label','提交代码语言');for(const l of p.langs){const o=el('option',l==='cpp'?'C++17':l==='ros2_python'?'ROS 2 Python':'Python 3');o.value=l;lang.append(o);}lang.value=language;lang.onchange=()=>{language=lang.value;render();};lang.disabled=running;
 const editor=el('textarea');editor.id='code-editor';editor.className='field editor';editor.spellcheck=false;editor.setAttribute('aria-label','代码编辑器');const draft=data.drafts[p.id+'-'+language];editor.value=typeof draft==='string'?draft:starter(language);editor.oninput=()=>{data.drafts[p.id+'-'+language]=editor.value;changed();};editor.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();runSampleCode();}};
 const runSample=btn(running?'正在运行…':'运行公开样例',runSampleCode,'secondary');runSample.disabled=running||language==='ros2_python';const submit=btn(unconfirmed?'等待核对通过记录':locked?'等待前置关卡':running?'正在评测…':'提交完整测试集',submitCode,'primary');submit.disabled=running||locked;
 editorPane.append(box('task-editor-heading',el('h3','代码编辑器'),lang),editor,box('actions task-run-actions',runSample,submit,btn('保存草稿',()=>{data.drafts[p.id+'-'+language]=editor.value;changed();notify('草稿已保存');}),btn('恢复模板',()=>{if(editor.value.trim()&&!confirm('恢复将替换当前代码草稿，是否继续？'))return;editor.value=starter(language);data.drafts[p.id+'-'+language]=editor.value;changed();})));
 problemPane.append(pathPanel,relatedPanel);
 const runHint=unconfirmed?'通过清单恢复后会重新检查解锁条件。':locked?'完成上一关后可提交完整测试集。':language==='ros2_python'?'ROS 2 题目直接提交完整测试集。':'可先核对公开样例的实际输出，调试信息请输出到 stderr。';
 const runNotice=note(localOnly?localRunHint:'公开样例与正式提交共用运行额度，只有正式提交写入成绩。'+runHint);
 runNotice.id='code-run-hint';
 runSample.setAttribute('aria-describedby',runNotice.id);
 submit.setAttribute('aria-describedby',runNotice.id);
 editorPane.append(runNotice);
  const cg=COMPLEXITY_GUIDES[p.id],savedAnalysis=data.progress.__taskAnalysis__?.[p.id]?.text||'',analysis=field('我的时间复杂度、空间复杂度与推导',savedAnalysis,'textarea');analysis.x.rows=3;const analysisBox=el('details',null,'learn-details');analysisBox.append(el('summary','复杂度分析（完成本关后解锁下一关）'),analysis.l,el('p',cg?'参考目标：时间 '+cg.time+'；空间 '+cg.space+'。'+cg.why:'说明主循环/递归次数、核心数据结构，以及输入规模增长时的额外内存。','muted'),btn('保存复杂度分析',()=>{const value=analysis.x.value.trim();if(!value||!value.includes('O(')||!/(时间|time|空间|space)/i.test(value)){notify('请同时写出时间与空间复杂度，并给出 O(...) 表达式。');return;}data.progress.__taskAnalysis__||={};data.progress.__taskAnalysis__[p.id]={text:value,submittedAt:new Date().toISOString()};changed();notify('复杂度分析已保存；通过本题行为测试后可解锁下一关。');render();},'secondary'));
  editorPane.append(analysisBox);
  const sampleOut=box('learn-code-result');sampleOut.id='sample-result';const sampleReport=sampleReports.get(p.id+'-'+language);if(sampleReport)sampleOut.append(reportView(sampleReport));else sampleOut.append(el('p','尚未运行公开样例。','muted'));editorPane.append(sampleOut);
  const out=box('learn-code-result');out.id='code-result';
  const report=reports.get(p.id+'-'+language),submitted=historicalDates.get(report);
  if(submitted){
   const label=el('p','历史提交时间 · ','muted'),time=el('time',new Date(submitted).toLocaleString('zh-CN'));
   time.dateTime=submitted;label.append(time);out.append(label);
  }
  if(report)out.append(reportView(report));else out.append(el('p','尚未提交完整测试集。','muted'));
  editorPane.append(out);
  const recent=jobs.filter(j=>j.task_id===p.id).slice(0,5);
  editorPane.append(el('h3','服务端提交记录'));
  for(const j of recent)editorPane.append(gradeRow(j,{el,box,openReport:openGradeReport,title:()=>p.title},'查看本次报告'));
  if(user)editorPane.append(btn('查看本题全部提交',()=>{const pending=browseGrades(p.id,'',[null]);navigate('account');return pending;}));
 root.append(detail);
}
async function executeCode(mode='submit'){
 if(!user||!session?.access_token){
  if(localOnly)return notify(localRunHint);
  if(!accountConfig)return notify(accountConnection?'正在核对账户配置，请稍后再试。':'账户服务暂时无法连接，请点击“重试账户连接”。');
  notify('在线代码运行需要邮箱登录；课程讲解和本机练习可以先使用。');openAuthDialog();return;
 }
 if(running)return;const p=loadedAssets.get('learning-tools').problems.find(x=>x.id===selectedTask),editor=$('code-editor');if(!p||!editor)return;
 if(mode==='sample'&&language==='ros2_python')return notify('ROS 2 题目请使用完整集成评测。');
 const code=editor.value,lang=language,key=p.id+'-'+lang,e=epoch,target=mode==='sample'?sampleReports:reports;
 if(mode==='submit'&&taskStage(p.id).locked)return notify('本关尚未解锁，请先通过上一关并提交其复杂度分析。');if(!code.trim())return notify('请先填写代码');data.drafts[key]=code;changed();running=true;
 target.set(key,{stage:'running',mode,error:mode==='sample'?'正在运行公开样例…':'正在创建隔离环境并运行完整测试集…'});render();
 try{
  const {data:s,error}=await sb.auth.getSession();if(error||!s.session)throw Error('登录会话已失效，请重新登录。');session=s.session;
  const r=await fetch('/api/evaluate',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token},body:JSON.stringify({task_id:p.id,language:lang,code,mode})});
  if(r.status===429){
   const result=await r.json().catch(()=>null);
   if(e!==epoch)return;
   const reason=result?.error||'当前运行请求过多。';
   target.set(key,{mode,stage:'rate_limited',error:reason});
   if(page==='code'&&selectedTask===p.id&&language===lang)notify(reason);
   return;
  }
  const text=await r.text();let result;try{result=JSON.parse(text);}catch{throw Error('评测服务没有返回JSON（HTTP '+r.status+'），请保留草稿后重试。');}
  if(e!==epoch)return;target.set(key,{...result,mode});if(!r.ok)notify(result.error||'运行请求失败');
  if(mode==='submit')try{await history(true);}catch(err){notify('评测已返回，但历史读取失败：'+err.message);}
 }catch(err){if(e===epoch)target.set(key,{status:'error',stage:'infrastructure',mode,error:err.message});}
 finally{running=false;if(e===epoch&&page==='code')render();}
}
async function submitCode(){return executeCode('submit');}
async function runSampleCode(){return executeCode('sample');}
const recordConfigs={
 research:{title:'研究与实验',description:'围绕一条主线记录可证伪问题、基线、实验和失败案例；不会把“写了记录”自动算成研究完成。',fields:[['title','研究任务标题'],['track','方向'],['question','问题与假设','textarea'],['method','基线、对照、数据与配置','textarea'],['result','实际结果、失败案例与下一步','textarea']]},
 papers:{title:'论文笔记',description:'把论文主张对应到公式、实现和证据；记录你理解不了的步骤和下一次验证。',fields:[['title','论文标题'],['venue','会议 / 期刊 / 年份'],['note','问题、方法、证据、局限与疑问','textarea']]},
 weeks:{title:'周计划',description:'每周20—30小时只是预算。优先共同基础加一条科研主线；一次任务先形成一个可检查结果，不要求同时学完六个方向。',fields:[['title','本周任务'],['hours','计划小时数','number']]},
 mentors:{title:'导师联系',description:'围绕研究匹配和可验证成果准备材料，记录邮件版本、回复与后续任务。',fields:[['name','导师 / 联系人'],['lab','学校与实验室'],['status','联系状态'],['note','研究匹配、证据、邮件与跟进','textarea']]}
};
function renderRecords(root,kind){
 const cfg=recordConfigs[kind];root.append(hero(cfg.title,cfg.description));const form=box('card');const fields=cfg.fields.map(([key,label,type])=>{const f=field(label,'',type||'text','record-'+kind+'-'+key);form.append(f.l);return [key,f.x];});form.append(btn('保存记录',()=>{const values=Object.fromEntries(fields.map(([k,x])=>[k,x.value]));if(!(values.title||values.name||'').trim())return notify('请填写标题或名称');if(kind==='weeks'){const h=Number(values.hours);if(!Number.isFinite(h)||h<=0||h>168)return notify('计划时长应为0到168之间的正数');values.hours=h;values.done=false;}data[kind].unshift({id:crypto.randomUUID(),...values,created_at:new Date().toISOString()});changed();render();},'primary'));root.append(form);
 const records=data[kind]||[];root.append(el('h3','已有记录 · '+records.length));const list=box('record-list');
 for(const x of records){const card=box('record');card.append(el('strong',x.title||x.name||'未命名'),el('p',[x.track,x.venue,x.lab,x.status,x.hours?x.hours+'小时':''].filter(Boolean).join(' · ')),el('p',[x.question,x.method,x.result,x.note,x.follow].filter(Boolean).join('\n')));
  if(kind==='weeks'){const l=el('label',null,'checkline'),check=el('input');check.type='checkbox';check.checked=!!x.done;check.onchange=()=>{x.done=check.checked;changed();};l.append(check,el('span','任务已执行（自述进度，不等于课程掌握）'));card.append(l);const h=field('调整计划小时',x.hours||1,'number');h.x.onchange=()=>{const v=Number(h.x.value);if(Number.isFinite(v)&&v>0&&v<=168){x.hours=v;changed();}else notify('请输入有效小时数');};card.append(h.l);if(x.courseId&&courses.some(course=>course.id===x.courseId))card.append(btn('进入对应课程',()=>openCourse(x.courseId)));}
  card.append(btn('编辑记录',()=>editRecord(kind,x),'small'));list.append(card);
 }
 if(!records.length)list.append(el('p','暂无记录，可从课程里把具体任务加入本周。','empty'));root.append(list);
}
function editRecord(kind,record){const cfg=recordConfigs[kind],d=el('dialog'),form=box('dialog-card');form.append(el('h2','编辑记录'));const fields=cfg.fields.map(([key,label,type])=>{const f=field(label,record[key]??'',type||'text');form.append(f.l);return [key,f.x];});const close=()=>{d.close();d.remove();};form.append(box('actions',btn('保存',()=>{for(const [key,x]of fields){if(key==='hours'){const h=Number(x.value);if(!Number.isFinite(h)||h<=0)return notify('小时数必须大于0');record[key]=h;}else record[key]=x.value;}changed();close();render();},'primary'),btn('取消',close)));d.append(form);document.body.append(d);d.addEventListener('cancel',()=>d.remove());d.showModal();}
function exportBackup() {
 const file=new Blob([JSON.stringify({version:4,scope:'user_workspace',exportedAt:new Date().toISOString(),data})],{type:'application/json'});
 const url=URL.createObjectURL(file),a=el('a');a.href=url;a.download='research-lab-backup.json';
 a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function importBackup(file) {
 if(!file)return;
 const account=epoch;
 const candidate=readBackup(await file.text());
 if(account!==epoch)throw Error('读取文件时账户已切换，请在当前账户重新选择备份。');
 if(!confirm('导入将替换当前学习工作区。请确认已导出需要保留的记录。继续吗？'))return;
 // Write the replacement atomically before switching away from the current state.
 try{persistCache(candidate,true);}
 catch{throw Error('本机缓存空间不足或不可写入，当前工作区已保留。请保留备份文件。');}
 data=candidate;dirty=true;revision++;clearTimeout(timer);
 if(user&&!pendingConflict)setBanner(pendingSaveMessage,'warn');
 render();
 await sync();
 if(account===epoch)notify(user&&dirty?'已导入本机，云端同步待完成。':'学习工作区已导入。');
}
async function resolveWorkspaceConflict(side) {
 if(!pendingConflict)return;
 const label=side==='local'?'本机':'云端';
 if(!confirm('相同字段采用'+label+'的值，同时保留两端各自单独修改的内容。继续吗？'))return;
 const latest=pendingConflict;
 const resolved=merge3(base,data,latest.payload,side);
 base=latest.payload;version=latest.version;data=resolved.value;
 pendingConflict=null;revision++;dirty=JSON.stringify(data)!==JSON.stringify(base);
 const cached=cache();
 if(dirty&&cached)setBanner(pendingSaveMessage,'warn');
 render();
 if(dirty)await sync();
 else if(cached)setBanner('冲突已处理，工作区与云端一致。','ok');
}
function renderAccount(root){
 root.append(hero('账户、同步与学习证据','同一邮箱保存同一份工作区。旧版笔记、自评、代码草稿和项目记录保留；新学习阶段与旧记录并存。跨设备同字段冲突不会静默覆盖。'));
 const f=el('input');f.type='file';f.accept='.json';f.hidden=true;
 f.onchange=()=>{const file=f.files?.[0];f.value='';importBackup(file).catch(e=>{setBanner(e.message,'bad');notify(e.message);});};
 root.append(box('card',el('h3','云端状态'),el('p',user?'当前账户：'+user.email:'访客记录保存在当前设备，可主动合入登录账户。','muted'),
   el('p','备份包含课程进度、代码草稿、训练自述和科研记录。正式评测成绩保存在账户的服务端提交历史中。','muted'),
   box('actions',btn('立即同步',()=>sync().then(()=>notify('同步检查完成')),'primary'),btn('导出学习工作区备份',exportBackup),btn('导入备份',()=>f.click())),f));
 if(user){root.append(btn('把本机访客记录合入当前账户',()=>{const guest=JSON.parse(localStorage.getItem('research-lab-v34:guest')||'null');if(!guest)return notify('没有访客缓存');if(!confirm('将访客记录合入此账户；相同字段冲突会暂停处理。继续吗？'))return;const m=merge3(emptyState(),normalize(guest.data),data);if(m.conflicts.length){notify('访客与账户存在相同字段冲突；请分别导出后核对，不会自动覆盖。');return;}data=normalize(m.value);changed();render();}));}
 if(pendingConflict){
  const paths=merge3(base,data,pendingConflict.payload).conflicts;
  root.append(note('待处理的冲突字段：'+paths.join('、')+'。两端独立修改的字段会自动合并。','warn'),
    btn('冲突字段采用云端值',()=>resolveWorkspaceConflict('remote')),
    btn('冲突字段采用本机值',()=>resolveWorkspaceConflict('local')));
 }
 if(passedTasksWarning)root.append(box('notice warn',el('span',passedTasksWarning),retryPassedTasks()));
 if(user)paintGrades=mountGradeHistory(root,grades,{el,box,btn,browse:browseGrades,openReport:openGradeReport,
  taskCatalogue:()=>loadedAssets.get('learning-tools')?.problems,loadCatalogue:()=>loadAsset('learning-tools')});
 root.append(note('课堂小题属于学习辅助，可查看答案；用户提交的实现与研究说明尚待复核。只有在线运行器返回的成绩被显示为服务端行为测试。'));
}
function showAccountRetry(identity,message){
 $('identity').textContent=identity;
 setBanner(message,'warn');
 const button=$('auth-open');
 button.textContent='重试账户连接';
 button.onclick=connectAccount;
 button.hidden=false;
}
async function accountClient(){
 if(!accountConfig)throw Error('认证配置尚未就绪');
 if(!sb){
  const {createClient}=await loadAsset('account-client').catch(()=>{
   throw Error('账户组件暂时无法加载，可重试连接。'+versionHint(['account-client']));
  });
  if(!sb){
   sb=createClient(accountConfig.supabaseUrl,accountConfig.supabaseKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
   // Auth events run under the auth client's lock. Defer awaited DB work.
   sb.auth.onAuthStateChange((event,s)=>{session=s;setTimeout(()=>activate(s,event==='PASSWORD_RECOVERY').catch(e=>setBanner(e.message,'bad')),0);});
  }
 }
 return sb;
}
function openAuthDialog(){
 $('auth-dialog').showModal();
 if(accountConfig)void accountClient().catch(error=>{$('auth-message').textContent=error.message;});
}
function hasAuthSessionOrCallback(){
 const fragment=new URLSearchParams(location.hash.slice(1));
 if(['access_token','error','error_code','error_description'].some(key=>fragment.has(key)) || new URLSearchParams(location.search).has('code'))return true;
 try{return localStorage.getItem(authStorageKey)!==null;}
 catch{return true;}
}
window.addEventListener('storage',event=>{
 if(accountConfig&&!sb&&event.key===authStorageKey&&event.newValue)void connectAccount();
});
function connectAccount(){
 if(!accountConnection)accountConnection=initializeAccount().finally(()=>{accountConnection=null;});
 return accountConnection;
}
async function initializeAccount(){
 const button=$('auth-open');
 button.hidden=true;
 $('identity').textContent='访客工作区 · 正在连接账户';
 setBanner('正在连接账户。此时的学习记录保存在本机访客工作区。');
 try{
  if(!accountConfig){
   const response=await fetch(staticGuest?'/guest-data/config.json':'/api/config',{cache:'no-store',signal:AbortSignal.timeout(10000)});
   if(!response.ok)throw Error('账户配置读取失败');
   const config=await response.json();
   if(config?.supabaseUrl===null&&config?.supabaseKey===null){
    localOnly=true;
    const runNotice=$('code-run-hint');
    if(runNotice)runNotice.textContent=localRunHint;
    $('identity').textContent='访客 · 本机学习';
    setBanner('本机学习模式。训练记录保存在当前浏览器，账户同步尚未配置。');
    return;
   }
   if(!config?.supabaseUrl||!config.supabaseKey)throw Error('账户配置不完整');
   // Keep the existing Supabase storage namespace for accounts created before lazy loading.
   authStorageKey='sb-'+new URL(config.supabaseUrl).hostname.split('.')[0]+'-auth-token';
   accountConfig=config;
  }
  button.textContent='登录 / 注册';
  button.onclick=openAuthDialog;
  if(sb||hasAuthSessionOrCallback()){
   const client=await accountClient();
   const {data:s,error}=await client.auth.getSession();
   if(error)throw error;
   await activate(s.session);
   if(s.session?.user)return;
  }
  if(!user){
   $('identity').textContent='访客 · 本机保存';
   button.hidden=false;
   setBanner('访客可学习、核对例题和保存本机草稿；在线评测需要邮箱登录。');
  }
 }catch{
  if(user){setBanner('账户连接暂时中断，学习记录保存在本机账户工作区。','warn');return;}
  showAccountRetry('访客 · 账户连接中断','账户服务暂时无法连接。可继续在本机访客工作区学习，登录与云端同步待恢复。'+versionHint(['account-client']));
 }
}
async function init(){
 const hash=location.hash.slice(1);
 if(pages[hash])page=hash;
 // Until Auth identifies a session, only the guest namespace is accessible.
 loadCache();
 void connectAccount();
 try{
  const response=await fetch('/courses.json',{cache:'no-store'});
  if(!response.ok)throw Error('课程目录加载失败');
  const catalog=await response.json();
  if(!Array.isArray(catalog)||catalog.length!==96||new Set(catalog.map(item=>item.id)).size!==96)throw Error('课程ID完整性检查失败');
  courses=catalog;
  render();
 }catch(e){
  $('page').replaceChildren(note(e.message,'bad'),btn('重新加载课程',()=>location.reload()));
 }
}
init();
