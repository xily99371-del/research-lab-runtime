import {MOCK_FORMS,buildAttempt,finishAttempt,gradeNumbers,makeMockPrompts,mockDownload,
  mockHasPassingOutput,mockPaperLabel,mockReflectionTarget,resolveMockPaper} from './mock-exams.js';
import {TRAINING_CHAPTERS} from './training-catalog.js';
import './mock.css';

function listAttempts(ctx) {
  return Object.values(ctx.data.progress.__mockPractice__?.attempts || {})
    .filter(a => a?.id && MOCK_FORMS.some(f=>f.id===a.formId))
    .sort((a,b)=>b.startedAt-a.startedAt);
}

function showMock(ctx, id) {
  history.replaceState({...history.state,projectMockOpen:id,trainingChapter:null,trainingFocusStep:null,
    mockReviewReturn:null,retrievalOpen:false}, '');
  ctx.refresh();
  const focusTarget = id ? '.mock-session h2' : '.mock-entry button';
  document.querySelector(focusTarget)?.focus();
}

export function openMockHistory(ctx) {
  showMock(ctx,'history');
}

export function mockReviewReturnAction(ctx) {
  const id=history.state?.mockReviewReturn;
  if (id && listAttempts(ctx).some(attempt=>attempt.id===id && attempt.finishedAt && resolveMockPaper(attempt))) {
    return ()=>showMock(ctx,id);
  }
}

