import {projectDownload} from './project-download.js';
import {checkRetrievalAnswer} from './retrieval-practice.js';
import {renderProjectTransfer} from './project-transfer.js';
import {savedInterview,captureFirstInterview,renderInterviewReview} from './interview-review.js';
import {firstDiagnosisPatch,firstCodePatch,renderFirstAttempts,nextDayReviewPatch,renderNextDayReviews} from './first-attempt.js';
import {assertWorkspaceFits} from '../state.js';
import {startWeekly,reviewDueAt,reviewDateAfter} from './weekly-review.js';
import {renderWeeklyReview} from './weekly-review-view.js';
import {TRAINING_CHAPTERS,readTrainingRecord,saveTrainingRecord,reviewIsDue,suggestedChapter} from './training-catalog.js';

const stageNames = {
  diagnostic: '起点诊断', remedy: '补一道基础题', coding: '独立手写',
  result: '本地验证', interview: '面试追问', review: '次日复习', done: '训练记录'
};

function focusHeading() {
  const heading = document.getElementById('retrieval-heading');
  heading?.focus({preventScroll:true});
  heading?.scrollIntoView({block:'nearest'});
}

// The history entry holds only navigation. Guest and account workspaces hold evidence.
export function openTrainingChapter(ctx,id,stepId=null,mockReviewReturn=null) {
  const chapter = TRAINING_CHAPTERS.find(item=>item.id===id);
  if (!chapter) return;
  if (location.hash && location.hash!=='#dashboard') ctx.navigate('dashboard');
  history.replaceState({...history.state,trainingChapter:id,weeklySettings:null,trainingFocusStep:stepId,
    mockReviewReturn,retrievalOpen:false,projectMockOpen:false},'');
  const record=readTrainingRecord(ctx.data.progress,chapter);
  if (!record.stage) {
    saveTrainingRecord(ctx,chapter,{stage:'diagnostic',evidenceFromStart:Object.keys(record).length===0});
  }
  ctx.refresh();
  focusHeading();
}

function closePanel(ctx) {
  history.replaceState({...history.state,trainingChapter:null,weeklySettings:null,trainingFocusStep:null,
    mockReviewReturn:null,retrievalOpen:false,trainingSelection:null},'');
  ctx.refresh();
  document.getElementById('retrieval-start')?.focus();
}

function stateLabel(record) {
  if (reviewIsDue(record)) return record.stage==='done'?'跨周复习已到期':'复习已到期';
  if (record.stage==='review') return '待次日复习';
  if (record.stage==='done') return record.weeklyPractice?.dueAt ? '待跨周复习' : '已完成复测';
  return stageNames[record.stage] || '未开始';
}

export function renderRetrievalEntry(root,ctx,helpers) {
  const {e,group,button} = helpers;
  const currentId = history.state?.trainingChapter ||
    (history.state?.retrievalOpen ? TRAINING_CHAPTERS[0].id : null);
  const current = TRAINING_CHAPTERS.find(item=>item.id===currentId);
  if (current) {
    renderSession(root,ctx,helpers,current,readTrainingRecord(ctx.data.progress,current));
    return true;
  }
  let chapter = suggestedChapter(ctx.data.progress);
  const hero = group('learn-hero retrieval-entry');
  const pickerLabel = e('label','项目训练单元','training-picker');
  const picker = e('select');
  picker.id = 'training-chapter';
  for (const item of TRAINING_CHAPTERS) {
    const entry = readTrainingRecord(ctx.data.progress,item);
    const option = e('option',item.subject+' · '+stateLabel(entry));
    option.value = item.id;
    picker.append(option);
  }
  picker.value = chapter.id;
  pickerLabel.append(picker);
  const title = e('h2');
  const goal = e('p');
  const action = button('',()=>openTrainingChapter(ctx,chapter.id),'primary');
  action.id = 'retrieval-start';
  const next = e('span');
  function displayChoice() {
    const record = readTrainingRecord(ctx.data.progress,chapter);
    const due = reviewIsDue(record);
    const dueDate = reviewDueAt(record);
    action.textContent = due ? (record.stage==='done'?'开始跨周复习':'开始今日复习') : record.stage==='done' ?
      '查看训练记录' : record.stage==='review' ? '查看本次记录' : record.stage ? '继续训练' : '开始起点诊断';
    next.textContent = due ? '回到本章完成到期复测' : dueDate ?
      '下次复习 · '+new Date(dueDate).toLocaleDateString('zh-CN',{month:'long',day:'numeric'}) :
      record.stage ? stateLabel(record) : '从一道判断题开始';
    title.textContent = chapter.title;
    goal.textContent = chapter.goal;
  }
  // A selection previews this visit's topic; a fresh visit reprioritizes newly due reviews.
  picker.onchange = () => {
    chapter = TRAINING_CHAPTERS.find(item=>item.id===picker.value);
    displayChoice();
  };
  displayChoice();
  hero.append(pickerLabel,title,goal,group('retrieval-entry-actions',action,next));
  root.append(hero);
  return false;
}

