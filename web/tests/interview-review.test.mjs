import test from 'node:test';
import assert from 'node:assert/strict';
import {savedInterview,captureFirstInterview} from '../src/guided/interview-review.js';

test('a second submission and a revision leave the initial oral answer intact',()=>{
  const record={interviewAnswer0:'first draft'};
  assert.equal(savedInterview(record,0),null);
  assert.deepEqual(captureFirstInterview(record,0,'  '),{});
  Object.assign(record,captureFirstInterview(record,0,'original\nsecond line'));
  assert.ok(Date.parse(record.interviewFirst0.submittedAt));
  record.interviewReview0={assessment:'unclear',basis:'missed a condition',latestAnswer:'revised'};
  assert.deepEqual(captureFirstInterview(record,0,'another response'),{});
  // An older client can edit the compatibility field without changing the snapshot.
  record.interviewAnswer0='edited in an old version';
  assert.deepEqual(savedInterview(record,0),{label:'首次独立回答',text:'original\nsecond line'});
  assert.equal(savedInterview(record,1),null);
});

test('legacy saved text is identified as the surviving version only',()=>{
  const record={interviewSaved0:true,interviewAnswer0:'old answer, possibly edited'};
  assert.match(savedInterview(record,0).label,/旧版留存回答/);
  assert.equal(savedInterview(record,0).text,record.interviewAnswer0);
  assert.deepEqual(captureFirstInterview(record,0,'cannot reconstruct it'),{});
  const unmarked={stage:'done',interviewAnswer0:'surviving text'};
  assert.match(savedInterview(unmarked,0).label,/提交状态未记录/);
  assert.equal(savedInterview({...unmarked,stage:'interview'},0),null);
});
