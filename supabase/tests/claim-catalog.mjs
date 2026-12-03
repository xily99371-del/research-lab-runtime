// Generate a rollback-only fixture for an empty PostgreSQL database with pgcrypto.
// node supabase/tests/claim-catalog.mjs | psql -X -v ON_ERROR_STOP=1 -d grader_test
import {pathToFileURL} from 'node:url';
import {readdir, readFile} from 'node:fs/promises';
import {ALGORITHMS, ROS} from '../../web/lib/tasks.js';

const directory = new URL('../migrations/', import.meta.url);
const files = (await readdir(directory)).filter(name => name.endsWith('.sql')).sort();
const migrations = await Promise.all(files.map(name => readFile(new URL(name, directory), 'utf8')));
const values = [...ALGORITHMS.flatMap(id => [[id,'python'], [id,'cpp']]), ...ROS.map(id => [id,'ros2_python'])];
for (const pair of values) if (!pair.every(s => /^[a-z0-9_]+$/.test(s))) throw Error('Invalid catalog ID');
const pairs = values.map(([id, language]) => "('" + id + "','" + language + "')").join(',\n');
export const bootstrap = `
-- Intentionally require fresh schemas. A populated Supabase database cannot run this fixture.
create schema auth;
create schema extensions;
create extension pgcrypto with schema extensions;
create role anon;
create role authenticated;
grant usage on schema auth to authenticated, anon;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

${migrations.join('\n')}

insert into auth.users values ('10000000-0000-4000-8000-000000000001'), ('10000000-0000-4000-8000-000000000002');

`;

