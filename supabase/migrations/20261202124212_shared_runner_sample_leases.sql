-- Sample runs have no grading history. Their short-lived receipts account for shared capacity.
create table rl_private.sample_leases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash bytea not null check (octet_length(token_hash) = 32),
  started_at timestamptz not null default clock_timestamp(),
  released_at timestamptz
);
alter table rl_private.sample_leases enable row level security;
revoke all on table rl_private.sample_leases from public, anon, authenticated;
create index sample_leases_user_time on rl_private.sample_leases(user_id, started_at);
create index sample_leases_time on rl_private.sample_leases(started_at);
create index rl_jobs_pending_runner_release on public.rl_jobs(created_at) include (user_id)
  where status <> 'running' and report @> '{"runner_release_pending":true}'::jsonb;

-- Called by the two private SECURITY DEFINER claim functions in the same transaction as their insert.
create function rl_private.admit_runner(p_task text, p_language text, p_sample boolean)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  checked_at timestamptz;
  running_user integer;
  running_global integer;
  starts_minute integer;
  starts_hour integer;
  ros_tasks constant text[] := array['ros_topic', 'ros_service', 'ros_tf', 'ros_action'];
  algorithm_tasks constant text[] := array[
    'two_sum', 'parentheses', 'bfs', 'attention', 'astar',
    'binary_search', 'dijkstra', 'knapsack', 'merge_intervals', 'top_k',
    'max_subarray', 'union_find', 'lcs', 'topological_sort', 'coin_change',
    'lis', 'sliding_window_max', 'kmp', 'matrix_multiply', 'interval_scheduling',
    'connected_components', 'edit_distance', 'softmax', 'linear_regression_step', 'binary_cross_entropy',
    'confusion_matrix', 'batch_norm_inference', 'conv2d_valid', 'kmeans_assign', 'iou_xyxy',
    'nms', 'project_point', 'unproject_point', 'homography_apply', 'stereo_depth',
    'chamfer_distance', 'voxel_downsample', 'fps', 'knn_points', 'rigid_transform',
    'plane_residual', 'point_centroid', 'transform_points', 'bbox3d_iou', 'depth_to_pointcloud',
    'tokenize_greedy', 'rotary_pair', 'kv_cache_bytes', 'contrastive_loss', 'quaternion_rotate',
    'occupancy_grid_index', 'ekf_scalar_update', 'path_length', 'recall_at_k', 'average_precision',
    'paired_mean_difference', 'three_sum', 'longest_substring', 'product_except_self', 'container_water',
    'move_zeroes', 'rotate_array', 'valid_anagram', 'group_anagrams', 'longest_palindrome',
    'subarray_sum', 'min_stack', 'daily_temperatures', 'reverse_linked_list', 'merge_two_lists',
    'linked_list_cycle', 'remove_nth_from_end', 'reorder_list', 'max_depth_tree', 'invert_tree',
    'level_order_tree', 'validate_bst', 'kth_smallest_bst', 'tree_diameter', 'lowest_common_ancestor',
    'number_of_islands', 'rotting_oranges', 'course_schedule', 'subsets', 'permutations',
    'combination_sum', 'word_search', 'search_rotated', 'find_min_rotated', 'kth_largest',
    'merge_sorted_array', 'climbing_stairs', 'house_robber', 'unique_paths', 'decode_ways',
    'jump_game'
  ];
