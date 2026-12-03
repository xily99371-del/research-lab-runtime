-- Incremental migration for the existing Research Lab database.
-- CREATE OR REPLACE retains the deployed owner and EXECUTE grants.
do $$
begin
  perform 'rl_private.claim_job(text,text,text)'::regprocedure,
          'public.rl_claim_job(text,text,text)'::regprocedure;
end;
$$;

create or replace function rl_private.claim_job(p_task text, p_language text, p_source text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  uid uuid := auth.uid();
  job uuid;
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
  if uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_task is null or p_task <> all(algorithm_tasks || ros_tasks) then
    raise exception 'Unsupported task';
  end if;
  if p_language is null
      or (p_task = any(ros_tasks) and p_language <> 'ros2_python')
      or (p_task = any(algorithm_tasks) and p_language not in ('python','cpp')) then
    raise exception 'Task and language do not match';
  end if;
  if p_source is null or octet_length(p_source) > 64000 or length(p_source) = 0 then
    raise exception 'Invalid source';
  end if;

  -- Keep the existing cross-user lock, lease expiry and rolling quotas.
  perform pg_catalog.pg_advisory_xact_lock(782341119);
  update public.rl_jobs
     set status = 'timeout', finished_at = now(), report = '{"error":"Runner lease expired"}'::jsonb
   where status = 'running' and created_at < now() - interval '180 seconds';
  if exists(select 1 from public.rl_jobs where user_id = uid and status = 'running') then
    raise exception 'A submission is already running';
  end if;
  if (select count(*) from public.rl_jobs where status = 'running') >= 4 then
    raise exception 'Runner busy; retry shortly';
  end if;
  if (select count(*) from public.rl_jobs where user_id = uid and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Hourly submission limit reached';
  end if;
  if (select count(*) from public.rl_jobs where user_id = uid and created_at > now() - interval '1 minute') >= 6 then
    raise exception 'Please slow down';
  end if;

  insert into public.rl_jobs(user_id, task_id, language, source_code, source_hash)
  values (uid, p_task, p_language, p_source, encode(extensions.digest(p_source,'sha256'),'hex'))
  returning id into job;
  return job;
end;
$function$;
