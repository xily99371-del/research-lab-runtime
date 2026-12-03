import {readTrainingRecord,saveTrainingRecord} from './training-catalog.js';
import {prepareWeeklyQuestion,startWeekly,recordWeeklyAnswer} from './weekly-review.js';

export function renderWeeklyReview(panel,ctx,chapter,{e,button,group}) {
  const read = ()=>readTrainingRecord(ctx.data.progress,chapter).weeklyPractice;
  const stored = read();
  const due = stored && !stored.paused && Date.parse(stored.dueAt)<=Date.now();
  const weekly = due ? prepareWeeklyQuestion(chapter.id,stored) : stored;
  if (weekly!==stored) saveTrainingRecord(ctx,chapter,{weeklyPractice:weekly});
  const attempts = Object.values(weekly?.attempts || {}).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
  const details = e('details',null,'retrieval-details weekly-review');
  details.dataset.weekly = chapter.id;
  details.open = Boolean(due || history.state?.weeklySettings===chapter.id);
  const label = !weekly ? '开启跨周复习' : weekly.paused ? '跨周复习已暂停' : due ?
    '跨周复习已到期 · 第 '+weekly.round+' 轮' :
    '下次跨周复习 · '+new Date(weekly.dueAt).toLocaleDateString('zh-CN',{month:'long',day:'numeric'});
  details.append(e('summary',label));
  panel.append(details);
  function commit(next) {
    history.replaceState({...history.state,weeklySettings:chapter.id},'');
    saveTrainingRecord(ctx,chapter,{weeklyPractice:next});
    ctx.refresh();
    document.querySelector('.weekly-review summary')?.focus();
  }
  if (due) {
    const question=weekly.question;
    if (attempts.some(attempt=>attempt.round===weekly.round && !attempt.correct)) {
      details.append(e('p','本轮重练沿用上次的知识点，请用这次的数据重新推导。','retrieval-copy'));
    }
    const form = e('form');
    const field = e('label',question.prompt,'learn-field');
    const answer = e('input');
    answer.required = true;
    answer.value = weekly.draft || '';
    answer.oninput = ()=>{
      const current = read();
      if (current?.question?.prompt===question.prompt && !current.paused && current.dueAt===weekly.dueAt) {
        saveTrainingRecord(ctx,chapter,{weeklyPractice:{...current,draft:answer.value}});
      }
    };
    field.append(answer);
    const submit = e('button','核对跨周变式','primary');
    submit.type = 'submit';
    form.append(field,submit);
    form.onsubmit = event=>{
      event.preventDefault();
      const current = read();
      if (!answer.value.trim()) {answer.focus();return;}
      if (!current || current.question?.prompt!==question.prompt || current.dueAt!==weekly.dueAt) {ctx.refresh();return;}
      commit(recordWeeklyAnswer(current,answer.value,crypto.randomUUID()));
    };
    details.append(form);
  } else if (attempts[0] && weekly && !weekly.paused) {
    details.append(e('p',(attempts[0].correct?'上次核对正确。':'上次答案需要修正，已安排次日换数据再练。')+attempts[0].explanation,'retrieval-copy'));
  } else {
    details.append(e('p','每周换一道变式。答错的题安排在次日重练。','retrieval-copy'));
  }
  if (due && attempts.length) details.append(e('p','提交本次作答后可查看历次答案与解析。','muted'));
  if (!due && attempts.length) {
    const log = e('details',null,'retrieval-details');
    log.append(e('summary','查看跨周作答记录（'+attempts.length+'）'));
    for (const attempt of attempts) {
      const when = new Date(attempt.at).toLocaleDateString('zh-CN',{year:'numeric',month:'numeric',day:'numeric'});
      log.append(group('weekly-attempt',e('strong',when+' · 第 '+attempt.round+' 轮 · '+(attempt.correct?'核对正确':'当次未通过')),
        e('p',attempt.prompt),e('p','我的答案：'+attempt.answer+'　参考答案：'+attempt.expected),e('p',attempt.explanation)));
    }
    details.append(log);
  }
  const previousDraft=weekly?.previousDraft;
  if (previousDraft) {
    const prior=e('details',null,'retrieval-details');
    prior.append(e('summary','查看旧题未提交的草稿'),e('p',previousDraft.prompt),e('p',previousDraft.answer));
    details.append(prior);
  }
  const toggle = !weekly || weekly.paused ?
    button(weekly?'恢复每周安排':'安排一周后复习',()=>commit(startWeekly(read()))) :
    button('暂停每周安排',()=>commit({...read(),paused:true,dueAt:null}));
  details.append(toggle);
}
