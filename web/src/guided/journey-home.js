import {STAGES,ROUTES,learnerStatus,nextUnit} from './model.js';
import {e,group,button,title,getCourse,state,plan} from './view-controls.js';
import {renderRetrievalEntry,openTrainingChapter} from './retrieval-view.js';
import {renderMockSession,renderMockEntry,openMockHistory,mockReviewReturnAction} from './mock-view.js';
import {renderPendingMockDrills,renderTrainingHistory} from './training-history.js';
import {projectEntryPicker} from './project-entries.js';
import './learning.css';

export function renderJourneyHome(root,ctx){
 const tools={e,group,button,openCourse:id=>ctx.openCourse(id),
  openChapter:(id,step,mockId)=>openTrainingChapter(ctx,id,step,mockId),
  openMockHistory:()=>openMockHistory(ctx),mockReviewReturnAction:()=>mockReviewReturnAction(ctx)};
 if(renderMockSession(root,ctx,tools))return;
 if(renderRetrievalEntry(root,ctx,tools))return;
 renderMockEntry(root,ctx,tools);
 renderPendingMockDrills(root,ctx,tools);
 renderTrainingHistory(root,ctx,tools);
 root.append(projectEntryPicker(ctx,id=>ctx.openCourse(id),tools.openChapter));
 const pref=ctx.data.progress.__journey__||{},route=ROUTES.find(r=>r.id===pref.route)||ROUTES[0];
 root.append(e('h2','我的学习路线','retrieval-route-heading'));
 const selector=group('learn-route-grid');for(const r of ROUTES){const b=button('',()=>{ctx.data.progress.__journey__={...pref,route:r.id};ctx.changed();ctx.refresh();},'learn-route '+(r.id===route.id?'selected':''));b.append(e('b',r.name),e('span',r.deliverable));selector.append(b);}root.append(selector);
 const next=nextUnit(route,ctx.data.progress),c=getCourse(ctx,next),p=state(ctx,next);root.append(group('card learn-next',e('small','建议下一步 · 可跳过已熟悉内容'),e('h3',c?.title||next),e('div',c.learningGoal,'lesson-prose'),e('p','当前阶段：'+STAGES[Math.min(4,Number(p.stage)||0)],'muted'),group('actions',button('继续学习',()=>ctx.openCourse(next),'primary'),button('看看96节知识地图',()=>ctx.navigate('courses')),button('加入周计划',()=>plan(ctx,next,Number(p.stage)||0)))));
 if(route.capstone){const cap=group('card learn-capstone');cap.append(e('span','ROUTE CAPSTONE · 综合实践','interview-kicker'),title(route.capstone.title),e('div',route.capstone.brief,'lesson-prose'),title('需要提交的证据'),e('div',route.capstone.evidence,'lesson-prose'),title('验收标准'),e('div',route.capstone.acceptance,'lesson-prose'));root.append(cap);}
 const rows=group('learn-route-steps');for(const [i,id]of route.units.entries()){const course=getCourse(ctx,id),st=learnerStatus(ctx.data.progress,id,ctx.jobs,course.taskIds||[],ctx.passedTaskIds);rows.append(button((i+1)+'. '+course.title+' — '+st.label,()=>ctx.openCourse(id),'learn-route-step'));}root.append(rows);
 const all=ctx.courses.map(x=>state(ctx,x.id)),checked=all.filter(p=>p.checks?.worked?.passed).length,independent=all.filter(p=>p.evidence?.independent?.submittedAt).length,transfer=all.filter(p=>p.evidence?.transfer?.submittedAt).length,passed=ctx.passedTaskIds.size;
 root.append(group('grid stats',...[[checked,'例题核对'],[independent,'独立实现证据（待复核）'],[transfer,'迁移证据（待复核）'],[passed,ctx.passedTasksWarning?'已确认通过题目（清单待更新）':'服务端行为测试通过题目']].map(([n,l])=>group('card stat',e('small',l),e('b',String(n))))));
 root.append(e('div','读过、例题答对、自己提交代码、服务端测试通过、研究迁移是不同证据。这里不再用三个勾选或目录完成率替代能力判断。','learn-callout neutral'));
 const due=ctx.courses.filter(c=>{const x=state(ctx,c.id).review;return x?.dueAt&&new Date(x.dueAt)<=new Date();});if(due.length){root.append(title('今天可复习'));for(const c of due)root.append(button(c.title,()=>ctx.openCourse(c.id,4)));}
}