function renderSession(root,ctx,helpers,chapter,record) {
  const {e,group,button} = helpers;
  const language = chapter.language==='cpp' ? 'C++17' : 'Python';
  const read = ()=>readTrainingRecord(ctx.data.progress,chapter);
  const save = values=>saveTrainingRecord(ctx,chapter,values);
  const stage = Object.hasOwn(stageNames,record.stage) ? record.stage : 'diagnostic';
  const panel = e('section',null,'retrieval-session');
  panel.dataset.retrievalStage = stage;
  panel.dataset.trainingChapter = chapter.id;
  const back = button('← 学习驾驶舱',()=>closePanel(ctx),'retrieval-back');
  const heading = e('h2',stage==='done' && reviewIsDue(record) ? '跨周复习' : stageNames[stage]);
  heading.id = 'retrieval-heading';
  heading.tabIndex = -1;
  panel.setAttribute('aria-labelledby',heading.id);
  panel.append(group('retrieval-top',back,e('span',chapter.subject)),heading);
  root.append(panel);

  function advance(next,values={}) {
    save({...values,stage:next});
    ctx.refresh();
    focusHeading();
  }
  function paragraph(text) { return e('p',text,'retrieval-copy'); }
  function actions(...children) { panel.append(group('retrieval-actions',...children)); }
  function more(label,body,code=false) {
    const details = e('details',null,'retrieval-details');
    details.append(e('summary',label), code ? e('pre',body,'retrieval-code') : paragraph(body));
    panel.append(details);
    return details;
  }
  function configureCheck(form,step) {
    const previous = readTrainingRecord(ctx.data.progress,chapter).followUpChecks?.[step.id];
    const label = e('label',step.check.prompt,'learn-field');
    const answer = e('input');
    answer.required = true;
    label.append(answer);
    const submit = e('button','核对这道题');
    submit.type = 'submit';
    const result = e('p',previous?'此题已复练 '+previous.attempts+' 次。':'','retrieval-copy');
    result.setAttribute('role','status');
    form.replaceChildren(label,submit,result);
    form.onsubmit = event => {
      event.preventDefault();
      const checks = readTrainingRecord(ctx.data.progress,chapter).followUpChecks || {};
      const correct = checkRetrievalAnswer(answer.value,step.check.expected);
      save({followUpChecks:{...checks,[step.id]:{answer:answer.value,correct,
        attempts:(checks[step.id]?.attempts || 0)+1,at:new Date().toISOString()}}});
      result.textContent = correct ? '核对正确。'+step.check.explanation : '再试一次。'+step.check.hint;
    };
  }
  function savedWork() {
    renderFirstAttempts(panel,chapter,record,e);
    renderNextDayReviews(panel,record,e);
    more('我的本地运行记录',record.runOutput || '',true);
    for (const [i,item] of chapter.interview.entries()) {
      if (!savedInterview(record,i)) continue;
      const saved=e('details',null,'retrieval-details');
      saved.append(e('summary',item.question));
      renderInterviewReview(saved,i,item,read,save,helpers);
      panel.append(saved);
    }
    if (chapter.extension) more(chapter.extension.question,chapter.extension.guidance);
    const practice = e('details',null,'retrieval-details');
    practice.append(e('summary','再练一个基础点'));
    const chooser = e('label','选择基础点','learn-field');
    const select = e('select');
    chapter.steps.forEach(step=>select.add(new Option(step.title,step.id)));
    chooser.append(select);
    const form = e('form');
    function showCheck() {
      const step = chapter.steps.find(item=>item.id===select.value);
      configureCheck(form,step);
    }
    select.onchange = showCheck;
    showCheck();
    practice.append(chooser,form);
    panel.append(practice);
    renderProjectTransfer(panel,ctx,chapter,helpers);
  }
  function input(label,key,multiline=false) {
    const wrap = e('label',label,'learn-field');
    const control = e(multiline?'textarea':'input');
    control.value = record[key] || '';
    control.required = true;
    control.addEventListener('input',()=>save({[key]:control.value}));
    wrap.append(control);
    panel.append(wrap);
    return control;
  }
  function filled(control) {
    if (control.value.trim()) return true;
    control.focus();
    ctx.notify('先写下你的回答，再继续。');
    return false;
  }
  function feedback() {
    const status = e('p','','retrieval-feedback');
    status.setAttribute('role','status');
    panel.append(status);
    return status;
  }
  function markAttempt(key,actual,correct) {
    const previous = readTrainingRecord(ctx.data.progress,chapter)[key] || {};
    return {answer:actual,correct,attempts:(previous.attempts || 0)+1,at:new Date().toISOString()};
  }

  const focusStep = chapter.steps.find(item=>item.id===history.state?.trainingFocusStep);
  if (focusStep) {
    panel.dataset.retrievalStage = 'follow-up';
    heading.textContent = focusStep.title;
    panel.append(paragraph(focusStep.concept));
    const form = e('form');
    configureCheck(form,focusStep);
    panel.append(form);
    const returnToMock=helpers.mockReviewReturnAction();
    actions(button('继续本单元',()=>openTrainingChapter(ctx,chapter.id)),
      returnToMock ? button('返回本次模拟复盘',returnToMock) : null);
    return;
  }

  if (stage === 'diagnostic') {
    const diagnostic = chapter.diagnostic;
    const form = e('form');
    const options = e('fieldset',null,'retrieval-options');
    options.append(e('legend',diagnostic.prompt));
    for (const item of diagnostic.options) {
      const choice = e('input');
      choice.type = 'radio';
      choice.name = 'retrieval-diagnostic';
      choice.value = item.id;
      choice.required = true;
      choice.checked = record.choice === item.id;
      const label = e('label');
      label.append(choice,e('span',item.label));
      options.append(label);
      choice.onchange = () => {
        save({stage,choice:item.id,diagnosis:null});
        result.replaceChildren();
      };
    }
    const check = e('button','核对起点','primary');
    check.type = 'submit';
    const result = e('div',null,'retrieval-diagnosis');
    function showDiagnosis(id) {
      const item = diagnostic.options.find(x=>x.id===id);
      if (!item) return;
      const passed = id === diagnostic.passId;
      const go = button(passed ? '开始空白手写' : '补这一步',()=>passed ?
        advance('coding') : advance('remedy',{remedyId:item.startStepId,walkthrough:id==='start',remedyAnswer:'',remedyCheck:null}), 'primary');
      const row = group('retrieval-actions',go);
      if (!passed) row.append(button('直接尝试手写',()=>advance('coding',{skippedRemedy:true})));
      const message = paragraph(diagnostic.feedback[id]);
      message.setAttribute('role','status');
      result.replaceChildren(message,row);
    }
    form.append(options,check);
    form.onsubmit = event => {
      event.preventDefault();
      const id = new FormData(form).get('retrieval-diagnostic');
      if (!id) return;
      save({...firstDiagnosisPatch(read(),diagnostic,id),stage,diagnosis:id,choice:id});
      showDiagnosis(id);
    };
    panel.append(form,result);
    if (record.diagnosis) showDiagnosis(record.diagnosis);
    return;
  }

  if (stage === 'remedy') {
    const step = chapter.steps.find(x=>x.id===record.remedyId) || chapter.steps[0];
    const nextStep = record.walkthrough && chapter.steps[chapter.steps.indexOf(step)+1];
    panel.append(e('h3',step.title),paragraph(step.concept));
    more('看一个手算例子',step.worked.prompt+'\n\n'+step.worked.solution);
    if (step.source) {
      const source = e('a',step.source.label,'retrieval-source');
      source.href = step.source.url;
      source.target = '_blank';
      source.rel = 'noopener noreferrer';
      panel.append(source);
    }
    const answer = input(step.check.prompt,'remedyAnswer');
    more('需要一点提示',step.check.hint);
    const status = feedback();
    if (record.remedyCheck && !record.remedyCheck.correct) status.textContent = step.check.hint;
    const submit = () => {
      if (!filled(answer)) return;
      const correct = checkRetrievalAnswer(answer.value,step.check.expected);
      const attempt = markAttempt('remedyCheck',answer.value,correct);
      if (correct) {
        const checks = {...record.remedyChecks,[step.id]:attempt};
        if (nextStep) advance('remedy',{remedyChecks:checks,remedyId:nextStep.id,remedyAnswer:'',remedyCheck:null});
        else advance('coding',{remedyChecks:checks,remedyCheck:attempt});
        ctx.notify(step.check.explanation);
      }
      else {
        save({remedyCheck:attempt});
        status.textContent = '再核对一次。'+step.check.hint;
      }
    };
    answer.onkeydown = event => { if (event.key==='Enter' && !event.isComposing) submit(); };
    actions(button(nextStep?'核对并练下一步':'核对并进入手写',submit,'primary'),button('跳过补课，直接手写',
      ()=>advance('coding',{skippedRemedy:true})));
    return;
  }

  if (stage === 'coding') {
    panel.append(paragraph(chapter.coding.prompt));
    more('查看 '+language+' 接口约定',chapter.coding.starter,true);
    const editor = input('在空白处写下你的 '+language+' 实现','code',true);
    editor.classList.add('retrieval-editor');
    editor.spellcheck = false;
    actions(button('写好了，准备验证',()=>{
      if (filled(editor)) advance('result',{...firstCodePatch(read(),editor.value),code:editor.value});
    },'primary'),
      button('回到手算练习',()=>advance('remedy',{remedyId:chapter.steps[0].id,walkthrough:true,remedyAnswer:'',remedyCheck:null})));
    return;
  }

  if (stage === 'result') {
    if (record.firstCode) {
      try { assertWorkspaceFits(ctx.data); }
      catch (error) {
        panel.append(e('p',error.message+' 可在“账户与数据”导出含初稿的完整文件。重新导入时，文件里的工作区仍须符合上述容量限制。','notice warn'));
      }
    }
    panel.append(paragraph('下载 '+chapter.filename+'，里面有你写的代码和本章公开测试。在文件所在目录执行下面的命令。'));
    panel.append(button('下载实现和测试',()=>{
      const script = projectDownload(chapter,record.code || '');
      const url = URL.createObjectURL(new Blob([script],{type:'text/plain;charset=utf-8'}));
      const link = e('a');
      link.href = url;
      link.download = chapter.filename;
      panel.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }));
    panel.append(e('pre',chapter.coding.command,'retrieval-code'));
    more('查看我的代码',record.code || '',true);
    more('展开公开测试',chapter.coding.tests,true);
    const actual = input('粘贴终端输出','runOutput',true);
    const status = feedback();
    actions(button('记录输出，进入面试',()=>{
      if (!filled(actual)) return;
      if (actual.value.trim() !== chapter.coding.expected.trim()) {
        status.textContent = '输出与公开测试的预期不一致。请检查报错和断言，再运行一次。';
        return;
      }
      advance('interview',{localCheckedAt:new Date().toISOString()});
    },'primary'),button('返回修改实现',()=>advance('coding')));
    panel.append(e('p','这里保存你在本机运行的输出。在线提交记录单独计算。','muted'));
    return;
  }

  if (stage === 'interview') {
    const index = Math.min(Math.max(Number(record.interviewIndex)||0,0),chapter.interview.length-1);
    const question = chapter.interview[index];
    const key = 'interviewAnswer'+index;
    panel.append(e('p',`追问 ${index+1} / ${chapter.interview.length}`,'retrieval-meta'));
    const show = () => {
      panel.append(paragraph(question.question));
      renderInterviewReview(panel,index,question,read,save,helpers);
      actions(button(index+1<chapter.interview.length ? '下一道追问' : '安排次日复习',() => {
        if (index+1<chapter.interview.length) advance('interview',{interviewIndex:index+1});
        else advance('review',{reviewDue:reviewDateAfter(1),reviewTracking:true,interviewCompletedAt:new Date().toISOString()});
      },'primary'));
    };
    if (savedInterview(record,index)) show();
    else {
      const answer = input(question.question,key,true);
      actions(button('保存回答，对照要点',()=>{
        if (!filled(answer)) return;
        save(captureFirstInterview(read(),index,answer.value));
        ctx.refresh();
        focusHeading();
      },'primary'));
    }
    return;
  }

  if (stage === 'review') {
    const due = Date.parse(record.reviewDue);
    if (Number.isFinite(due) && Date.now()<due) {
      const when = new Date(due).toLocaleDateString('zh-CN',{month:'long',day:'numeric'});
      panel.append(e('h3','今天的训练已记录'),paragraph(when+' 回到这里，用新样例独立完成一次复测。'));
      savedWork();
      actions(button('返回学习驾驶舱',()=>closePanel(ctx),'primary'));
      return;
    }
    const answer = input(chapter.review.prompt,'reviewAnswer');
    const hint=more('需要一点提示',chapter.review.hint);
    function noteHint(kind) {
      const hints=read().reviewHint || {};
      if (!hints[kind]) save({reviewHint:{...hints,[kind]:new Date().toISOString()}});
    }
    hint.ontoggle=()=>{if (hint.open) noteHint('manual');};
    const status = feedback();
    if (record.reviewCheck?.correct===false) {
      status.textContent = chapter.review.hint;
      noteHint('automatic');
    }
    const evidence=e('div');
    const showEvidence=()=>{
      evidence.replaceChildren();
      renderNextDayReviews(evidence,read(),e);
    };
    actions(button('核对复习结果',()=>{
      if (!filled(answer)) return;
      if (hint.open) noteHint('manual');
      const correct = checkRetrievalAnswer(answer.value,chapter.review.expected);
      const patch=nextDayReviewPatch(read(),chapter.review,answer.value,correct,crypto.randomUUID());
      if (correct) advance('done',{...patch,weeklyPractice:startWeekly()});
      else {
        save(patch);
        status.textContent = '结果还需核对。'+chapter.review.hint;
        showEvidence();
      }
    },'primary'));
    panel.append(evidence);
    showEvidence();
    return;
  }

  renderWeeklyReview(panel,ctx,chapter,helpers);
  panel.append(e('h3','次日变式已核对'),paragraph(chapter.review.explanation));
  savedWork();
  const nextTitle = chapter.id==='visual-place-retrieval' ? '局部匹配与几何验证' :
    ctx.courses.find(course=>course.id===chapter.nextCourse)?.title || chapter.nextCourse;
  actions(button('继续学习'+nextTitle,()=>helpers.openCourse(chapter.nextCourse),'primary'),
    button('返回学习驾驶舱',()=>closePanel(ctx)));
}
