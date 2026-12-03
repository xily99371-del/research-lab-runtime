// Fixed solutions for compiling and running the two learner-facing retake downloads.
export const CPP_REPEAT_SOLUTIONS = {
  'search-vpr-v1': {
    filename:'min_checks.cpp',
    code:`std::vector<int> min_checks(int n, const std::vector<std::array<int,3>>& links,
                            const std::vector<int>& starts) {
  std::vector<std::vector<std::pair<int,int>>> graph(n);
  for (const auto& [from, to, cost] : links) graph[from].emplace_back(to, cost);

  std::deque<std::pair<int,int>> pending;
  std::vector<int> distance(n, -1);
  for (int start : starts) {
    if (distance[start] != -1) continue;
    distance[start] = 0;
    pending.emplace_back(start, 0);
  }
  while (!pending.empty()) {
    const auto [from, cost] = pending.front();
    pending.pop_front();
    if (cost != distance[from]) continue;
    for (const auto& [to, weight] : graph[from]) {
      const int next = cost + weight;
      if (distance[to] != -1 && next >= distance[to]) continue;
      distance[to] = next;
      if (weight == 0) pending.emplace_front(to, next);
      else pending.emplace_back(to, next);
    }
  }
  return distance;
}`
  },
  'camera-deadline-v1': {
    filename:'latest_waiting.cpp',
    code:`std::vector<long long> latest_waiting(const std::vector<std::pair<long long,long long>>& frames) {
  std::vector<long long> finish(frames.size(), -1);
  long long busyUntil = 0;
  int waiting = -1;
  for (int i = 0; i < static_cast<int>(frames.size()); ++i) {
    const auto [arrival, duration] = frames[i];
    if (waiting >= 0 && busyUntil <= arrival) {
      busyUntil += frames[waiting].second;
      finish[waiting] = busyUntil;
      waiting = -1;
    }
    if (busyUntil <= arrival) {
      busyUntil = arrival + duration;
      finish[i] = busyUntil;
    } else {
      waiting = i;
    }
  }
  if (waiting >= 0) finish[waiting] = busyUntil + frames[waiting].second;
  return finish;
}`
  }
};
