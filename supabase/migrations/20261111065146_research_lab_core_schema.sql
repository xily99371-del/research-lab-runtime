create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_workspace (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);

create table if not exists public.course_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  unit_id text not null,
  theory_passed boolean not null default false,
  implementation_passed boolean not null default false,
  research_transfer_passed boolean not null default false,
  notes text not null default '',
  updated_at timestamptz not null default now(),
  primary key(user_id, unit_id)
);

create table if not exists public.code_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  problem_id text not null,
  language text not null check (language in ('python','cpp','ros2_python')),
  source_code text not null,
  status text not null default 'queued' check (status in ('queued','running','passed','failed','timeout','error')),
  score numeric(5,2) not null default 0 check (score >= 0 and score <= 100),
  result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.research_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  track text not null,
  question text not null default '',
  method text not null default '',
  result text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.paper_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  venue text not null default '',
  note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.weekly_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  planned_hours numeric(6,2) not null default 0,
  done boolean not null default false,
  week_start date not null default date_trunc('week', now())::date,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.user_workspace enable row level security;
alter table public.course_progress enable row level security;
alter table public.code_submissions enable row level security;
alter table public.research_records enable row level security;
alter table public.paper_notes enable row level security;
alter table public.weekly_tasks enable row level security;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles for select to authenticated using ((select auth.uid()) = id);
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

do $$
declare t text;
begin
 foreach t in array array['user_workspace','course_progress','code_submissions','research_records','paper_notes','weekly_tasks'] loop
   execute format('drop policy if exists %I on public.%I', t||'_select_own',t);
   execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t||'_select_own',t);
   execute format('drop policy if exists %I on public.%I', t||'_insert_own',t);
   execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t||'_insert_own',t);
   execute format('drop policy if exists %I on public.%I', t||'_update_own',t);
   execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t||'_update_own',t);
   execute format('drop policy if exists %I on public.%I', t||'_delete_own',t);
   execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t||'_delete_own',t);
 end loop;
end $$;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.user_workspace, public.course_progress, public.code_submissions, public.research_records, public.paper_notes, public.weekly_tasks to authenticated;

create index if not exists code_submissions_user_created_idx on public.code_submissions(user_id, created_at desc);
create index if not exists research_records_user_updated_idx on public.research_records(user_id, updated_at desc);
create index if not exists paper_notes_user_created_idx on public.paper_notes(user_id, created_at desc);
create index if not exists weekly_tasks_user_week_idx on public.weekly_tasks(user_id, week_start);
