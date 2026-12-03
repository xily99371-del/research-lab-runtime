import {progressFor,STAGES} from './model.js';

export const e=(tag,text='',cls='')=>{const n=document.createElement(tag);if(text!==null)n.textContent=text;if(cls)n.className=cls;if(tag==='pre')n.tabIndex=0;return n;};
export const group=(cls,...children)=>{const n=e('div',null,cls);n.append(...children.filter(Boolean));return n;};
export const button=(text,action,cls='')=>{const b=e('button',text,cls);b.type='button';b.onclick=()=>Promise.resolve().then(action).catch(err=>alert(err.message));return b;};
export const title=(text)=>e('h3',text);
export function state(ctx,id){return progressFor(ctx.data.progress,id);}
export function getCourse(ctx,id){return ctx.courses.find(c=>c.id===id);}
export function plan(ctx,id,stage=2){const c=getCourse(ctx,id),key=id+':'+stage;const exists=ctx.data.weeks.find(w=>w.learningKey===key&&!w.done);if(exists){ctx.notify('本周已有这项任务');return;}ctx.data.weeks.unshift({id:crypto.randomUUID(),title:c.title+'｜'+STAGES[stage],hours:1,done:false,learningKey:key,courseId:id,stage,created_at:new Date().toISOString()});ctx.changed();ctx.notify('已加入周计划；计划时长可在周计划中调整');}
