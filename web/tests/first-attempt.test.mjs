import test from 'node:test';
import assert from 'node:assert/strict';
import {firstDiagnosisPatch,firstCodePatch,nextDayReviewPatch} from '../src/guided/first-attempt.js';
import {RETRIEVAL_CHAPTER} from '../src/guided/retrieval-practice.js';
import {emptyState, merge3, assertWorkspaceFits} from '../src/state.js';

test('first checked choice and source stay independent of later selections and drafts',()=>{
  const diagnostic=RETRIEVAL_CHAPTER.diagnostic;
  const record={evidenceFromStart:true,choice:'count',code:'  # draft\n'};
  Object.assign(record,firstDiagnosisPatch(record,diagnostic,'count'),firstCodePatch(record,record.code));
  record.choice='ready';record.code='# edited';
  assert.deepEqual(firstDiagnosisPatch(record,diagnostic,'ready'),{});
  assert.deepEqual(firstCodePatch(record,record.code),{});
  assert.equal(record.firstDiagnosis.id,'count');
  assert.equal(record.firstDiagnosis.matched,false);
  assert.equal(record.firstCode.text,'  # draft\n');
  assert.ok(Date.parse(record.firstCode.at) && Date.parse(record.firstDiagnosis.at));
});

test('pre-existing records gain evidence only from an explicit new action',()=>{
  const old={diagnosis:'ready',code:'legacy'};
  assert.deepEqual(firstDiagnosisPatch(old,RETRIEVAL_CHAPTER.diagnostic,'missing'),{});
  assert.deepEqual(firstCodePatch(old,' '),{});
  const captured={...old,...firstCodePatch(old,'explicit submission after update')};
  assert.equal(captured.evidenceFromStart,undefined);
  assert.equal(captured.code,'legacy');
  assert.equal(captured.firstCode.text,'explicit submission after update');
});

test('a concurrent edit can merge with a first snapshot without changing its text',()=>{
  const base={code:'base'};
  const a={code:'first',...firstCodePatch({},'first')},b={code:'peer edit'};
  const result=merge3(base,a,b,'remote');
  assert.equal(result.value.code,'peer edit');
  assert.equal(result.value.firstCode.text,'first');
});

test('next-day attempts retain the original error and distinguish voluntary hints from feedback after grading',()=>{
  const record={reviewTracking:true};
  const question=RETRIEVAL_CHAPTER.review;
  Object.assign(record,nextDayReviewPatch(record,question,' 1/4 ',false,'a','2026-11-01T09:00:00Z'));
  assert.deepEqual(record.reviewChecks.a.hintBefore,{manual:false,automatic:false,priorUnknown:false});
  assert.equal(record.reviewChecks.a.hintShownAfter,true);
  assert.equal(record.reviewHint.automatic,'2026-11-01T09:00:00Z');
  record.reviewHint.manual='2026-11-01T09:01:00Z';
  Object.assign(record,nextDayReviewPatch(record,question,'75%',true,'b','2026-11-01T09:02:00Z'));
  assert.equal(record.reviewChecks.a.answer,' 1/4 ');
  assert.equal(record.reviewChecks.b.attempts,2);
  assert.equal(record.reviewChecks.b.hint,question.hint);
  assert.equal(record.reviewChecks.b.prompt,question.prompt);
  assert.deepEqual(record.reviewChecks.b.hintBefore,{manual:true,automatic:true,priorUnknown:false});
  assert.equal(record.reviewCheck.answer,'75%');
  assert.equal(record.reviewChecks.b.hintShownAfter,false);
});

test('a later correction preserves the last legacy answer without reconstructing lost attempts or hint history',()=>{
  const last={answer:'1/8',attempts:3,correct:false,at:'2025-01-01T12:00:00Z'};
  const upgraded=nextDayReviewPatch({reviewCheck:last,reviewHint:{automatic:'2026-11-01T09:02:00Z'}},
    RETRIEVAL_CHAPTER.review,'3/4',true,'new');
  assert.deepEqual(Object.keys(upgraded.reviewChecks),['legacy','new']);
  assert.deepEqual(upgraded.reviewChecks.legacy,{...last,legacy:true});
  assert.equal(upgraded.reviewChecks.new.attempts,4);
  assert.deepEqual(upgraded.reviewChecks.new.hintBefore,{manual:false,automatic:true,priorUnknown:true});
});

test('a large original remains intact when its capture would exceed the account quota',()=>{
  const data=emptyState();
  const record={code:'a'.repeat(1_050_000)};
  data.progress.u37=record;
  assertWorkspaceFits(data);
  Object.assign(record,firstCodePatch(record,record.code));
  assert.throws(()=>assertWorkspaceFits(data),/2,000,000/);
  assert.equal(record.firstCode.text.length,1_050_000);
});
