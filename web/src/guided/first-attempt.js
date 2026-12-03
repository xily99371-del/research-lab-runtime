// These snapshots are made only by explicit submission. Keeping the original
// source independent of record.code also preserves it across a stale-device merge.
export function firstDiagnosisPatch(record,diagnostic,id) {
  if (record.firstDiagnosis) return {};
  const answer=diagnostic.options.find(option=>option.id===id);
  if (!answer) return {};
  return {firstDiagnosis:{
    id,prompt:diagnostic.prompt,answer:answer.label,matched:id===diagnostic.passId,
    at:new Date().toISOString()
  }};
}

export function firstCodePatch(record,text) {
  if (record.firstCode || !text.trim()) return {};
  return {firstCode:{text,at:new Date().toISOString()}};
}

function previousReviews(record) {
  if (record.reviewChecks) return record.reviewChecks;
  return record.reviewCheck ? {legacy:{...record.reviewCheck,legacy:true}} : {};
}

export function nextDayReviewPatch(record,question,answer,correct,id,at=new Date().toISOString()) {
  const hints=record.reviewHint || {};
  const attempt={
    answer,correct,at,attempts:(record.reviewCheck?.attempts || 0)+1,
    prompt:question.prompt,hint:question.hint,
    hintBefore:{manual:Boolean(hints.manual),automatic:Boolean(hints.automatic),priorUnknown:record.reviewTracking!==true},
    hintShownAfter:!correct
  };
  const patch={reviewCheck:{answer,correct,at,attempts:attempt.attempts},reviewChecks:{...previousReviews(record),[id]:attempt}};
  if (!correct && !hints.automatic) patch.reviewHint={...hints,automatic:at};
  return patch;
}

export function renderNextDayReviews(panel,record,e) {
  const attempts=Object.values(previousReviews(record)).sort((a,b)=>
    (a.attempts || 0)-(b.attempts || 0) || (a.at || '').localeCompare(b.at || ''));
  if (!attempts.length) return;
  const details=e('details',null,'retrieval-details');
  details.append(e('summary','查看次日复测作答记录（'+attempts.length+'）'));
  for (const attempt of attempts) {
    const title=attempt.legacy?'旧版最近留存的核对':(record.reviewTracking?'':'启用记录后 · ')+
      (attempt.attempts===1?'首次核对':'第 '+attempt.attempts+' 次核对');
    details.append(e('h4',title+' · '+(attempt.correct?'正确':'需修正')));
    if (Number.isFinite(Date.parse(attempt.at))) {
      const time=e('time',new Date(attempt.at).toLocaleString('zh-CN'),'muted');
      time.dateTime=attempt.at;
      details.append(time);
    }
    if (attempt.prompt) details.append(e('p',attempt.prompt,'retrieval-copy'));
    details.append(e('p','我的答案：'+(attempt.answer ?? '旧记录未保存原文'),'retrieval-copy'));
    const before=attempt.hintBefore || {priorUnknown:true};
    const facts=[];
    if (before.manual) facts.push('曾主动展开提示');
    if (before.automatic) facts.push('曾收到答错后的自动提示');
    if (before.priorUnknown) facts.push('旧版的提示使用情况未知');
    details.append(e('p','核对前：'+(facts.join('，') || '尚未展示本题提示')+'。','retrieval-copy'));
    if (attempt.hintShownAfter) details.append(e('p','此次答错后，页面自动给出提示。'));
    if (attempt.hint && (before.manual || before.automatic || attempt.hintShownAfter)) {
      details.append(e('p','显示的提示：'+attempt.hint,'retrieval-copy'));
    }
  }
  panel.append(details);
}

export function renderFirstAttempts(panel,chapter,record,e) {
  const details=e('details',null,'retrieval-details');
  details.append(e('summary','查看首次诊断、手写初稿与当前版本'));
  details.addEventListener('toggle',()=>{
    if (!details.open || details.childElementCount>1) return;
    const heading=text=>details.append(e('h4',text));
    const line=text=>details.append(e('p',text,'retrieval-copy'));
    const source=text=>details.append(e('pre',text,'retrieval-code'));
    function time(at) {
      if (!Number.isFinite(Date.parse(at))) return;
      const stamp=e('time',new Date(at).toLocaleString('zh-CN'),'muted');
      stamp.dateTime=at;
      details.append(stamp);
    }
    const qualifier=record.evidenceFromStart?'':'启用留存后';
    heading(qualifier+'首次诊断');
    const first=record.firstDiagnosis;
    if (first) {
      time(first.at);
      line(first.prompt);
      line(first.answer+'（'+(first.matched?'答对':'建议补练')+'）');
    } else line('这份记录未单独留存首次诊断。');
    const latest=chapter.diagnostic.options.find(option=>option.id===record.diagnosis);
    line('最近核对的选择：'+(latest?.label || record.diagnosis || '无记录'));
    heading(qualifier+'首次准备验证的代码');
    if (record.firstCode) {time(record.firstCode.at);source(record.firstCode.text);}
    else line('这份记录未单独留存首次准备验证的代码。');
    heading('当前代码');
    if (record.firstCode && record.code===record.firstCode.text) line('与上方留存的初稿一致。');
    else if (record.code) source(record.code);
    else line('无当前代码记录。');
  });
  panel.append(details);
}
