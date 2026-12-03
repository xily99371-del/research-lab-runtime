// Isolated release integration: run with npm test --prefix supabase/tests.
import assert from 'node:assert/strict';
import test from 'node:test';
import {randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {Sandbox} from '@vercel/sandbox';
import evaluate from '../api/evaluate.js';
import {reference} from '../lib/tasks.js';
import {bootstrap, checks} from '../../supabase/tests/claim-catalog.mjs';

const requireFixture = createRequire(new URL('../../supabase/tests/package.json', import.meta.url));
const {PGlite} = requireFixture('@electric-sql/pglite');
const {pgcrypto} = requireFixture('@electric-sql/pglite/contrib/pgcrypto');
const userId = '10000000-0000-4000-8000-000000000001';

test('fresh migrations, account RLS, job catalog and signed reports', async () => {
  const db = new PGlite({extensions:{pgcrypto}});
  try { await db.exec('begin;\n' + bootstrap + checks + 'rollback;'); }
  finally { await db.close(); }
});

test('website handler claims, grades and settles in PostgreSQL', async t => {
  const db = new PGlite({extensions:{pgcrypto}});
  t.after(() => db.close());
  await db.exec(bootstrap);
  const key = randomBytes(32).toString('hex');
  // This key is generated for this in-memory database and test process.
  await db.query('update rl_private.runtime_settings set signing_key=$1 where id=1', [key]);
  const config = {SUPABASE_URL:'https://postgres.test.invalid',SUPABASE_ANON_KEY:'fixture',GRADER_SIGNING_KEY:key,SANDBOX_SNAPSHOT_ID:'fixture'};
  for (const [name, value] of Object.entries(config)) {
    const before = process.env[name];
    process.env[name] = value;
    t.after(() => { if (before === undefined) delete process.env[name]; else process.env[name] = before; });
  }
  const asUser = (sql, params=[]) => db.transaction(async tx => {
    await tx.exec('set local role authenticated');
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [userId]);
    return tx.query(sql, params);
  });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const {origin,pathname} = new URL(url);
    assert.equal(origin,config.SUPABASE_URL);
    assert.equal(init.headers.Authorization,'Bearer local-user');
    if (pathname === '/auth/v1/user') return Response.json({id:userId});
    const body = JSON.parse(init.body);
    if (pathname === '/rest/v1/rpc/rl_claim_job') {
      const result = await asUser('select public.rl_claim_job($1,$2,$3) as id', [body.p_task,body.p_language,body.p_source]);
      return Response.json(result.rows[0].id);
    }
    if (pathname === '/rest/v1/rpc/rl_claim_sample') {
      const reply = await asUser('select public.rl_claim_sample($1,$2,$3) as id',[body.p_task,body.p_language,body.p_token_hash]);
      return Response.json(reply.rows[0].id);
    }
    if (pathname === '/rest/v1/rpc/rl_release_sample') {
      const reply = await asUser('select public.rl_release_sample($1,$2) as released',[body.p_id,body.p_token]);
      return Response.json(reply.rows[0].released);
    }
    assert.equal(pathname, '/rest/v1/rpc/rl_finish_job');
    const result = await asUser('select public.rl_finish_job($1,$2,$3) as saved', [body.p_id,body.p_payload,body.p_signature]);
    return Response.json(result.rows[0].saved);
  });
  t.mock.method(Sandbox, 'create', async options => {
    assert.equal(options.networkPolicy,'deny-all');
    let submission;
    return {
      async writeFiles([file]) { submission = JSON.parse(file.content.toString()); },
      async runCommand() {
        const result = submission.language === 'ros2_python'
          ? {exit_code:0, verified:{pass:true,passed:1,total:1,cases:[{name:'fixture probe',pass:true}]}}
          : {exit_code:0, stdout:submission.inputs.map(input => JSON.stringify(reference(submission.task_id,input))).join('\n')};
        return {exitCode:0, stdout:async () => JSON.stringify(result)};
      },
      async stop() {}
    };
  });
  for (const [task_id,language] of [['two_sum','python'], ['recall_at_k','cpp'], ['ros_topic','ros2_python']]) {
    const reply = {setHeader() {},status(n){this.statusCode=n;return this;},json(body){this.body=body;}};
    await evaluate({method:'POST',headers:{authorization:'Bearer local-user'},body:{task_id,language,code:'# controlled runtime fixture'}}, reply);
    assert.equal(reply.statusCode,200);
    assert.equal(reply.body.persisted,true);
    const {rows} = await asUser('select task_id,language,status,report from public.rl_jobs where id=$1',[reply.body.id]);
    assert.equal(rows[0].task_id,task_id);
    assert.equal(rows[0].language,language);
    assert.equal(rows[0].status,'passed');
    assert.equal(rows[0].report.score,100);
  }
  for (let i=0;i<2;i++) {
    const reply = {setHeader() {},status(n){this.statusCode=n;return this;},json(body){this.body=body;}};
    await evaluate({method:'POST',headers:{authorization:'Bearer local-user'},body:{
      task_id:'binary_search',language:'python',code:'# controlled sample fixture',mode:'sample'
    }}, reply);
    assert.equal(reply.statusCode,200);
    assert.equal(reply.body.mode,'sample');
    assert.equal(reply.body.pass,true);
    assert.equal(reply.body.warning,undefined);
  }
  const jobCount = await asUser('select count(*) as count from public.rl_jobs');
  assert.equal(Number(jobCount.rows[0].count),3);
  const summary = await asUser('select public.rl_passed_task_ids() as passed');
  assert.deepEqual(summary.rows[0].passed,['recall_at_k','ros_topic','two_sum']);
});
