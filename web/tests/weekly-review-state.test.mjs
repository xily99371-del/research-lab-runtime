import assert from 'node:assert/strict';
import test from 'node:test';
import {prepareWeeklyQuestion,recordWeeklyAnswer,startWeekly,reviewDateAfter,reviewDueAt} from '../src/guided/weekly-review.js';
import {TRAINING_CHAPTERS,suggestedChapter,reviewIsDue} from '../src/guided/training-catalog.js';
import {legacyWeeklyPrompt,makeWeeklyPrompt} from '../src/guided/weekly-practice.js';
import {checkRetrievalAnswer} from '../src/guided/retrieval-practice.js';
import {TRANSFER_CHALLENGES} from '../src/guided/project-transfer.js';

test('a missed weekly round retries the next day and retains both responses when recovered',()=>{
  const first = new Date(2026,11,2,16).valueOf();
  const start = prepareWeeklyQuestion('grid-shortest-path',startWeekly({},first));
  const due = Date.parse(start.dueAt);
  assert.equal(due,new Date(2026,11,9).valueOf());
  assert.equal(recordWeeklyAnswer(start,'2','early',due-1),start);
  const miss = recordWeeklyAnswer(start,'3','a',due);
  assert.equal(miss.round,1);
  assert.equal(miss.dueAt,reviewDateAfter(1,due));
  const retry=prepareWeeklyQuestion('grid-shortest-path',miss);
  assert.equal(recordWeeklyAnswer(retry,'3','repeat',due),retry);
  const recovered = recordWeeklyAnswer(retry,retry.question.expected,'b',Date.parse(miss.dueAt));
  assert.deepEqual(Object.values(recovered.attempts).map(x=>[x.round,x.answer,x.correct]),[[1,'3',false],[1,'3',true]]);
  assert.equal(recovered.round,2);
  assert.equal(recovered.dueAt,new Date(2026,11,17).toISOString());
  assert.equal(Object.keys(start.attempts || {}).length,0);
});

test('legacy completion has no implied weekly deadline; weekly work competes by due date',()=>{
  const [vision,cpp] = TRAINING_CHAPTERS;
  const progress = {u37:{learning:{retrievalPractice:{stage:'done',reviewCheck:{correct:true}}}},
    [cpp.courseId]:{learning:{projectPractice:{[cpp.id]:{stage:'review',reviewDue:'2026-12-10T00:00:00Z'}}}}};
  const record = progress.u37.learning.retrievalPractice;
  assert.equal(reviewDueAt(record),undefined);
  const now = Date.UTC(2026,11,11);
  record.weeklyPractice = {round:1,dueAt:'2026-12-09T00:00:00Z'};
  assert.equal(suggestedChapter(progress,now),vision);
  record.weeklyPractice.paused = true;
  assert.equal(reviewIsDue(record,now),false);
  assert.equal(suggestedChapter(progress,now),cpp);
  assert.deepEqual(record.reviewCheck,{correct:true});
});

test('retries keep their skill, change both data and answer, and retain every earlier response',()=>{
  for (const chapter of TRAINING_CHAPTERS) {
    for (let round=1;round<=2;round++) {
      let state={round,dueAt:'2026-12-10T00:00:00Z'};
      const seen=new Set(),answers=new Set();
      for (let attempt=0;attempt<4;attempt++) {
        state=prepareWeeklyQuestion(chapter.id,state);
        const q=state.question;
        assert.ok(chapter.steps.some(step=>step.id===q.stepId));
        assert.equal(q.stepId,makeWeeklyPrompt(chapter.id,round).stepId);
        assert.ok(!seen.has(q.prompt) && !answers.has(q.expected));
        assert.equal(prepareWeeklyQuestion(chapter.id,state),state);
        seen.add(q.prompt);answers.add(q.expected);
        state=recordWeeklyAnswer(state,'?',String(attempt),Date.parse(state.dueAt));
        assert.equal(state.attempts[attempt].stepId,q.stepId);
      }
      assert.equal(Object.keys(state.attempts).length,4);
    }
  }
});

