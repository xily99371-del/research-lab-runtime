import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import {ALGORITHMS,ROS,publicSuite,suite} from '../lib/tasks.js';

test('every public case matches its signed-grading counterpart in order and content',()=>{
  for(const id of ALGORITHMS){
    const expected=suite(id).filter(item=>item.public).map(({input,expected},index)=>({
      public:true,name:'公开样例 '+(index+1),input,expected
    }));
    assert.deepEqual(publicSuite(id),expected,id);
  }
  for(const id of ROS)assert.deepEqual(publicSuite(id),[],id);
});

test('all public requests work with random test generation disabled',t=>{
  const fail=()=>{throw new Error('random test generation');};
  const secure=t.mock.method(crypto,'randomInt',fail);
  const standard=t.mock.method(Math,'random',fail);
  syncBuiltinESMExports();
  try{
    // Positive controls ensure the guards intercept all three random generators.
    for(const id of ['two_sum','softmax','three_sum'])assert.throws(()=>suite(id),/random test generation/);
    for(const id of [...ALGORITHMS,...ROS])assert.doesNotThrow(()=>publicSuite(id),id);
  }finally{
    secure.mock.restore();
    standard.mock.restore();
    syncBuiltinESMExports();
  }
});