export const checks = `
do $test$
declare
  candidate record;
  new_id uuid;
begin
  begin
    perform public.rl_claim_job('two_sum', 'python', 'answer');
    raise exception 'accepted unsigned user';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
  for candidate in select * from (values ${pairs}) as registry(task, lang) loop
    new_id := public.rl_claim_job(candidate.task, candidate.lang, 'answer');
    if not exists(select 1 from public.rl_jobs where id=new_id and task_id=candidate.task
      and user_id=auth.uid() and language=candidate.lang and status='running'
      and source_hash=encode(extensions.digest('answer','sha256'),'hex')) then
      raise exception 'incorrect admitted job % %', candidate.task, candidate.lang;
    end if;
    delete from public.rl_jobs where id=new_id;
  end loop;
  for candidate in select * from (values
    ('unknown_task','cpp','Unsupported task'),
    ('ros_topic','python','Task and language do not match'),
    ('two_sum','ros2_python','Task and language do not match')
  ) as rejected(task, lang, expected) loop
    begin
      perform public.rl_claim_job(candidate.task, candidate.lang, 'answer');
      raise exception 'accepted unsupported pair';
    exception when invalid_parameter_value then
      if sqlerrm <> candidate.expected then raise; end if;
    end;
  end loop;
  perform public.rl_claim_job('two_sum', 'python', 'answer');
  begin
    perform public.rl_claim_job('two_sum', 'python', 'answer');
    raise exception 'accepted concurrent user submission';
  exception when sqlstate 'PGR01' then
    if sqlerrm <> 'A submission is already running' then raise; end if;
  end;
end;
$test$;

-- All following workspaces, jobs and signing material belong to this ephemeral fixture.
select set_config('test.job_id', id::text, true) from public.rl_jobs;
select set_config('test.report', '{"status":"passed","score":100}', true);
select set_config('test.signature', encode(extensions.hmac(
  convert_to(current_setting('test.job_id') || ':' || current_setting('test.report'),'UTF8'),
  decode(signing_key,'hex'), 'sha256'),'hex'), true) from rl_private.runtime_settings where id=1;

set local role authenticated;
do $roles$
declare
  id uuid := current_setting('test.job_id')::uuid;
  payload text := current_setting('test.report');
  signature text := current_setting('test.signature');
  result jsonb;
begin
  if has_table_privilege(current_user,'rl_private.runtime_settings','select') or
     has_table_privilege(current_user,'public.rl_jobs','update') or
     has_function_privilege('anon','public.rl_passed_task_ids()','execute') then
    raise exception 'unexpected client privilege';
  end if;
  result := public.rl_save_workspace('{"notes":"learner A"}', 0);
  if result->>'ok' <> 'true' then raise exception 'initial workspace save failed'; end if;
  begin
    perform public.rl_finish_job(id, payload, 'invalid-test-signature');
    raise exception 'invalid signature was accepted';
  exception when insufficient_privilege then null;
  end;
  if not public.rl_finish_job(id, payload, signature) then raise exception 'signed finish failed'; end if;
  if public.rl_finish_job(id, payload, signature) then raise exception 'settled twice'; end if;
  if public.rl_passed_task_ids() is distinct from array['two_sum'] then raise exception 'incorrect passed summary'; end if;
  perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
  if exists(select 1 from public.user_workspace) or exists(select 1 from public.rl_jobs)
     or public.rl_passed_task_ids() is distinct from array[]::text[] then
    raise exception 'another account can see private work';
  end if;
  result := public.rl_save_workspace('{"notes":"learner B"}', 0);
  if result->>'ok' <> 'true' then raise exception 'second workspace save failed'; end if;
  perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
  if (select count(*) from public.user_workspace) <> 1 or
     (select w.payload->>'notes' from public.user_workspace w) is distinct from 'learner A' then
    raise exception 'workspace isolation failed';
  end if;
end;
$roles$;
reset role;
insert into public.rl_jobs(user_id,task_id,language,source_code,source_hash,status,created_at)
select auth.uid(),'two_sum','python','fixture','fixture','failed',now()+make_interval(secs=>n)
from generate_series(1,81) n;
set local role authenticated;
do $archive$
begin
  if exists(select from (select status from public.rl_jobs order by created_at desc limit 80) recent where status='passed')
     or public.rl_passed_task_ids() is distinct from array['two_sum'] then
    raise exception 'archived passing attempt lost';
  end if;
end;
$archive$;
reset role;

-- These rows are owned fixtures in the fresh test database.
delete from public.rl_jobs;
insert into auth.users values ('10000000-0000-4000-8000-000000000003'),
  ('10000000-0000-4000-8000-000000000004'), ('10000000-0000-4000-8000-000000000005');
select set_config('test.sample_hash', encode(extensions.digest(repeat('a',64), 'sha256'),'hex'), true);
set local role authenticated;
do $lease$
declare
  alice constant text := '10000000-0000-4000-8000-000000000001';
  bob constant text := '10000000-0000-4000-8000-000000000002';
  digest_hex text := current_setting('test.sample_hash');
  token text := repeat('a',64);
  lease uuid;
begin
  if has_table_privilege(current_user, 'rl_private.sample_leases', 'select,insert,update,delete,truncate')
      or has_function_privilege('anon','public.rl_claim_sample(text,text,text)','execute')
      or has_function_privilege('anon','public.rl_release_sample(uuid,text)','execute')
      or has_function_privilege(current_user,'rl_private.admit_runner(text,text,boolean)','execute') then
    raise exception 'unexpected sample lease privilege';
  end if;
  perform set_config('request.jwt.claim.sub', alice, true);
  lease := public.rl_claim_sample('two_sum','python',digest_hex);
  perform set_config('request.jwt.claims','{"is_anonymous":true}',true);
  begin
    perform public.rl_release_sample(lease, token);
    raise exception 'anonymous session could release sample';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.rl_claim_sample('two_sum','cpp',digest_hex);
    raise exception 'anonymous session could claim sample';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims','{}',true);
  if exists(select 1 from public.rl_jobs) or cardinality(public.rl_passed_task_ids()) <> 0 then
    raise exception 'sample created grading history';
  end if;
  if public.rl_release_sample(lease, repeat('b',64)) then raise exception 'incorrect capability accepted'; end if;
  perform set_config('request.jwt.claim.sub', bob, true);
  if public.rl_release_sample(lease, token) then raise exception 'wrong account could release a sample'; end if;
  perform set_config('request.jwt.claim.sub', alice, true);
  begin
    perform public.rl_claim_job('two_sum','cpp','fixture');
    raise exception 'sample and formal claim did not share the user slot';
  exception when sqlstate 'PGR01' then
    if sqlerrm <> 'A submission is already running' then raise; end if;
  end;
  if not public.rl_release_sample(lease, token) or not public.rl_release_sample(lease, token) then
    raise exception 'release and retry should acknowledge the same lease';
  end if;
  perform public.rl_claim_job('two_sum','cpp','fixture');
  begin
    perform public.rl_claim_sample('two_sum','python',digest_hex);
    raise exception 'formal job and sample claim did not share the user slot';
  exception when sqlstate 'PGR01' then
    if sqlerrm <> 'A submission is already running' then raise; end if;
  end;
  begin
    perform public.rl_claim_sample('ros_topic','ros2_python',digest_hex);
    raise exception 'unexpected ROS sample accepted';
  exception when invalid_parameter_value then null;
  end;
end;
$lease$;
reset role;
delete from public.rl_jobs;
delete from rl_private.sample_leases;

-- A finished, signed result is available even while its runtime release is uncertain.
select set_config('test.pending_job', public.rl_claim_job('two_sum','python','fixture')::text,true);
select set_config('test.pending_report','{"status":"passed","score":100,"runner_release_pending":true}',true);
select set_config('test.pending_signature',encode(extensions.hmac(
  convert_to(current_setting('test.pending_job') || ':' || current_setting('test.pending_report'),'UTF8'),
  decode(signing_key,'hex'),'sha256'),'hex'),true) from rl_private.runtime_settings where id=1;
set local role authenticated;
do $pending$
begin
  if not public.rl_finish_job(current_setting('test.pending_job')::uuid,
      current_setting('test.pending_report'),current_setting('test.pending_signature')) then
    raise exception 'signed result with unconfirmed runner cleanup did not settle';
  end if;
  if not exists(select 1 from public.rl_jobs where id=current_setting('test.pending_job')::uuid
      and status='passed' and report=current_setting('test.pending_report')::jsonb)
      or public.rl_passed_task_ids() is distinct from array['two_sum'] then
    raise exception 'signed pending result missing from account history';
  end if;
  begin
    perform public.rl_claim_sample('two_sum','cpp',current_setting('test.sample_hash'));
    raise exception 'pending formal cleanup allowed another sample';
  exception when sqlstate 'PGR01' then
    if sqlerrm <> 'A submission is already running' then raise; end if;
  end;
  begin
    perform public.rl_claim_job('two_sum','cpp','fixture');
    raise exception 'pending formal cleanup allowed another full submission';
  exception when sqlstate 'PGR01' then
    if sqlerrm <> 'A submission is already running' then raise; end if;
  end;
end;
$pending$;
reset role;
-- One pending formal release, one running job and two samples fill four distinct slots.
insert into public.rl_jobs(user_id,task_id,language,source_code,source_hash)
values ('10000000-0000-4000-8000-000000000002','two_sum','python','fixture','fixture');
insert into rl_private.sample_leases(user_id,token_hash)
values ('10000000-0000-4000-8000-000000000003',decode(current_setting('test.sample_hash'),'hex'));
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000004', true);
select public.rl_claim_sample('two_sum','cpp',current_setting('test.sample_hash'));
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000005', true);
set local role authenticated;
do $global$
begin
  begin
    perform public.rl_claim_sample('two_sum','cpp',current_setting('test.sample_hash'));
    raise exception 'global mixed capacity exceeded';
  exception when sqlstate 'PGR01' then
    if sqlerrm <> 'Runner busy; retry shortly' then raise; end if;
  end;
end;
$global$;
reset role;

-- Advance only the claim times. The signed result was just settled and must stay passed.
update rl_private.sample_leases set started_at = now() - interval '181 seconds';
update public.rl_jobs set created_at = now() - interval '181 seconds';
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
set local role authenticated;
do $expired$
declare lease uuid;
begin
  lease := public.rl_claim_sample('two_sum','cpp',current_setting('test.sample_hash'));
  if not public.rl_release_sample(lease,repeat('a',64)) then raise exception 'reclaimed sample not released'; end if;
  perform public.rl_claim_job('two_sum','python','fixture');
  if not exists(select 1 from public.rl_jobs where id=current_setting('test.pending_job')::uuid
      and status='passed' and report=current_setting('test.pending_report')::jsonb)
      or public.rl_passed_task_ids() is distinct from array['two_sum'] then
    raise exception 'expiry overwrote a signed result';
  end if;
end;
$expired$;
reset role;
do $cleanup$
begin
  if (select count(*) from public.rl_jobs where status='timeout') <> 1 or
     (select count(*) from rl_private.sample_leases) <> 3 then raise exception 'lease expiry accounting changed'; end if;
end;
$cleanup$;

delete from public.rl_jobs;
delete from rl_private.sample_leases;
-- Five completed jobs plus one released sample use the account's entire minute budget.
insert into public.rl_jobs(user_id,task_id,language,source_code,source_hash,status)
select auth.uid(),'two_sum','python','fixture','fixture','failed' from generate_series(1,5);
set local role authenticated;
do $minute$
declare
  token text := repeat('a',64);
  lease uuid;
begin
  lease := public.rl_claim_sample('two_sum','python',current_setting('test.sample_hash'));
  perform public.rl_release_sample(lease,token);
  begin
    perform public.rl_claim_job('two_sum','python','fixture');
    raise exception 'released sample did not count toward the minute quota';
  exception when sqlstate 'PGR01' then
    if sqlerrm <> 'Please slow down' then raise; end if;
  end;
end;
$minute$;
reset role;
-- Leave 15 formal starts and 15 released sample starts in this hour, outside the last minute.
delete from public.rl_jobs;
delete from rl_private.sample_leases;
insert into public.rl_jobs(user_id,task_id,language,source_code,source_hash,status,created_at)
select auth.uid(),'two_sum','python','fixture','fixture','failed',now()-interval '10 minutes' from generate_series(1,15);
insert into rl_private.sample_leases(user_id,token_hash,started_at,released_at)
select auth.uid(),decode(current_setting('test.sample_hash'),'hex'),now()-interval '10 minutes',now()-interval '9 minutes' from generate_series(1,15);
set local role authenticated;
do $hour$
begin
  begin
    perform public.rl_claim_sample('two_sum','cpp',current_setting('test.sample_hash'));
    raise exception 'combined hourly limit exceeded';
  exception when sqlstate 'PGR01' then
    if sqlerrm <> 'Hourly submission limit reached' then raise; end if;
  end;
end;
$hour$;
reset role;
update rl_private.sample_leases set started_at=now()-interval '61 minutes', released_at=now()-interval '60 minutes';
select public.rl_claim_sample('two_sum','cpp',current_setting('test.sample_hash'));
do $retention$
begin
  if (select count(*) from rl_private.sample_leases) <> 1 then raise exception 'old sample receipts not pruned'; end if;
end;
$retention$;
`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write('begin;\n' + bootstrap + checks + 'rollback;\n');
}
