// Used only with an empty, loopback database created by local-auth-stack.mjs.
import assert from 'node:assert/strict';

function fixtureRow(label, number) {
  const task = number % 17 === 0 ? 'parentheses' : number % 3 === 0 ? 'binary_search' : 'two_sum';
  const status = ['passed','failed','error','timeout','running'][number % 5];
  const mark = 'synthetic-'+label+'-'+number;
  let report;
  if (status === 'running') report = {};
  else if (status === 'timeout') report = {error:'Runner lease expired'};
  else if (status === 'error') report = {error:'Synthetic execution error '+mark};
  else {
    const pass = status === 'passed';
    report = {status,pass,score:pass ? 100 : 0,passed:pass ? 1 : 0,total:1,
      cases:[{name:mark,pass}]};
  }
  // Four records per time group; the 20th and 21st record share a timestamp.
  // Adjacent groups differ by one microsecond, within the same JS millisecond.
  const microseconds = 123456 - Math.floor((number + 1) / 4);
  const uuidTail = (1000 - number).toString(16).padStart(12,'0');
  return {id:(label==='a'?'aaaa0000':'bbbb0000')+'-0000-4000-8000-'+uuidTail,
    task_id:task,language:number%2===0?'cpp':'python',status,
    created_at:'2025-01-02T03:04:05.'+String(microseconds)+'+00:00',report};
}

export async function seedHistory(db, emails) {
  assert.equal(db.host,'127.0.0.1');
  const accounts = [];
  await db.query('begin');
  try {
    for (const [index,email] of emails.entries()) {
      assert.ok(email.endsWith('@example.invalid'));
      const {rows:users} = await db.query('select id from auth.users where email=$1',[email]);
      assert.equal(users.length,1);
      const userId = users[0].id;
      const label = index===0?'a':'b';
      const count = index===0?87:4;
      const data = Array.from({length:count},(_,n)=>fixtureRow(label,n+1));
      const {rowCount} = await db.query(`
        insert into public.rl_jobs (id,user_id,task_id,language,status,source_code,source_hash,created_at,finished_at,report)
        select id,$1,task_id,language,status,'synthetic history fixture',
               encode(extensions.digest('synthetic history fixture','sha256'),'hex'),created_at,
               case when status<>'running' then created_at + interval '1 second' end,report
          from jsonb_to_recordset($2::jsonb) as fixture(id uuid,task_id text,language text,status text,created_at timestamptz,report jsonb)
      `,[userId,JSON.stringify(data)]);
      assert.equal(rowCount,count);
      // Preserve PostgreSQL's exact timestamps instead of node-postgres's millisecond JS Dates.
      const {rows} = await db.query(`
        select id,task_id,language,status,to_jsonb(created_at) as created_at,report
          from public.rl_jobs where user_id=$1 order by created_at desc,id desc
      `,[userId]);
      assert.deepEqual(rows.map(row=>row.id),data.map(row=>row.id));
      accounts.push({rows});
    }
    for(const boundary of [20,40,60,80]) {
      const rows = accounts[0].rows;
      assert.equal(rows[boundary-1].created_at,rows[boundary].created_at);
    }
    await db.query('commit');
    return {accounts};
  } catch(error) {
    await db.query('rollback');
    throw error;
  }
}