function dateLabel(time) {
  return new Date(time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
}

export function renderMockEntry(root,ctx,{e,group,button}) {
  const active = listAttempts(ctx).find(attempt=>!attempt.finishedAt && Date.now()<attempt.deadline && resolveMockPaper(attempt));
  if (active) {
    const form = MOCK_FORMS.find(form=>form.id===active.formId);
    const deadline = new Date(active.deadline).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
    const resume = button('继续本次模拟',()=>showMock(ctx,active.id),'primary');
    root.prepend(group('mock-entry',group('',e('h3',form.title+' · '+mockPaperLabel(active.paperVersion)),
      e('p','本次作答截止 '+deadline)),resume));
    return;
  }
  root.append(group('mock-entry',group('',e('h3','跨方向限时模拟'),e('p','一道独立编程、两道手算和两轮项目追问。')),
    button('进入限时模拟',()=>showMock(ctx,'menu'))));
}

export function renderMockSession(root,ctx,helpers) {
  const selected = history.state?.projectMockOpen;
  if (!selected) return false;
  const {e,group,button,openChapter} = helpers;
  const section = e('section',null,'mock-session');
  root.append(section);
  section.append(button('← 学习驾驶舱',()=>showMock(ctx,false)));
  const historyList = listAttempts(ctx);
  const attempt = historyList.find(a=>a.id===selected);
  const heading = e('h2',attempt ? MOCK_FORMS.find(f=>f.id===attempt.formId).title : '跨方向限时模拟');
  heading.tabIndex=-1;
  section.append(heading);
  const field = (label,control) => {const wrap=e('label',label,'learn-field');wrap.append(control);return wrap;};
  const details = (summary,...children) => {const d=e('details',null,'learn-details');d.append(e('summary',summary),...children);return d;};

  if (!attempt) {
    section.append(e('p','先选一套题。计时从开始作答起算，刷新或切换页面后继续计时。交卷后可查看每项证据和对应的补练入口。'));
    const formSelect=e('select');
    for (const form of MOCK_FORMS) formSelect.add(new Option(form.title,form.id));
    if (historyList[0]) formSelect.selectedIndex=(MOCK_FORMS.findIndex(f=>f.id===historyList[0].formId)+1)%MOCK_FORMS.length;
    const intro=e('p','', 'muted');
    function selectedPaper() {
      const form=MOCK_FORMS[formSelect.selectedIndex];
      const previous=historyList.filter(attempt=>attempt.formId===form.id);
      const latest=previous.find(attempt=>resolveMockPaper(attempt));
      const version=latest && latest.paperVersion!=='transfer-v1' ? 'transfer-v1' : 'original-v1';
      return {form,version,number:previous.length};
    }
    const updateIntro=()=>{
      const {form,version}=selectedPaper();
      const paper=resolveMockPaper({formId:form.id,paperVersion:version});
      intro.textContent=mockPaperLabel(version)+' · '+paper.brief;
    };
    formSelect.onchange=updateIntro;
    updateIntro();
    const duration=e('select');
    for (const minutes of [20,45,60]) duration.add(new Option(minutes+' 分钟',String(minutes)));
    duration.value='45';
    const begin=button('开始计时作答',()=>{
      const {form,version,number}=selectedPaper();
      const next=buildAttempt(form,number,Number(duration.value),Date.now(),version);
      const practice=ctx.data.progress.__mockPractice__ ||= {};
      const records=practice.attempts ||= {};
      records[next.id]=next;
      ctx.changed();
      showMock(ctx,next.id);
    },'primary');
    section.append(group('mock-settings',field('试卷',formSelect),field('时长',duration)),intro,begin);
    if (historyList.length) {
      const rows=historyList.map(a=>{
        const form=MOCK_FORMS.find(f=>f.id===a.formId);
        const state=a.finishedAt||Date.now()>=a.deadline?'查看复盘':'继续作答';
        return button([dateLabel(a.startedAt),form.title,mockPaperLabel(a.paperVersion),state].join(' · '),()=>showMock(ctx,a.id));
      });
      const past=details('我的模拟记录（'+rows.length+'）',group('mock-history',...rows));
      past.open=selected==='history';
      section.append(past);
    }
    return true;
  }

  const form=resolveMockPaper(attempt);
  if (!form) {
    section.append(e('p','当前应用无法打开这份试卷版本。可在账户与数据中导出作答备份。'));
    return true;
  }
  section.append(e('p',mockPaperLabel(attempt.paperVersion),'muted'));
  if (!attempt.finishedAt && Date.now()>=attempt.deadline) {
    finishAttempt(attempt);ctx.changed();
  }
  function feedbackLink(chapterId,stepId) {
    const chapter=TRAINING_CHAPTERS.find(c=>c.id===chapterId);
    const step = chapter.steps.find(item=>item.id===stepId);
    return button('补练 · '+(step?.title || chapter.subject),()=>openChapter(chapterId,stepId,attempt.id));
  }
  if (attempt.finishedAt) {
    const scores=gradeNumbers(attempt);
    const minutes=Math.ceil((attempt.finishedAt-attempt.startedAt)/60000);
    section.append(e('p',dateLabel(attempt.startedAt)+' 开始 · '+(attempt.timedOut?'时间到，已收卷':'已交卷')+' · 用时 '+minutes+' 分钟'));
    section.append(e('h3','手算核对 · '+scores.filter(x=>x.correct).length+' / '+scores.length));
    for (const [i,item] of scores.entries()) {
      const body=[e('p',item.prompt),e('p','你的答案：'+(attempt.answers[i]?.trim()||'未填写')+'　参考值：'+item.expected),e('p',item.reason)];
      if (!item.correct) body.push(feedbackLink(item.chapter,item.step));
      section.append(details('第 '+(i+1)+' 题 · '+(item.correct?'正确':'待补练'),...body));
    }
    section.append(e('h3','编程与口试复盘'));
    const hasSource=Boolean(attempt.code.trim());
    const outputMatches=mockHasPassingOutput(attempt);
    section.append(details(hasSource?'查看实现与本人记录的测试输出':'未提交实现',e('pre',attempt.code || '未填写','mock-code'),e('p','记录的终端输出：'+(attempt.output.trim()||'未填写'))));
    section.append(e('p',outputMatches?'已记录本机公开测试输出 OK。':'公开测试缺少通过记录。'));
    if (!outputMatches) section.append(feedbackLink(...form.reviewTargets.coding));
    section.append(details('第一轮口试 · 回答与核对要点',e('p',form.oral),e('p',attempt.oral.trim()||'未回答'),e('p',form.rubric)));
    section.append(details('第二轮口试 · 项目迁移',e('p',form.transfer),e('p',attempt.transfer.trim()||'未回答'),e('p',form.transferRubric)));
    const select=e('select');
    for(const [id,label] of [['','选择一项'],['contract','没有读准输入或指标'],['coding','实现或边界处理卡住'],['reason','能做出来，解释不清'],['transfer','换个场景就卡住'],['solid','可以独立完成并说明边界']]) select.add(new Option(label,id));
    select.value=attempt.reflection||'';
    const follow=group('mock-actions');
    function reflect() {
      follow.replaceChildren();
      if (!select.value) return;
      const target=mockReflectionTarget(attempt,form,scores);
      follow.append(target ? feedbackLink(...target) : e('p','下次用另一套模拟检查迁移。'));
    }
    select.onchange=()=>{
      attempt.reflection=select.value;
      attempt.reflectionAt=new Date().toISOString();
      ctx.changed();
      reflect();
    };
    reflect();
    section.append(field('这次最需要补哪一环？',select),follow,button('返回试卷与历史',()=>showMock(ctx,'menu')));
    return true;
  }

  const timer=e('strong','','mock-time');
  const endTime=new Date(attempt.deadline).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
  section.append(group('mock-clock',timer,e('span','截止 '+endTime)));
  function stillOpen() {
    if (Date.now()<attempt.deadline && !attempt.finishedAt) return true;
    finishAttempt(attempt);ctx.changed();ctx.refresh();return false;
  }
  function tick() {
    const seconds=Math.max(0,Math.ceil((attempt.deadline-Date.now())/1000));
    timer.textContent='剩余 '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
  }
  tick();
  const interval=setInterval(()=>{
    if (!section.isConnected) {clearInterval(interval);return;}
    if (stillOpen()) tick(); else clearInterval(interval);
  },1000);
  function answerBox(label,object,key,multi=false) {
    const control=e(multi?'textarea':'input');
    control.value=object[key]||'';
    control.oninput=()=>{if(stillOpen()){object[key]=control.value;ctx.changed();}};
    return field(label,control);
  }

  section.append(e('h3','独立编程'));
  for (const paragraph of form.task.split('\n\n')) section.append(e('p',paragraph));
  section.append(details('看一组输入与输出',e('p',form.example)),e('pre',form.signature,'mock-code'));
  const editor=answerBox('写下实现',attempt,'code',true);
  editor.querySelector('textarea').className='mock-editor';
  const download=button('下载实现和公开测试',()=>{
    if (!stillOpen()) return;
    const url=URL.createObjectURL(new Blob([mockDownload(form,attempt.code)],{type:'text/plain;charset=utf-8'}));
    const link=e('a');link.href=url;link.download=form.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  const command=form.filename.endsWith('.cpp')?'c++ -std=c++17 '+form.filename+' -o exam && ./exam':'python3 '+form.filename;
  section.append(editor,details('接口与公开测试',e('pre',form.checks,'mock-code')),download,e('pre',command,'mock-code'),answerBox('记录本机终端输出',attempt,'output'));
  section.append(e('h3','手算与推导'));
  for(const [index,item] of makeMockPrompts(form.id,attempt.variant).entries()) section.append(answerBox(item.prompt,attempt.answers,index));
  section.append(e('h3','项目口试'),e('p','先用自己的话讲一遍，再记录关键推理。交卷后可以对照要点。'),answerBox(form.oral,attempt,'oral',true),answerBox(form.transfer,attempt,'transfer',true));
  const confirm=group('mock-actions');
  const finish=button('准备交卷',()=>{
    confirm.replaceChildren(e('p','交卷后将保留目前所有作答。'),button('确认交卷并复盘',()=>{
      finishAttempt(attempt);ctx.changed();ctx.refresh();
    },'primary'),button('继续检查',()=>confirm.replaceChildren()));
  },'primary');
  section.append(finish,confirm);
  return true;
}
