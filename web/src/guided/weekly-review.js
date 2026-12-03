import {legacyWeeklyPrompt,makeWeeklyPrompt} from './weekly-practice.js';
import {checkRetrievalAnswer} from './retrieval-practice.js';

// Schedule by local calendar days, including when a daylight-saving transition intervenes.
export function reviewDateAfter(days,now=Date.now()) {
  const date = new Date(now);
  date.setHours(0,0,0,0);
  date.setDate(date.getDate()+days);
  return date.toISOString();
}

export function startWeekly(prior={},now=Date.now()) {
  return {...prior,round:prior.round || 1,paused:false,dueAt:reviewDateAfter(7,now)};
}

export function reviewDueAt(record) {
  if (record.stage==='review') return record.reviewDue;
  if (record.stage==='done' && !record.weeklyPractice?.paused) return record.weeklyPractice?.dueAt;
}

export function prepareWeeklyQuestion(chapterId,weekly) {
  const attempts=Object.values(weekly.attempts || {});
  if (!Number.isSafeInteger(weekly.round) || weekly.round<1) {
    weekly={...weekly,round:1+attempts.filter(attempt=>attempt.correct===true).length};
  }
  const seen=new Set(attempts.map(attempt=>attempt.prompt));
  const lastMiss=attempts.filter(attempt=>attempt.round===weekly.round && !attempt.correct)
    .sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))[0];
  const usable=question=>!seen.has(question.prompt) && !(lastMiss && checkRetrievalAnswer(lastMiss.expected,question.expected));
  const saved=weekly.question?.round===weekly.round ? weekly.question : null;
  if (saved && usable(saved)) return weekly;

  const original=saved || (weekly.draft && !weekly.promptVersion ? legacyWeeklyPrompt(chapterId,weekly.round) : null);
  if (original && usable(original)) {
    return {...weekly,promptVersion:2,question:{...original,round:weekly.round}};
  }
  // Each pair has distinct prompts and answers separated by more than two
  // grading tolerances. At most seen.size otherwise eligible prompts were used.
  let question;
  for (let variant=0;variant<2*(seen.size+1);variant++) {
    const candidate=makeWeeklyPrompt(chapterId,weekly.round,variant);
    if (usable(candidate)) {question=candidate;break;}
  }
  if (!question) throw new Error('未找到可用的跨周变式');
  const next={...weekly,promptVersion:2,question:{...question,round:weekly.round},draft:''};
  if (weekly.draft && original) next.previousDraft={round:weekly.round,prompt:original.prompt,answer:weekly.draft};
  return next;
}

export function recordWeeklyAnswer(weekly,answer,id,now=Date.now()) {
  const question=weekly.question;
  if (!question || question.round!==weekly.round || !answer.trim() || weekly.paused || !(Date.parse(weekly.dueAt)<=now)) return weekly;
  const correct=checkRetrievalAnswer(answer,question.expected);
  const attempt = {round:weekly.round,answer:answer.trim(),correct,at:new Date(now).toISOString(),
    prompt:question.prompt,expected:question.expected,explanation:question.explanation,stepId:question.stepId};
  const attempts={...weekly.attempts,[id]:attempt};
  let round=weekly.round;
  if (correct) round=round===Number.MAX_SAFE_INTEGER ? 1+Object.values(attempts).filter(entry=>entry.correct===true).length : round+1;
  return {...weekly,round,attempts,question:null,draft:'',dueAt:reviewDateAfter(correct ? 7 : 1,now)};
}
