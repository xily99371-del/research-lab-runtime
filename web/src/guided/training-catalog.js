import {RETRIEVAL_CHAPTER} from './retrieval-practice.js';
import {PROJECT_CHAPTERS} from './module-projects.js';
import {reviewDueAt} from './weekly-review.js';

const retrieval = {
  ...RETRIEVAL_CHAPTER, courseId:'u37', recordKey:'retrievalPractice',
  subject:'视觉地点检索', filename:'retrieval.py', language:'python', nextCourse:'u38',
  coding:{...RETRIEVAL_CHAPTER.coding,starter:RETRIEVAL_CHAPTER.coding.python}
};

export const TRAINING_CHAPTERS = [retrieval,...PROJECT_CHAPTERS];

export function readTrainingRecord(progress,chapter) {
  const learning = progress?.[chapter.courseId]?.learning;
  if (chapter.id === retrieval.id) return learning?.retrievalPractice || {};
  return learning?.projectPractice?.[chapter.id] || {};
}

export function saveTrainingRecord(ctx,chapter,values) {
  const course = ctx.data.progress[chapter.courseId] ||= {};
  const learning = course.learning ||= {};
  const record = {...readTrainingRecord(ctx.data.progress,chapter),...values,updatedAt:new Date().toISOString()};
  if (chapter.id === retrieval.id) learning.retrievalPractice = record;
  else {
    const projects = learning.projectPractice ||= {};
    projects[chapter.id] = record;
  }
  ctx.changed();
}

export function reviewIsDue(record,now=Date.now()) {
  return Date.parse(reviewDueAt(record))<=now;
}

// Continue the most recent unfinished work. Waiting reviews yield to a fresh module.
export function suggestedChapter(progress,now=Date.now()) {
  const entries = TRAINING_CHAPTERS.map(chapter=>({chapter,record:readTrainingRecord(progress,chapter)}));
  const reviews = entries.filter(({record})=>reviewDueAt(record))
    .sort((a,b)=>Date.parse(reviewDueAt(a.record))-Date.parse(reviewDueAt(b.record)));
  const active = entries.filter(({record})=>record.stage && !['review','done'].includes(record.stage))
    .sort((a,b)=>(Date.parse(b.record.updatedAt)||0)-(Date.parse(a.record.updatedAt)||0));
  const due = reviews.find(({record})=>reviewIsDue(record,now));
  return (due || active[0] || entries.find(({record})=>!record.stage) || reviews[0] || entries[0]).chapter;
}
