export function savedInterview(record,index) {
  const first=record['interviewFirst'+index];
  if (first && typeof first.text==='string') return {label:'首次独立回答',text:first.text};
  if (record['interviewSaved'+index]) {
    return {label:'旧版留存回答（首次原文未单独记录）',text:record['interviewAnswer'+index] || '旧记录未保留作答文字。'};
  }
  const text=record['interviewAnswer'+index];
  if (['review','done'].includes(record.stage) && typeof text==='string' && text.trim()) {
    return {label:'旧版留存文字（提交状态未记录）',text};
  }
  return null;
}

export function captureFirstInterview(record,index,text) {
  if (savedInterview(record,index) || !text.trim()) return {};
  return {
    ['interviewFirst'+index]:{text,submittedAt:new Date().toISOString()},
    ['interviewAnswer'+index]:text,
    ['interviewSaved'+index]:true
  };
}

// Render in both the live interview and the saved chapter record. Retrying
// modifies only the review fields; the original submission stays read-only.
export function renderInterviewReview(root,index,question,read,save,{e,button}) {
  const original=savedInterview(read(),index);
  if (!original) return;
  const key='interviewReview'+index;
  const current=()=>read()[key] || {};
  const update=values=>save({[key]:{...current(),...values}});
  const body=e('div');
  body.dataset.interviewReview=String(index);
  root.append(body);
  function draw() {
    body.replaceChildren();
    const state=current();
    if (state.retrying) {
      body.append(e('p',question.question,'retrieval-copy'));
      const label=e('label','重新独立作答','learn-field');
      const input=e('textarea');
      input.value=state.retryDraft || '';
      input.oninput=()=>update({retryDraft:input.value});
      label.append(input);
      body.append(label,button('保存再次回答',()=>{
        if (!input.value.trim()) {
          input.setCustomValidity('请写下再次回答。');
          input.reportValidity();input.setCustomValidity('');
          return;
        }
        update({latestAnswer:input.value,retriedAt:new Date().toISOString(),retrying:false,retryDraft:''});
        draw();
      }),button('返回对照',()=>{update({retrying:false});draw();}));
      return;
    }
    body.append(e('h4',original.label),e('p',original.text,'retrieval-copy'));
    if (state.latestAnswer) body.append(e('h4','最近一次重答'),e('p',state.latestAnswer,'retrieval-copy'));
    const reference=e('details',null,'retrieval-details');
    reference.append(e('summary','对照回答要点'),e('p',question.answer,'retrieval-copy'));
    const reflection=e('details',null,'retrieval-details');
    reflection.open=Boolean(state.assessment || state.basis || state.retryDraft);
    reflection.append(e('summary','我的自检与修正（可选）'));
    const label=e('label','现在能独立解释吗？','learn-field');
    const select=e('select');
    select.add(new Option('暂不自评',''));
    select.add(new Option('能独立说明','clear'));
    select.add(new Option('还解释不清','unclear'));
    select.value=state.assessment || '';
    label.append(select);
    const note=e('label','修正依据：补上一条条件、推导或反例（可选）','learn-field');
    const basis=e('textarea');
    basis.value=state.basis || '';
    basis.oninput=()=>update({basis:basis.value});
    note.append(basis);
    const retry=button('重新回答这道追问',()=>{
      update({retrying:true});
      draw();
      body.querySelector('textarea')?.focus();
    });
    retry.hidden=select.value!=='unclear' && !state.retryDraft;
    select.onchange=()=>{
      update({assessment:select.value});
      retry.hidden=select.value!=='unclear' && !current().retryDraft;
    };
    reflection.append(label,note,retry);
    body.append(reference,reflection);
  }
  draw();
}
