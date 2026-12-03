-- The history UI paginates submissions. Completion survives that display window.
create index if not exists rl_jobs_passed_by_user_task
  on public.rl_jobs (user_id, task_id) where status = 'passed';

create or replace function public.rl_passed_task_ids()
returns text[]
language sql stable security invoker set search_path = ''
as $$
  select coalesce(array_agg(distinct task_id order by task_id), array[]::text[])
  from public.rl_jobs
  where user_id = (select auth.uid()) and status = 'passed';
$$;
revoke all on function public.rl_passed_task_ids() from public, anon;
grant execute on function public.rl_passed_task_ids() to authenticated;
