import assert from 'node:assert/strict';
import test from 'node:test';
import {pendingMockDrills} from '../src/guided/mock-drills.js';
import {TRAINING_CHAPTERS,saveTrainingRecord} from '../src/guided/training-catalog.js';

const day = Date.parse('2026-12-03T00:00:00Z');
function attempt(id,fields={}) {
  return {id,formId:'search-vpr-v1',variant:0,finishedAt:day,answers:{},...fields};
}
function progress(...attempts) {
  return {__mockPractice__:{attempts:Object.fromEntries(attempts.map(record=>[record.id,record]))}};
}
function recheck(state,chapterId,stepId,correct,at) {
  const chapter=TRAINING_CHAPTERS.find(item=>item.id===chapterId);
  saveTrainingRecord({data:{progress:state},changed(){}},chapter,
    {followUpChecks:{[stepId]:{correct,at:new Date(at).toISOString()}}});
}

test('only identifiable submitted work creates a drill and pre-versioned papers keep their original source',()=>{
  const state=progress(
    attempt('legacy',{answers:{0:0,1:'  '}}),
    attempt('empty',{answers:{0:'',1:null},reflection:'solid'}),
    attempt('draft',{answers:{0:'wrong'},finishedAt:null,reflection:'reason'}),
    attempt('unknown',{answers:{0:'wrong'},paperVersion:'future-v2',reflection:'coding'}),
    attempt('removed',{answers:{0:'wrong'},formId:'removed'}),
    attempt('invalid',{answers:{0:{toString:1},1:false}}),
    attempt('no-time',{finishedAt:'bad',answers:{1:'wrong'}}),
    attempt('bad-variant',{variant:-1,answers:{0:'wrong'},reflection:'reason'}),
    attempt('not-an-answer-map',{answers:'wrong'}),
    attempt('unusable-date',{finishedAt:1e20,answers:{0:'wrong'}})
  );
  state.__mockPractice__.attempts.damaged=null;
  assert.deepEqual(pendingMockDrills(state),[{chapterId:'grid-shortest-path',stepId:'layers',
    attemptId:'legacy',formId:'search-vpr-v1',paperVersion:'original-v1',kind:'numbers',at:day}]);
  assert.deepEqual(pendingMockDrills({}),[]);
});

test('a later correct numerical answer from another exam clears only the same skill and a newer miss reopens it',()=>{
  const errors=attempt('first',{formId:'frames-fit-v1',answers:{0:'wrong',1:'wrong'}});
  const pass=attempt('second',{formId:'camera-deadline-v1',finishedAt:day+100,answers:{1:'3/10'}});
  assert.deepEqual(pendingMockDrills(progress(pass,errors)).map(x=>x.stepId),['mean']);
  const relapse=attempt('third',{formId:'camera-deadline-v1',paperVersion:'transfer-v1',
    finishedAt:day+200,answers:{1:'0'}});
  const pending=pendingMockDrills(progress(relapse,errors,pass));
  assert.deepEqual(pending.map(x=>[x.stepId,x.kind,x.attemptId,x.paperVersion]),
    [['time','numbers','third','transfer-v1'],['mean','numbers','first','original-v1']]);
});

test('explicit self-assessment has its own timestamp, version-specific target and originating attempt',()=>{
  const transfer=attempt('camera',{formId:'camera-deadline-v1',paperVersion:'transfer-v1',reflection:'contract',
    reflectionAt:new Date(day+200).toISOString()});
  const old=attempt('legacy',{formId:'frames-fit-v1',reflection:'reason'});
  const state=progress(old,transfer);
  recheck(state,'camera-buffer','backlog',true,day+100);
  assert.deepEqual(pendingMockDrills(state),[
    {chapterId:'camera-buffer',stepId:'backlog',attemptId:'camera',formId:'camera-deadline-v1',
      paperVersion:'transfer-v1',kind:'reflection',at:day+200},
    {chapterId:'ros-time-frame',stepId:'time',attemptId:'legacy',formId:'frames-fit-v1',
      paperVersion:'original-v1',kind:'reflection',at:day}
  ]);
  recheck(state,'camera-buffer','backlog',true,day+201);
  assert.deepEqual(pendingMockDrills(state).map(x=>x.attemptId),['legacy']);
});

test('course-specific follow-ups clear later successes in both old and current chapter storage layouts',()=>{
  const state=progress(attempt('vpr',{answers:{0:'wrong',1:'wrong'}}));
  recheck(state,'visual-place-retrieval','recall',true,day);
  recheck(state,'grid-shortest-path','layers',false,day+10);
  assert.equal(pendingMockDrills(state).length,2);
  recheck(state,'visual-place-retrieval','recall',true,day+1);
  recheck(state,'grid-shortest-path','layers',true,day+20);
  assert.deepEqual(pendingMockDrills(state),[]);
  const relapse=attempt('after',{answers:{1:'wrong'},finishedAt:day+30});
  state.__mockPractice__.attempts.after=relapse;
  assert.deepEqual(pendingMockDrills(state).map(x=>[x.stepId,x.attemptId]),[['recall','after']]);
});

test('equal timestamps deduplicate deterministically and cannot establish a later pass',()=>{
  const a=attempt('aaa',{answers:{0:'mistake'},reflection:'contract'});
  const b=attempt('bbb',{answers:{0:'mistake'}});
  const c=attempt('ccc',{answers:{0:'3'}});
  const first=pendingMockDrills(progress(a,b,c));
  const reversed=pendingMockDrills(progress(c,b,a));
  assert.deepEqual(first,reversed);
  assert.deepEqual(first.map(x=>[x.stepId,x.kind,x.attemptId]),[['layers','numbers','aaa']]);
});

test('reopening an old review today can reintroduce a previously resolved weakness',()=>{
  const old=attempt('old',{reflection:'transfer',reflectionAt:new Date(day+200).toISOString()});
  const pass=attempt('new',{finishedAt:day+100,answers:{1:'30%'}});
  const [weakness]=pendingMockDrills(progress(old,pass));
  assert.equal(weakness.attemptId,'old');
  assert.equal(weakness.kind,'reflection');
  assert.equal(weakness.at,day+200);
});

test('a backdated self-assessment uses hand-in time and an ambiguous or corrupt date cannot clear work',()=>{
  const old=attempt('timed-out',{finishedAt:new Date(day).toISOString(),reflection:'reason',
    reflectionAt:new Date(day-500).toISOString()});
  const state=progress(old);
  const chapter=TRAINING_CHAPTERS.find(item=>item.id==='grid-shortest-path');
  saveTrainingRecord({data:{progress:state},changed(){}},chapter,
    {followUpChecks:{layers:{correct:true,at:'2026-12-04T07:00'}}});
  assert.deepEqual(pendingMockDrills(state).map(x=>[x.at,x.kind]),[[day,'reflection']]);
  old.reflectionAt='not a date';
  assert.deepEqual(pendingMockDrills(state),[]);
});

test('contract self-assessment redirects to the actually answered wrong question',()=>{
  const old=attempt('contract',{reflection:'contract',reflectionAt:new Date(day+10).toISOString(),
    answers:{0:'  ',1:0}});
  const [found]=pendingMockDrills(progress(old));
  assert.deepEqual([found.chapterId,found.stepId,found.kind,found.at],['visual-place-retrieval','recall','reflection',day+10]);
});
