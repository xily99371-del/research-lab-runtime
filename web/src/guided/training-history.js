import {reviewDueAt} from './weekly-review.js';
import {weeklyStepId} from './weekly-practice.js';
import {TRAINING_CHAPTERS,readTrainingRecord,reviewIsDue} from './training-catalog.js';
import {pendingMockDrills} from './mock-drills.js';
import {resolveMockPaper,mockPaperLabel} from './mock-exams.js';

export function renderPendingMockDrills(root,ctx,{e,group,button,openChapter}) {
  const rows = [];
  for (const drill of pendingMockDrills(ctx.data.progress)) {
    const chapter = TRAINING_CHAPTERS.find(item=>item.id===drill.chapterId);
    const step = chapter?.steps.find(item=>item.id===drill.stepId);
    const paper = resolveMockPaper(drill);
    if (!step || !paper) continue;
    const source = drill.kind==='numbers' ? '手算核对' : '自选复盘';
    const action = button('补练 · '+step.title,()=>openChapter(chapter.id,step.id,drill.attemptId));
    rows.push(group('mock-drill-row',e('p',[paper.title,mockPaperLabel(drill.paperVersion),source].join(' · ')),action));
  }
  if (!rows.length) return;

  const section = e('section',null,'mock-drills');
  const heading = e('h3','模拟待补练');
  heading.id = 'mock-drills-heading';
  section.setAttribute('aria-labelledby',heading.id);
  section.append(heading,rows[0]);
  if (rows.length>1) {
    const more = e('details');
    more.append(e('summary','查看其余 '+(rows.length-1)+' 项补练'),...rows.slice(1));
    section.append(more);
  }
  root.append(section);
}

export function unresolvedStep(chapter,record) {
  const latest = new Map();
  function observe(id,check) {
    if (!id || typeof check?.correct!=='boolean' || !chapter.steps.some(step=>step.id===id)) return;
    const at = Date.parse(check.at) || 0;
    if (!latest.has(id) || at>=latest.get(id).at) latest.set(id,{correct:check.correct,at});
  }

  const diagnosed = chapter.diagnostic.options.find(option=>option.id===record.diagnosis)?.startStepId;
  observe(diagnosed,{correct:false});
  for (const [id,check] of Object.entries(record.remedyChecks || {})) observe(id,check);
  observe(record.remedyId,record.remedyCheck);
  observe(chapter.review.stepId,record.reviewCheck);
  for (const attempt of Object.values(record.weeklyPractice?.attempts || {})) {
    if (!Number.isSafeInteger(attempt?.round) || attempt.round<1) continue;
    // Older attempts saved the question and round before skill IDs were recorded.
    observe(attempt.stepId ?? weeklyStepId(chapter.id,attempt.round),attempt);
  }
  for (const [id,check] of Object.entries(record.followUpChecks || {})) observe(id,check);
  const [pending] = [...latest].filter(([,check])=>!check.correct).sort((a,b)=>b[1].at-a[1].at);
  return chapter.steps.find(step=>step.id===pending?.[0]);
}

function evidence(record) {
  const checks = Object.values(record.followUpChecks || {}).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
  const last = checks[0];
  const transfer = record.transferEvidence;
  const weekly = Object.values(record.weeklyPractice?.attempts || {}).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))[0];
  const events = [
    [weekly?.at,weekly?.correct?'跨周变式已核对':'跨周变式需次日再练'],
    [last?.at,last?.correct?'基础点复练已核对':'基础点复练需要再试一次'],
    [record.reviewCheck?.at,record.reviewCheck?.correct?'次日变式已核对':'次日变式需要再试一次'],
    [transfer?.submittedAt,transfer?.pending?'项目迁移自述修改中':'已提交项目迁移自述'],
    [record.interviewCompletedAt,'两轮口试回答已保存'],
    [record.localCheckedAt,'已记录本机测试输出']
  ].filter(([at])=>Number.isFinite(Date.parse(at))).sort((a,b)=>Date.parse(b[0])-Date.parse(a[0]));
  if (events.length) return events[0][1];
  if (transfer?.pending) return '已保存项目迁移草稿';
  if (record.code?.trim()) return '已保存手写草稿';
  if (record.remedyCheck) return record.remedyCheck.correct?'基础题已核对':'基础题需要再试一次';
  if (record.diagnosis) return '起点诊断已核对';
  return '已开始起点诊断';
}

export function renderTrainingHistory(root,ctx,{e,group,button,openChapter,openMockHistory}) {
  const details = e('details',null,'learn-details training-history');
  details.append(e('summary','我的学习记录'));
  const entries = TRAINING_CHAPTERS.map(chapter=>({chapter,record:readTrainingRecord(ctx.data.progress,chapter)}))
    .filter(({record})=>Object.keys(record).length)
    .sort((a,b)=>Number(reviewIsDue(b.record))-Number(reviewIsDue(a.record)) ||
      (Date.parse(b.record.updatedAt)||0)-(Date.parse(a.record.updatedAt)||0));
  if (!entries.length) details.append(e('p','完成起点诊断后，可在这里继续训练、找回草稿和查看到期复习。'));
  for (const {chapter,record} of entries) {
    const due = reviewIsDue(record);
    const next = group('training-history-actions',button(due?'开始到期复测':record.stage==='done'?'查看本章记录':'继续本章',
      ()=>openChapter(chapter.id)));
    const weak = unresolvedStep(chapter,record);
    if (weak) next.append(button('复练 · '+weak.title,()=>openChapter(chapter.id,weak.id)));
    let line = evidence(record);
    if (reviewDueAt(record)) {
      const kind = record.stage==='done'?'跨周复习':'次日复测';
      line += ' · '+kind+(due?'已到期':'日期 '+new Date(reviewDueAt(record)).toLocaleDateString('zh-CN'));
    }
    const row = group('training-history-row',group('',e('strong',chapter.subject),e('p',line)),next);
    row.dataset.chapter = chapter.id;
    details.append(row);
  }
  details.append(group('training-history-actions',button('查看限时模拟记录',openMockHistory)));
  root.append(details);
}