test('a pre-upgrade draft resumes on its original question, even across pause and resume',()=>{
  const old={round:5,draft:'先画图',dueAt:'2026-12-10T00:00:00Z'};
  const current=prepareWeeklyQuestion('grid-shortest-path',old);
  assert.match(current.question.prompt,/\(7,2\)/);
  assert.equal(current.question.expected,'2');
  assert.equal(current.draft,'先画图');
  const resumed=startWeekly({...current,paused:true,dueAt:null},Date.parse(old.dueAt));
  assert.equal(prepareWeeklyQuestion('grid-shortest-path',resumed),resumed);
  assert.deepEqual(resumed.question,current.question);
  assert.equal(resumed.draft,old.draft);
});

test('a repeated legacy draft is archived beside a fresh answer field and prior rounds never repeat verbatim',()=>{
  const chapter='grid-shortest-path';
  const oldQuestion=legacyWeeklyPrompt(chapter,1);
  const old={round:1,draft:'当时的草图',attempts:{a:{...oldQuestion,round:1,correct:false,at:'2026-12-09T00:00:00Z'}}};
  const migrated=prepareWeeklyQuestion(chapter,old);
  assert.deepEqual(migrated.previousDraft,{round:1,prompt:oldQuestion.prompt,answer:old.draft});
  assert.equal(migrated.draft,'');
  assert.notEqual(migrated.question.prompt,oldQuestion.prompt);
  assert.equal(checkRetrievalAnswer(oldQuestion.expected,migrated.question.expected),false);
  const earlier=makeWeeklyPrompt(chapter,3);
  const another=prepareWeeklyQuestion(chapter,{round:3,attempts:{b:{...earlier,round:1,correct:true}}});
  assert.notEqual(earlier.prompt,another.question.prompt);
  for (const item of TRAINING_CHAPTERS) {
    const prompts=Array.from({length:28},(_,i)=>makeWeeklyPrompt(item.id,i+1).prompt);
    assert.equal(new Set(prompts).size,prompts.length);
  }
});

test('weekly calculations follow the quantities stated in each question',()=>{
  for (const chapter of TRAINING_CHAPTERS.filter(item=>item.id!=='camera-buffer')) {
    for (let round=1;round<=6;round++) for (const variant of [0,1,4]) {
      const {prompt,expected}=makeWeeklyPrompt(chapter.id,round,variant);
      const numbers=pattern=>prompt.match(pattern).slice(1).map(Number);
      const even=round%2===0;
      let computed;
      switch (chapter.id) {
        case 'visual-place-retrieval': {
          const [total]=numbers(/有 (\d+) 个查询/);
          computed=(even ? numbers(/额外找回 (\d+) 个/)[0] : numbers(/有 (\d+) 个查询各找回/)[0]+1)/total;
          break;
        }
        case 'dynamic-array': {
          let [cap,adds]=even ? numbers(/初始为 (\d+).*恰好 (\d+) 个/) : numbers(/都是 (\d+).*追加 (\d+) 个/);
          let size=even ? 0 : cap;
          computed=0;
          for (let index=0;index<adds;index++){
            if (size===cap) {computed+=cap;cap*=2;}
            size++;
          }
          break;
        }
        case 'grid-shortest-path': {
          const [a,b]=even ? numbers(/依次为 0 到 (\d+).*顶点 (\d+) 到/) : numbers(/到 \((\d+),(\d+)\)/);
          computed=even ? Math.min(b,a-b) : a+b-Math.max(a,b);
          break;
        }
        case 'pointcloud-arc': {
          if (even) {
            const values=numbers(/为 (\d+)、(\d+)、(\d+)、(\d+)/);
            computed=values.reduce((s,x)=>s+x)/4-(values[1]+values[2])/2;
          } else {
            const [a,b,c,x,y,z]=numbers(/是 (\d+)、(\d+)、(\d+)，权重为 (\d+)、(\d+)、(\d+)/);
            computed=(a*x+b*y+c*z)/(x+y+z);
          }
          break;
        }
        case 'temporal-gradient': {
          if (even) {
            const [a,b,c,y]=numbers(/是 (\d+)、(\d+)、(\d+)。下一时刻的真实值为 (\d+)/);
            computed=Math.abs((a+b+c)/3-y);
          } else {
            const [w,x,d]=numbers(/w=(\d+)，x=(\d+)。目标值恰好比预测值小 (\d+)/);
            const target=w*x-d;
            computed=(w*x-target)*x;
          }
          break;
        }
        case 'ros-time-frame': {
          const [a,b]=even ? numbers(/原点为 \(0,(\d+)\).*前方 (\d+) 米/) : numbers(/匀速 (\d+) m\/s.*晚 (\d+) ms/);
          computed=even ? a-b : -a*b/1000;
          break;
        }
      }
      assert.ok(checkRetrievalAnswer(String(computed),expected),prompt);
    }
  }
});

