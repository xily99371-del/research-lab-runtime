import test from 'node:test';
import assert from 'node:assert/strict';
import {TRAINING_CHAPTERS,readTrainingRecord,saveTrainingRecord,suggestedChapter} from '../src/guided/training-catalog.js';
import {unresolvedStep} from '../src/guided/training-history.js';

test('chapter saves preserve VPR records, other courses and sibling records',()=>{
  const [vision,cpp] = TRAINING_CHAPTERS;
  const progress = {
    u37:{note:'笔记',learning:{stage:3,retrievalPractice:{stage:'coding',code:'既有实现'}}},
    [cpp.courseId]:{learning:{projectPractice:{another:{code:'保留'}}}}
  };
  let changes = 0;
  const ctx = {data:{progress},changed(){changes++;}};
  assert.equal(readTrainingRecord(progress,vision).code,'既有实现');
  saveTrainingRecord(ctx,vision,{stage:'result'});
  saveTrainingRecord(ctx,cpp,{stage:'coding',code:'C++ 草稿'});
  assert.equal(progress.u37.learning.retrievalPractice.code,'既有实现');
  assert.equal(progress.u37.learning.stage,3);
  assert.equal(progress.u37.note,'笔记');
  assert.equal(readTrainingRecord(progress,cpp).code,'C++ 草稿');
  assert.equal(progress[cpp.courseId].learning.projectPractice.another.code,'保留');
  assert.equal(changes,2);
});

test('home recommends overdue review, then latest open work, then fresh material',()=>{
  const [vision,cpp,graph] = TRAINING_CHAPTERS;
  const now = Date.UTC(2026,11,5);
  assert.equal(suggestedChapter({},now),vision);
  const progress = {u37:{learning:{retrievalPractice:{stage:'review',reviewDue:'2026-12-06T00:00:00Z'}}}};
  assert.equal(suggestedChapter(progress,now),cpp);
  const ctx = {data:{progress},changed(){}};
  saveTrainingRecord(ctx,cpp,{stage:'interview'});
  saveTrainingRecord(ctx,graph,{stage:'coding'});
  readTrainingRecord(progress,cpp).updatedAt = '2026-12-01T10:00:00Z';
  readTrainingRecord(progress,graph).updatedAt = '2026-12-01T11:00:00Z';
  assert.equal(suggestedChapter(progress,now),graph);
  assert.equal(suggestedChapter(progress,Date.UTC(2026,11,6)),vision);
  for (const chapter of TRAINING_CHAPTERS) saveTrainingRecord(ctx,chapter,{stage:'done'});
  saveTrainingRecord(ctx,cpp,{stage:'review',reviewDue:'2026-12-06T00:00:00Z'});
  assert.equal(suggestedChapter(progress,now),cpp);
});

test('an incorrect next-day answer in each project leads to a concrete foundation and keeps its deadline',()=>{
  for (const chapter of TRAINING_CHAPTERS) {
    const record = {stage:'review',reviewDue:'2026-12-09',reviewCheck:{correct:false,at:'2026-12-09T09:00Z'}};
    const step = unresolvedStep(chapter,record);
    assert.ok(step?.check.prompt,chapter.id);
    record.followUpChecks = {[step.id]:{correct:true,at:'2026-12-09T09:01Z'}};
    assert.equal(unresolvedStep(chapter,record),undefined);
    assert.equal(record.stage,'review');
    assert.equal(record.reviewDue,'2026-12-09');
  }
});

test('a later weekly miss reopens a practiced skill and clearing it keeps unrelated weaknesses',()=>{
  const chapter = TRAINING_CHAPTERS.find(item=>item.id==='ros-time-frame');
  const record = {diagnosis:'local',reviewCheck:{correct:true,at:'2026-12-02'},
    followUpChecks:{time:{correct:true,at:'2026-12-03'}},
    weeklyPractice:{round:1,dueAt:'2026-12-11',attempts:{a:{round:1,correct:false,at:'2026-12-10'}}}};
  assert.equal(unresolvedStep(chapter,record).id,'time');
  record.followUpChecks.time = {correct:true,at:'2026-12-10T08:00Z'};
  assert.equal(unresolvedStep(chapter,record).id,'frame');
  record.weeklyPractice.attempts.b = {round:2,stepId:'frame',correct:true,at:'2026-12-18'};
  assert.equal(unresolvedStep(chapter,record),undefined);
});
