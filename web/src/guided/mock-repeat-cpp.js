// The object keys identify the original subject. Each retake supplies its own programming and oral questions.
export const CPP_REPEAT_PAPERS = {
  'search-vpr-v1': {
    filename:'min_checks.cpp',
    brief:'求有向候选图的最少复核次数，再判断零代价连通性如何影响检索重排。',
    task:'实现 min_checks(n, links, starts)。图中有 n 张候选图像，编号从 0 到 n−1。每条有向边 (u,v,w) 表示可以由 u 到 v，w=0 表示已有几何验证，w=1 表示还需要一次复核。从任一起点出发，返回抵达每张图像所需的最少复核次数。起点自身为 0，不可达为 −1。\n\n边按输入给定的方向通行。允许重边、自环、重复起点和空起点集。所有编号有效，n、边数 m 和给定起点数 s 各不超过 2×10⁵。要求总时间 O(n+m+s)。',
    example:'起点是 0。边为 0→1（1）、0→2（0）、2→1（0）、1→3（1）、4→0（0），括号里是复核次数。返回 [0,0,0,1,-1]。从 0 经 2 到 1 虽多走一步，却省下一次复核。',
    signature:'std::vector<int> min_checks(int n, const std::vector<std::array<int,3>>& links, const std::vector<int>& starts)',
    preamble:'#include <array>\n#include <cassert>\n#include <deque>\n#include <iostream>\n#include <utility>\n#include <vector>\n',
    checks:`int main() {
  using V = std::vector<int>;
  assert(min_checks(5, {{0,1,1},{0,2,0},{2,1,0},{1,3,1},{4,0,0}}, {0})
         == V({0,0,0,1,-1}));
  assert(min_checks(4, {{0,1,1},{0,1,0},{1,0,0},{1,1,0},{1,2,1},{3,2,0}}, {0,3,3})
         == V({0,0,0,0}));
  assert(min_checks(4, {{1,0,0},{1,2,1},{2,3,0}}, {0}) == V({0,-1,-1,-1}));
  assert(min_checks(4, {{0,1,1},{1,2,1},{2,3,1}}, {0}) == V({0,1,2,3}));
  assert(min_checks(3, {{0,1,0}}, {}) == V({-1,-1,-1}));
  assert(min_checks(1, {}, {0,0}) == V({0}));
  assert(min_checks(0, {}, {}).empty());
  std::cout << "OK\\n";
}`,
    oral:'图中只有 0→1（0）、1→0（0）、1→2（1）三条边。从 0 到 2，最低复核次数是多少？如果允许重复经过顶点，达到这个最低次数的走法有多少种？你的实现如何处理这个环？',
    rubric:'最低为 1，因为进入 2 必须走代价为 1 的边。可以在 0 和 1 之间往返任意次再去 2，因此最优走法无穷多。求最小代价时只在新代价严格更小时更新距离；相等时再次入队会在零代价环里反复处理。',
    transfer:'两条查询各返回两张候选图。Q1 的两张都是真正匹配的地点，Q2 的两张都不匹配；但某条错误的零代价边把 Q2 的首张候选连到了查询图。此时按人工地点标注算 Recall@2 是多少？怎样判断零代价连通性是否适合给候选重排？',
    transferRubric:'两条查询中只有 Q1 命中，Recall@2 为 1/2。错误的几何匹配会传播连通性，不能用图上的零代价代替独立地点标注。固定查询、候选池和人工标注，比较重排前后 Recall@1 等指标，并检查被零代价路径提升的错误候选。只在固定的前两张内部调序，Recall@2 不会变化。',
    reviewTargets:{contract:['grid-shortest-path','layers'],coding:['grid-shortest-path','visited'],
      reason:['grid-shortest-path','visited'],transfer:['visual-place-retrieval','recall']}
  },
  'camera-deadline-v1': {
    filename:'latest_waiting.cpp',
    brief:'模拟只有一个可覆盖等待槽的感知线程，区分到达次序与采集时刻。',
    task:'实现 latest_waiting(frames)。相机帧按到达顺序给出，每项是 (到达毫秒, 服务耗时毫秒)。一个工作线程同一时刻只处理一帧，处理开始后会运行到完成。另有一个等待槽。线程空闲时，新帧立即开工；线程忙时，新帧占用等待槽，覆盖原来等待的帧。\n\n同一毫秒，先结算完成事件并让等待中的帧开工，再按输入顺序处理该毫秒的到达。所有输入到达后，剩余的帧照常处理。按原编号返回各帧的完成时刻；被覆盖的帧填 −1。\n\n帧数不超过 2×10⁵，到达时刻非递减且在 [0,10¹²]，服务耗时在 [1,10⁹]。要求 O(n) 时间，除结果外用 O(1) 空间。',
    example:'frames=[(0,4),(1,3),(2,1),(4,2)]，返回 [4,-1,5,7]。2 ms 到达的帧覆盖了等待中的 1 号帧。4 ms 时先让 2 号帧开工，刚到的 3 号帧等到 5 ms 才开始。',
    signature:'std::vector<long long> latest_waiting(const std::vector<std::pair<long long,long long>>& frames)',
    preamble:'#include <cassert>\n#include <iostream>\n#include <utility>\n#include <vector>\n',
    checks:`int main() {
  using V = std::vector<long long>;
  assert(latest_waiting({{0,4},{1,3},{2,1},{4,2}}) == V({4,-1,5,7}));
  assert(latest_waiting({{0,2},{0,5},{0,1}}) == V({2,-1,3}));
  assert(latest_waiting({{0,3},{1,2},{3,4},{3,1}}) == V({3,5,-1,6}));
  assert(latest_waiting({{1,2},{1,6},{20,1}}) == V({3,9,21}));
  assert(latest_waiting({{2,3},{5,2},{7,1}}) == V({5,7,8}));
  assert(latest_waiting({{1000000000000LL,1000000000LL},{1000000000000LL,1000000000LL}})
         == V({1001000000000LL,1002000000000LL}));
  assert(latest_waiting({}).empty());
  std::cout << "OK\\n";
}`,
    oral:'如果服务耗时都不超过 8 ms，线程连续工作且没有调度开销，一帧最终被处理时，从到达到完成最多需要多久？请给接近上界的到达时序，并说明这个结论对被覆盖的帧有什么限制。',
    rubric:'最终被处理的帧最多等待当前在服帧的剩余时间，再加自身服务，合计不超过 16 ms。两帧在 0 ms 同时到达、各需 8 ms 且此后没有新帧时，后者 16 ms 完成，恰好达到上界。被覆盖的帧没有完成时刻，应另报覆盖比例。',
    transfer:'两帧使用同一时钟。A 在 100 ms 采集、150 ms 到达；B 在 120 ms 采集、140 ms 到达。线程忙到 160 ms，等待槽起初为空。原策略会保留哪帧？若控制端希望使用采集时刻较新的帧，等待槽该怎么比较？',
    transferRubric:'B 先到并等待，A 后到并覆盖 B，160 ms 开工的是 A，此时帧龄为 60 ms，B 则只会是 40 ms。可以在等待槽比较采集时刻，只保留较大的那帧，并约定同一采集时刻的稳定次序。这个比较要求时间戳可对齐，已经开工的帧仍然不可抢占。',
    reviewTargets:{contract:['camera-buffer','backlog'],coding:['camera-buffer','backlog'],
      reason:['camera-buffer','latency'],transfer:['ros-time-frame','time']}
  }
};