begin
  if uid is null or coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'is_anonymous', 'false') = 'true' then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_task is null or p_task <> all(algorithm_tasks || ros_tasks) then
    raise exception 'Unsupported task' using errcode = '22023';
  end if;
  if p_language is null or
     (p_task = any(ros_tasks) and (p_sample or p_language <> 'ros2_python')) or
     (p_task = any(algorithm_tasks) and p_language not in ('python','cpp')) then
    raise exception 'Task and language do not match' using errcode = '22023';
  end if;

  -- A transaction-wide snapshot would miss the preceding lock holder's newly committed claim.
  if current_setting('transaction_isolation') not in ('read committed','read uncommitted') then
    raise exception 'Runner admission requires READ COMMITTED' using errcode = '25001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(782341119);
  checked_at := clock_timestamp();
  update public.rl_jobs
     set status = 'timeout', finished_at = checked_at, report = '{"error":"Runner lease expired"}'::jsonb
   where status = 'running' and created_at <= checked_at - interval '180 seconds';
  -- Keep released and expired receipts throughout the hourly counting window.
  delete from rl_private.sample_leases where started_at <= checked_at - interval '1 hour';

  select count(*), count(*) filter (where user_id = uid) into running_global, running_user
  from (
    select user_id from public.rl_jobs where status = 'running'
    union all
    select user_id from public.rl_jobs
     where status <> 'running' and report @> '{"runner_release_pending":true}'::jsonb
       and created_at > checked_at - interval '180 seconds'
    union all
    select user_id from rl_private.sample_leases
     where released_at is null and started_at > checked_at - interval '180 seconds'
  ) as active;
  if running_user >= 1 then
    raise exception 'A submission is already running' using errcode = 'PGR01';
  end if;
  if running_global >= 4 then
    raise exception 'Runner busy; retry shortly' using errcode = 'PGR01';
  end if;

  select count(*), count(*) filter (where started > checked_at - interval '1 minute')
    into starts_hour, starts_minute
  from (
    select created_at as started from public.rl_jobs
     where user_id = uid and created_at > checked_at - interval '1 hour'
    union all
    select started_at from rl_private.sample_leases
     where user_id = uid and started_at > checked_at - interval '1 hour'
  ) as recent;
  if starts_hour >= 30 then
    raise exception 'Hourly submission limit reached' using errcode = 'PGR01';
  end if;
  if starts_minute >= 6 then
    raise exception 'Please slow down' using errcode = 'PGR01';
  end if;
  return uid;
end
$$;
revoke all on function rl_private.admit_runner(text,text,boolean) from public, anon, authenticated;

create or replace function rl_private.claim_job(p_task text, p_language text, p_source text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
  job uuid;
begin
  if p_source is null or octet_length(p_source) > 64000 or length(p_source) = 0 then
    raise exception 'Invalid source' using errcode = '22023';
  end if;
  uid := rl_private.admit_runner(p_task, p_language, false);
  insert into public.rl_jobs(user_id, task_id, language, source_code, source_hash, created_at)
  values (uid, p_task, p_language, p_source, encode(extensions.digest(p_source,'sha256'),'hex'), clock_timestamp())
  returning id into job;
  return job;
end
$$;

create function rl_private.claim_sample(p_task text, p_language text, p_token_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
  lease uuid;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid lease token digest' using errcode = '22023';
  end if;
  uid := rl_private.admit_runner(p_task, p_language, true);
  insert into rl_private.sample_leases(user_id, token_hash)
  values (uid, decode(p_token_hash, 'hex')) returning id into lease;
  return lease;
end
$$;

create function rl_private.release_sample(p_id uuid, p_token text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'is_anonymous', 'false') = 'true' then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return false; end if;
  update rl_private.sample_leases
     set released_at = coalesce(released_at, clock_timestamp())
   where id = p_id and user_id = uid and token_hash = extensions.digest(p_token,'sha256');
  return found;
end
$$;

create function public.rl_claim_sample(p_task text, p_language text, p_token_hash text)
returns uuid language sql security invoker set search_path = '' as $$
  select rl_private.claim_sample(p_task, p_language, p_token_hash)
$$;
create function public.rl_release_sample(p_id uuid, p_token text)
returns boolean language sql security invoker set search_path = '' as $$
  select rl_private.release_sample(p_id, p_token)
$$;

revoke all on function rl_private.claim_sample(text,text,text), rl_private.release_sample(uuid,text),
  public.rl_claim_sample(text,text,text), public.rl_release_sample(uuid,text) from public, anon;
grant execute on function rl_private.claim_sample(text,text,text), rl_private.release_sample(uuid,text),
  public.rl_claim_sample(text,text,text), public.rl_release_sample(uuid,text) to authenticated;
