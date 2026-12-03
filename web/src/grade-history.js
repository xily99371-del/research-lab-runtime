// Reports and submitted source are intentionally absent from every list query.
export const PAGE_SIZE=20;
const columns='id,task_id,language,status,created_at';
const statusLabels={passed:'已通过',failed:'未通过',error:'评测出错',timeout:'已超时',running:'评测中'};
const languages={python:'Python',cpp:'C++17',ros2_python:'ROS 2 Python'};

export function firstGradePage(){
  return {task:'',status:'',cursors:[null],rows:[],hasNext:false,loading:true,error:'',sequence:0};
}

export function queryGrades(client,uid,{task,status,cursors},limit=PAGE_SIZE+1){
  let query=client.from('rl_jobs').select(columns).eq('user_id',uid);
  if(task)query=query.eq('task_id',task);
  if(status)query=query.eq('status',status);
  const cursor=cursors.at(-1);
  if(cursor){
    // Keep the server's full timestamp precision for ties within a millisecond.
    query=query.lte('created_at',cursor.created_at)
      .or('created_at.lt.'+cursor.created_at+',and(created_at.eq.'+cursor.created_at+',id.lt.'+cursor.id+')');
  }
  return query.order('created_at',{ascending:false}).order('id',{ascending:false}).limit(limit);
}

export function applyGradePage(state,reply){
  state.loading=false;
  state.error=reply.error?'历史记录暂时无法读取，请重试。':'';
  state.rows=(reply.data || []).slice(0,PAGE_SIZE);
  state.hasNext=!reply.error && reply.data?.length>PAGE_SIZE;
}

export function gradeRow(job,{el,box,openReport,title},label='打开题目与报告'){
  const button=el('button',label);
  button.type='button';
  const notice=el('span','','muted');
  notice.setAttribute('role','status');
  button.onclick=async()=>{
    button.disabled=true;notice.textContent='正在读取报告…';
    try{await openReport(job,button,notice);}
    finally{button.disabled=false;}
  };
  const row=box('record',el('strong',title(job.task_id)),
    el('p',[statusLabels[job.status] || job.status,languages[job.language] || job.language,
      new Date(job.created_at).toLocaleString('zh-CN')].join(' · ')),button,notice);
  row.dataset.jobId=job.id;
  return row;
}

export function mountGradeHistory(root,state,{el,box,btn,openReport,taskCatalogue,loadCatalogue,browse}){
  const region=el('section');region.id='grade-history';
  region.setAttribute('aria-label','正式评测历史');
  const task=el('input');task.type='search';task.placeholder='题目 ID 或从建议中选择';
  task.setAttribute('list','grade-task-options');task.value=state.task;
  const options=el('datalist');options.id='grade-task-options';
  const status=el('select');
  for(const [value,label] of Object.entries({'':'全部结果',...statusLabels})){
    const option=el('option',label);option.value=value;status.append(option);
  }
  status.value=state.status;
  const field=(name,control)=>{const label=el('label',name,'learn-field');label.append(control);return label;};
  const submit=el('button','筛选记录');submit.type='submit';
  const form=el('form',null,'actions');
  form.append(field('筛选题目',task),options,field('筛选结果',status),submit);
  form.onsubmit=event=>{
    event.preventDefault();
    const value=task.value.trim();
    const match=taskCatalogue()?.find(item=>item.title===value);
    browse(match?.id || value,status.value,[null]);
  };
  const message=el('p','','muted');message.setAttribute('role','status');
  const rows=el('div');
  const prev=btn('上一页',()=>browse(state.task,state.status,state.cursors.slice(0,-1)));
  const next=btn('下一页',()=>{
    const tail=state.rows.at(-1);
    if(tail)browse(state.task,state.status,[...state.cursors,{created_at:tail.created_at,id:tail.id}]);
  });
  const retry=btn('重试读取历史',()=>browse(state.task,state.status,state.cursors));
  region.append(el('h3','正式评测历史'),form,message,retry,rows,box('actions',prev,next));
  root.append(region);

  const title=id=>{
    const task=taskCatalogue()?.find(item=>item.id===id);
    return task?task.title+' · '+id:id;
  };
  function suggestions(){
    const tasks=taskCatalogue() || [...new Set(state.rows.map(job=>job.task_id))].map(id=>({id,title:id}));
    options.replaceChildren(...tasks.map(item=>{
      const option=el('option');option.value=item.id;option.label=item.title;return option;
    }));
  }
  task.addEventListener('focus',()=>{
    if(!taskCatalogue())loadCatalogue().then(()=>{if(region.isConnected)suggestions();}).catch(()=>{});
  });
  function paint(){
    if(!region.isConnected)return;
    suggestions();
    const page=state.cursors.length;
    message.textContent=state.loading?'正在读取历史…':state.error || (state.rows.length?
      '第 '+page+' 页 · 本页 '+state.rows.length+' 条':'没有符合条件的正式提交。');
    retry.hidden=!state.error || state.loading;
    prev.disabled=state.loading || page===1;
    next.disabled=state.loading || !state.hasNext;
    rows.replaceChildren(...state.rows.map(job=>gradeRow(job,{el,box,openReport,title})));
  }
  paint();
  return paint;
}
