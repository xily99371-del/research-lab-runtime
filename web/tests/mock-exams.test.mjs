import assert from 'node:assert/strict';
import test from 'node:test';
import {MOCK_FORMS,buildAttempt,finishAttempt,makeMockPrompts,gradeNumbers,mockDownload,resolveMockPaper} from '../src/guided/mock-exams.js';
import {TRAINING_CHAPTERS} from '../src/guided/training-catalog.js';

test('each mixed paper grades two topics and links missed skills to active project lessons',()=>{
  for(const form of MOCK_FORMS) {
    const attempt=buildAttempt(form,0,20,1000);
    const prompts=makeMockPrompts(form.id,0);
    assert.equal(new Set(prompts.map(p=>p.chapter)).size,2);
    assert.ok([form.chapter,...prompts.map(p=>p.chapter)].every(id=>TRAINING_CHAPTERS.some(c=>c.id===id)));
    assert.ok(prompts.every(p=>TRAINING_CHAPTERS.find(c=>c.id===p.chapter).steps.some(s=>s.id===p.step)));
    assert.deepEqual(Object.keys(form.reviewTargets).sort(),['coding','contract','reason','transfer']);
    for (const [chapter,step] of Object.values(form.reviewTargets)) {
      assert.ok(TRAINING_CHAPTERS.find(item=>item.id===chapter)?.steps.some(item=>item.id===step));
    }
    assert.ok(gradeNumbers(attempt).every(p=>!p.correct));
    prompts.forEach((p,i)=>{attempt.answers[i]=p.expected;});
    assert.ok(gradeNumbers(attempt).every(p=>p.correct));
    assert.notDeepEqual(makeMockPrompts(form.id,1),prompts);
    assert.ok(mockDownload(form,'draft').includes('draft\n\n'+form.checks));
    assert.ok(form.rubric && form.transferRubric);
  }
});

test('early submission and a time limit freeze the first submission timestamp across reloads',()=>{
  const early=buildAttempt(MOCK_FORMS[0],7,20,10000);
  assert.equal(early.variant,1);
  finishAttempt(early,20000);finishAttempt(early,early.deadline+4000);
  assert.equal(early.finishedAt,20000);assert.equal(early.timedOut,false);
  const expired=buildAttempt(MOCK_FORMS[2],2,45,10000);
  finishAttempt(expired,expired.deadline+100000);
  assert.equal(expired.finishedAt,expired.deadline);assert.equal(expired.timedOut,true);
  assert.throws(()=>buildAttempt(MOCK_FORMS[0],0,0,10000));
});

test('the stored paper version determines programming, interviews and downloads independently of numeric variants',()=>{
  for(const form of MOCK_FORMS) {
    const original=resolveMockPaper({formId:form.id,paperVersion:'original-v1'});
    const transfer=resolveMockPaper({formId:form.id,paperVersion:'transfer-v1'});
    assert.ok(original && transfer);
    for(const key of ['filename','signature','task','checks','oral','transfer','rubric','transferRubric']) {
      assert.equal(original[key],form[key],form.id+' '+key+' changed for historical learners');
      assert.ok(transfer[key],form.id+' lacks transfer '+key);
      assert.notEqual(transfer[key],original[key],form.id+' reused '+key);
    }
    for(const [chapter,step] of Object.values(transfer.reviewTargets)) {
      assert.ok(TRAINING_CHAPTERS.find(c=>c.id===chapter)?.steps.some(s=>s.id===step));
    }
    for(const index of [0,1,2,5,6,7]) {
      const attempt=buildAttempt(form,index,20,1000);
      const isTransfer=index%2===1;
      assert.equal(attempt.variant,index%6);
      assert.equal(attempt.paperVersion,isTransfer?'transfer-v1':'original-v1');
      const restored=JSON.parse(JSON.stringify(attempt));
      assert.equal(resolveMockPaper(restored).filename,isTransfer?transfer.filename:original.filename);
      finishAttempt(restored,3000);
      assert.equal(resolveMockPaper(JSON.parse(JSON.stringify(restored))).oral,isTransfer?transfer.oral:original.oral);
    }
    // Pre-versioned backups can have an odd numeric variant on their original paper.
    const legacy={formId:form.id,variant:5};
    assert.equal(resolveMockPaper(legacy).filename,form.filename);
    assert.equal(resolveMockPaper({...legacy,finishedAt:1234}).oral,form.oral);
    assert.equal(resolveMockPaper({...legacy,paperVersion:'unsupported-v9'}),null);
    assert.equal(resolveMockPaper({formId:'removed-form',paperVersion:'original-v1'}),null);
  }
});
