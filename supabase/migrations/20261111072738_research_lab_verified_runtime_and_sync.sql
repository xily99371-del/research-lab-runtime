create schema if not exists rl_private;
revoke all on schema rl_private from public, anon;
grant usage on schema rl_private to authenticated;
create table if not exists rl_private.runtime_settings (id integer primary key check(id=1), signing_key text not null);
alter table rl_private.runtime_settings enable row level security;
revoke all on rl_private.runtime_settings from public, anon, authenticated;
insert into rl_private.runtime_settings(id,signing_key) values(1,encode(extensions.gen_random_bytes(32),'hex')) on conflict(id) do nothing;
create table if not exists public.course_catalog (id text primary key, title text not null, track text not null, content jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now());
alter table public.course_catalog enable row level security;
revoke all on public.course_catalog from anon, authenticated;
grant select on public.course_catalog to anon, authenticated;
create policy course_catalog_read on public.course_catalog for select to anon, authenticated using(true);
create table if not exists public.rl_jobs (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 task_id text not null, language text not null check(language in ('python','cpp','ros2_python')),
 source_code text not null check(octet_length(source_code)<=64000), source_hash text not null,
 status text not null default 'running' check(status in ('running','passed','failed','error','timeout')),
 report jsonb not null default '{}'::jsonb, created_at timestamptz not null default now(), finished_at timestamptz
);
create index if not exists rl_jobs_user_time on public.rl_jobs(user_id,created_at desc);
create index if not exists rl_jobs_running on public.rl_jobs(created_at) where status='running';
alter table public.rl_jobs enable row level security;
revoke all on public.rl_jobs from public, anon, authenticated;
grant select on public.rl_jobs to authenticated;
create policy rl_jobs_read_own on public.rl_jobs for select to authenticated using((select auth.uid())=user_id);
create or replace function public.rl_save_workspace(p_payload jsonb,p_expected bigint)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.user_workspace; uid uuid:=auth.uid();
begin
 if uid is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>2000000 then raise exception 'Invalid workspace payload'; end if;
 if p_expected=0 then
  insert into public.user_workspace(user_id,payload,version,updated_at) values(uid,p_payload,1,now()) on conflict(user_id) do nothing returning * into r;
 else
  update public.user_workspace set payload=p_payload,version=version+1,updated_at=now() where user_id=uid and version=p_expected returning * into r;
 end if;
 if r.user_id is not null then return jsonb_build_object('ok',true,'version',r.version,'updated_at',r.updated_at); end if;
 select * into r from public.user_workspace where user_id=uid;
 return jsonb_build_object('ok',false,'conflict',true,'payload',coalesce(r.payload,'{}'::jsonb),'version',coalesce(r.version,0));
end $$;
revoke all on function public.rl_save_workspace(jsonb,bigint) from public,anon;
grant execute on function public.rl_save_workspace(jsonb,bigint) to authenticated;
create or replace function rl_private.claim_job(p_task text,p_language text,p_source text)
returns uuid language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); job uuid;
begin
 if uid is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_language not in ('python','cpp','ros2_python') or p_task not in ('two_sum','parentheses','bfs','attention','astar','ros_topic','ros_service','ros_tf','ros_action') then raise exception 'Unsupported task'; end if;
 if octet_length(p_source)>64000 or length(p_source)=0 then raise exception 'Invalid source'; end if;
 perform pg_catalog.pg_advisory_xact_lock(782341119);
 update public.rl_jobs set status='timeout',finished_at=now(),report='{"error":"Runner lease expired"}'::jsonb where status='running' and created_at < now()-interval '180 seconds';
 if exists(select 1 from public.rl_jobs where user_id=uid and status='running') then raise exception 'A submission is already running'; end if;
 if (select count(*) from public.rl_jobs where status='running')>=4 then raise exception 'Runner busy; retry shortly'; end if;
 if (select count(*) from public.rl_jobs where user_id=uid and created_at>now()-interval '1 hour')>=30 then raise exception 'Hourly submission limit reached'; end if;
 if (select count(*) from public.rl_jobs where user_id=uid and created_at>now()-interval '1 minute')>=6 then raise exception 'Please slow down'; end if;
 insert into public.rl_jobs(user_id,task_id,language,source_code,source_hash)
 values(uid,p_task,p_language,p_source,encode(extensions.digest(p_source,'sha256'),'hex')) returning id into job;
 return job;
end $$;
create or replace function rl_private.finish_job(p_id uuid,p_payload text,p_signature text)
returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); k text; r jsonb; expected text;
begin
 if uid is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if octet_length(p_payload)>200000 then raise exception 'Report too large'; end if;
 select signing_key into k from rl_private.runtime_settings where id=1;
 expected:=encode(extensions.hmac(convert_to(p_id::text||':'||p_payload,'UTF8'),decode(k,'hex'),'sha256'),'hex');
 if p_signature is null or p_signature<>expected then raise exception 'Invalid report signature' using errcode='42501'; end if;
 r:=p_payload::jsonb;
 if jsonb_typeof(r)<>'object' or r->>'status' not in ('passed','failed','error','timeout') then raise exception 'Invalid report'; end if;
 update public.rl_jobs set status=r->>'status',report=r,finished_at=now() where id=p_id and user_id=uid and status='running';
 return found;
end $$;
revoke all on function rl_private.claim_job(text,text,text),rl_private.finish_job(uuid,text,text) from public,anon;
grant execute on function rl_private.claim_job(text,text,text),rl_private.finish_job(uuid,text,text) to authenticated;
create or replace function public.rl_claim_job(p_task text,p_language text,p_source text)
returns uuid language sql security invoker set search_path='' as $$select rl_private.claim_job(p_task,p_language,p_source)$$;
create or replace function public.rl_finish_job(p_id uuid,p_payload text,p_signature text)
returns boolean language sql security invoker set search_path='' as $$select rl_private.finish_job(p_id,p_payload,p_signature)$$;
revoke all on function public.rl_claim_job(text,text,text),public.rl_finish_job(uuid,text,text) from public,anon;
grant execute on function public.rl_claim_job(text,text,text),public.rl_finish_job(uuid,text,text) to authenticated;
