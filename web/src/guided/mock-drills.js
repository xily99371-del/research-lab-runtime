import {gradeNumbers, mockReflectionTarget, resolveMockPaper} from './mock-exams.js';
import {TRAINING_CHAPTERS, readTrainingRecord} from './training-catalog.js';

const explicitWeaknesses = new Set(['contract','coding','reason','transfer']);
const chapters = new Map(TRAINING_CHAPTERS.map(chapter => [chapter.id,chapter]));

function timestamp(value) {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return new Date(value).getTime();
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\d(?:T.*(?:Z|[+-]\d\d:\d\d))?$/.test(value)) return Date.parse(value);
  return NaN;
}

function alphabetical(a,b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function newestFirst(a,b) {
  return b.at - a.at || alphabetical(a.kind,b.kind) || alphabetical(a.attemptId,b.attemptId)
    || alphabetical(a.chapterId,b.chapterId) || alphabetical(a.stepId,b.stepId);
}

export function pendingMockDrills(progress) {
  const misses = new Map();
  const passes = new Map();

  function noteMiss(attempt,chapterId,stepId,kind,at) {
    const key = chapterId+'/'+stepId;
    const next = {chapterId,stepId,attemptId:attempt.id,formId:attempt.formId,
      paperVersion:attempt.paperVersion ?? 'original-v1',kind,at};
    const prior = misses.get(key);
    if (!prior || newestFirst(next,prior)<0) misses.set(key,next);
  }

  for (const attempt of Object.values(progress?.__mockPractice__?.attempts || {})) {
    const finished = timestamp(attempt?.finishedAt);
    if (!(finished>0) || typeof attempt.id!=='string' || !attempt.id.trim()) continue;
    const paper = resolveMockPaper(attempt);
    if (!paper || !Number.isSafeInteger(attempt.variant) || attempt.variant<0 || attempt.variant>5) continue;
    const answers = {};
    if (attempt.answers && typeof attempt.answers==='object') {
      for (const [index,value] of Object.entries(attempt.answers)) {
        if (/^\d+$/.test(index) && (typeof value==='string' && value.trim() || Number.isFinite(value))) {
          answers[index]=String(value);
        }
      }
    }
    const scoredAttempt = {...attempt,answers};
    const scores = gradeNumbers(scoredAttempt);

    for (const [index,item] of scores.entries()) {
      if (!Object.hasOwn(answers,index)) continue;
      const key = item.chapter+'/'+item.step;
      if (item.correct) passes.set(key,Math.max(passes.get(key) ?? -Infinity,finished));
      else noteMiss(attempt,item.chapter,item.step,'numbers',finished);
    }
    if (!explicitWeaknesses.has(attempt.reflection)) continue;
    const at = attempt.reflectionAt===undefined ? finished : Math.max(finished,timestamp(attempt.reflectionAt));
    if (!Number.isFinite(at)) continue;
    const target = mockReflectionTarget(scoredAttempt,paper,scores);
    if (target) noteMiss(attempt,target[0],target[1],'reflection',at);
  }

  return [...misses].filter(([key,miss]) => {
    const chapter = chapters.get(miss.chapterId);
    if (!chapter || !chapter.steps.some(step => step.id===miss.stepId)) return false;
    const check = readTrainingRecord(progress,chapter).followUpChecks?.[miss.stepId];
    // Only a strictly later success establishes that this particular weakness was revisited.
    return !(passes.get(key)>miss.at || (check?.correct===true && timestamp(check.at)>miss.at));
  }).map(([,miss])=>miss).sort(newestFirst);
}
