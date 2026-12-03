revoke all privileges on table public.profiles,public.user_workspace,public.course_progress,public.code_submissions,public.research_records,public.paper_notes,public.weekly_tasks,public.rl_jobs from anon;
revoke truncate,references,trigger on table public.profiles,public.user_workspace,public.course_progress,public.code_submissions,public.research_records,public.paper_notes,public.weekly_tasks,public.rl_jobs from authenticated;
revoke insert,update,delete on table public.rl_jobs from authenticated;
grant select on table public.rl_jobs to authenticated;