test('an extreme imported round still yields small, fresh inputs after a long history',()=>{
  for (const round of [Number.MAX_SAFE_INTEGER-1,Number.MAX_SAFE_INTEGER]) {
    const chapter='visual-place-retrieval';
    const history=Array.from({length:52},(_,variant)=>({
      ...makeWeeklyPrompt(chapter,round,variant),round,correct:false,at:new Date(1700000000000+variant).toISOString()
    }));
    const entries=Object.fromEntries(history.entries());
    const result=prepareWeeklyQuestion(chapter,{round,attempts:entries,dueAt:'2026-12-11T00:00:00Z'});
    assert.ok(history.every(item=>item.prompt!==result.question.prompt));
    assert.equal(checkRetrievalAnswer(history.at(-1).expected,result.question.expected),false);
    assert.ok(Number(result.question.prompt.match(/^有 (\d+) 个/)[1])<1000);
    const completed=recordWeeklyAnswer(result,result.question.expected,'accepted',Date.parse(result.dueAt));
    assert.ok(Number.isSafeInteger(completed.round));
    assert.equal(prepareWeeklyQuestion(chapter,{round:1e30,attempts:entries}).round,1);
  }
});

// Keep all accepted departure times, so occupancy at an arrival can be counted
// independently of the derivations printed in the exercises.
function simulateFrames(arrivals,capacity,service) {
  const admitted = [];
  for (const [id,arrival] of arrivals.entries()) {
    const unfinished = admitted.filter(frame=>frame.finish>arrival).length;
    if (unfinished===capacity+1) continue;
    const start = Math.max(arrival,admitted.at(-1)?.finish || 0);
    const finish = start+service;
    admitted.push({id,start,finish,latency:finish-arrival});
  }
  return admitted;
}

test('camera weekly answers match the published arrivals, including next-day retries',()=>{
  for (let round=1;round<=14;round++) for (const variant of [0,1,3]) {
    const {prompt,expected} = makeWeeklyPrompt('camera-buffer',round,variant);
    if (round%2) {
      const service = Number(prompt.match(/每帧服务 (\d+) ms/)[1]);
      const arrivals = prompt.match(/时刻依次为 ([\d、]+) ms/)[1].split('、').map(Number);
      const frameF = simulateFrames(arrivals,1,service).find(frame=>frame.id===5);
      assert.equal(String(frameF.latency),expected);
    } else {
      const [first,second] = [...prompt.matchAll(/同时到达 (\d+) 帧/g)].map(match=>Number(match[1]));
      const arrivals = [...Array(first).fill(0),...Array(second).fill(4)];
      assert.equal(String(arrivals.length-simulateFrames(arrivals,2,4).length),expected);
    }
  }
});

test('the camera transfer compares dropped, timely and upstream-buffered frames against the table',()=>{
  const exercise = TRANSFER_CHALLENGES['camera-buffer'];
  const arrivals = exercise.rows.map(([,time])=>time);
  const timely = batch=>batch.filter(frame=>frame.latency<=8).length;
  const [small,large,upstream] = [1,2,Infinity].map(capacity=>simulateFrames(arrivals,capacity,4));
  assert.deepEqual([small.length,large.length,upstream.length],[4,5,7]);
  assert.deepEqual([timely(small),timely(large),timely(upstream)],[4,2,2]);
  for (const batch of [small,large]) {
    assert.ok(exercise.findings.includes(batch.map(frame=>exercise.rows[frame.id][0]).join('、')));
    assert.ok(exercise.findings.includes(batch.map(frame=>frame.latency).join('、')+' ms'));
  }
  assert.ok(exercise.boundary.includes(upstream.map(frame=>frame.finish).join('、')+' ms'));
  assert.ok(exercise.boundary.includes('G 自采集到完成用 '+upstream.at(-1).latency+' ms'));
});
