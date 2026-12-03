import {checkRetrievalAnswer} from './retrieval-practice.js';
import {CPP_REPEAT_PAPERS} from './mock-repeat-cpp.js';
import {PYTHON_REPEAT_PAPERS} from './mock-repeat-python.js';

const repeatPapers={...CPP_REPEAT_PAPERS,...PYTHON_REPEAT_PAPERS};
const paperLabels={'original-v1':'原卷','transfer-v1':'迁移卷'};
const hasText=value=>typeof value==='string' && value.trim().length>0;

export const MOCK_FORMS = [
  {
    id:'search-vpr-v1', title:'图搜索与视觉检索', chapter:'grid-shortest-path', filename:'nearest.cpp',
    reviewTargets:{contract:['grid-shortest-path','layers'],coding:['grid-shortest-path','visited'],
      reason:['grid-shortest-path','layers'],transfer:['visual-place-retrieval','recall']},
    brief:'实现多源无权图搜索，再解释检索候选对最终结果的限制。',
    task:'实现 nearest(n, edges, starts)，返回每个顶点到最近起点的最少边数。顶点编号为 0 到 n−1，边为无向边，允许重边、自环及重复起点。不可达顶点填 −1。要求时间 O(n+m+s)，其中 s 是给出的起点数。',
    example:'n=4，边为 (0,1)、(1,2)，起点为 0、2。返回 [0,1,0,-1]。顶点 1 离最近起点一步，顶点 3 不可达。',
    signature:'std::vector<int> nearest(int n, const std::vector<std::pair<int,int>>& edges, const std::vector<int>& starts)',
    preamble:'#include <vector>\n#include <utility>\n#include <queue>\n#include <cassert>\n#include <iostream>\n',
    checks:`int main() {
  const std::vector<std::pair<int,int>> edges{{0,1},{1,2},{2,3},{3,4},{2,2},{0,1}};
  assert(nearest(6, edges, {0,4,4}) == std::vector<int>({0,1,2,1,0,-1}));
  assert(nearest(3, {}, {}) == std::vector<int>({-1,-1,-1}));
  assert(nearest(0, {}, {}).empty());
  assert(nearest(4, {{0,1},{1,2}}, {0,2}) == std::vector<int>({0,1,0,-1}));
  assert(nearest(1, {}, {0}) == std::vector<int>({0}));
  std::cout << "OK\\n";
}`,
    oral:'如果某条边代价变为 10，还能用第一次入队确定最短路吗？请给一个三顶点反例，再解释如何改变算法。',
    rubric:'构造 S→T 代价 10、S→A 和 A→T 各代价 1 的有向例子。FIFO 首次发现的边数最少，未必总代价最小。非负边权可用 Dijkstra，以最小暂定距离出队；对失效条目作跳过处理。',
    transferRubric:'固定候选集合时，只能改变已有图像的名次。若正确地点不在集合内，需要增加候选数、提升索引召回或改进描述向量；比较相同查询上的候选命中率与最终排名。',
    transfer:'把图中的顶点换成候选图像。若第一阶段漏掉正确地点，第二阶段可采取什么措施？区分重新排序与扩大候选集合。'
  },
  {
    id:'windows-dl-v1', title:'滑动窗口与时序验证', chapter:'temporal-gradient', filename:'forecast.py',
    reviewTargets:{contract:['temporal-gradient','windows'],coding:['temporal-gradient','windows'],
      reason:['temporal-gradient','windows'],transfer:['temporal-gradient','windows']},
    brief:'从空白实现一个严格因果的预测基线，再检查时间划分与内存代价。',
    task:'实现 forecast(values, width)，为 t=width 到 len(values)−1 的每个时刻返回之前 width 个观测的均值。当前时刻不可进入自己的预测。width 至少为 1；数据过短时返回空列表。用 O(n) 时间处理整个序列。',
    example:'values=[3,7,5,100]、width=2，返回 [5,6]。预测第三个数时只能看到 3 和 7。',
    signature:'def forecast(values, width):  # -> list[float]',
    preamble:'',
    checks:`if __name__ == "__main__":
    from math import isclose
    def check(values, w, expected):
        actual = forecast(values, w)
        assert len(actual) == len(expected)
        assert all(isclose(a, b, abs_tol=1e-9) for a, b in zip(actual, expected))
    check([3, 7, 5, 100], 2, [5, 6])
    check([3, 7, 5, -100], 2, [5, 6])
    check([], 1, [])
    check([1], 1, [])
    check([-3, 0, 4], 1, [-3, 0])
    print("OK")`,
    oral:'为什么把相邻的重叠窗口随机打散，可能夸大模型效果？按时间切分时，验证窗口使用训练期末尾的历史观测一定构成泄漏吗？',
    rubric:'先界定预测发出时可用的信息。重叠样本共享观测或标签，同一事件也可能同时进入两组。早于预测时刻且实际可取得的历史通常允许使用。特征变换只在训练期拟合，预处理和标签范围也要纳入检查。',
    transferRubric:'按时间保留同一测试段，比较最后一次观测、因果均值与学习模型，固定可用输入，记录 MAE 等指标并分开检查突变与平稳时段。',
    transfer:'如何用一次受控实验判断更复杂模型是否真的有用？说出固定的测试时间段、至少一个简单基线、一项误差指标与一个可能失败的子群。'
  },
  {
    id:'frames-fit-v1', title:'机器人坐标与几何残差', chapter:'ros-time-frame', filename:'map_residual.py',
    reviewTargets:{contract:['ros-time-frame','frame'],coding:['ros-time-frame','frame'],
      reason:['ros-time-frame','time'],transfer:['pointcloud-arc','mean']},
    brief:'把传感器观测变换到地图，计算带符号的几何距离，定位可能的误差来源。',
    task:'实现 residuals(points, pose, line)。pose=(tx,ty,yaw) 给出机体系到地图系的平面变换，yaw 单位为弧度，逆时针为正。地图直线为 ax+by+c=0，(a,b) 非零。返回变换后各点到该直线的带符号距离，保持输入顺序。',
    example:'机体系只有原点 (0,0)，pose=(2,3,0)，line=(3,4,2)，返回 [4]。此时地图坐标为 (2,3)，距离为 (6+12+2)/5。',
    signature:'def residuals(points, pose, line):  # -> list[float]',
    preamble:'import math\n',
    checks:`if __name__ == "__main__":
    from math import pi, isclose
    pts = [(1, 0), (0, 2)]
    def check(pts, pose, line, expected):
        actual = residuals(pts, pose, line)
        assert len(actual) == len(expected)
        assert all(isclose(a, b, abs_tol=1e-8) for a, b in zip(actual, expected))
    check(pts, (2, 1, pi/2), (0, 2, -2), [1, 0])
    check(pts, (2, 1, pi/2), (0, -4, 4), [-1, 0])
    check([(0,0)], (2,3,0), (3,4,2), [4])
    check([], (0,0,0), (1,0,0), [])
    print("OK")`,
    oral:'静止地标在地图里出现残差。如何区分时间戳偏移和外参平移误差？请设计能分别改变两者影响的采集动作。',
    rubric:'比较静止、不同速度和反向运动，保持地标和外参不变。小时间偏移的一阶平移误差约为速度乘时间偏移，反向运动会改变该项的方向。静止时的固定偏差、传感器姿态变化及可观测方向也需检查。',
    transferRubric:'系数同时乘负数会翻转距离符号，但绝对值与平方损失相同。沿无限直线切向平移不改变法向投影；加入非平行墙面或独立位置观测有助于约束该方向。',
    transfer:'同一条直线把三个系数都乘以 −2，带符号距离、绝对值和平方损失各怎样变化？为什么只有单一方向的墙面时难以校准沿墙方向的平移？'
  },
  {
    id:'camera-deadline-v1', title:'感知流水线与实时定位', chapter:'camera-buffer', filename:'latest_frame.cpp',
    reviewTargets:{contract:['camera-buffer','latency'],coding:['camera-buffer','backlog'],
      reason:['camera-buffer','latency'],transfer:['ros-time-frame','time']},
    brief:'在控制时刻选出已经完成并且足够新鲜的感知结果，解释系统吞吐和机器人定位偏差的关系。',
    task:'实现 latest_frame(results, ticks, max_age)。每个结果是 (采集毫秒, 完成毫秒)，编号为它在 results 中从 0 开始的下标。结果按完成时刻非递减给出，采集时刻可能乱序。控制时刻 ticks 也非递减。\n\n对每个时刻 t，只看完成时刻 ≤ t 的结果，选采集时刻最大的一个；采集时刻相同时取编号较小者。若没有可用结果，或 t 减采集时刻大于 max_age，返回 −1。\n\n结果数、控制时刻数各不超过 2×10⁵。时间均为 [0, 10¹²] 内整数，采集不晚于完成，max_age 非负。要求时间复杂度 O(结果数 + 控制时刻数)。',
    example:'results=[(0,4),(3,6),(1,7)]，ticks=[3,6,7,10]，max_age=4。返回 [-1,1,1,-1]。7 ms 时最后完成的是第 2 号，但第 1 号采集得更晚。',
    signature:'std::vector<int> latest_frame(const std::vector<std::pair<long long,long long>>& results, const std::vector<long long>& ticks, long long max_age)',
    preamble:'#include <vector>\n#include <utility>\n#include <cassert>\n#include <iostream>\n',
    checks:`int main() {
  const std::vector<std::pair<long long,long long>> frames{{5,7},{8,9},{3,9},{8,10},{11,15}};
  assert(latest_frame(frames, {6,7,9,10,11,12,15,16}, 3) == std::vector<int>({-1,0,1,1,1,-1,-1,-1}));
  assert(latest_frame({{0,0},{0,0},{1,1}}, {0,0,1}, 0) == std::vector<int>({0,0,2}));
  assert(latest_frame({}, {0,12}, 7) == std::vector<int>({-1,-1}));
  assert(latest_frame(frames, {}, 4).empty());
  assert(latest_frame({{0,4},{3,6},{1,7}}, {3,6,7,10}, 4) == std::vector<int>({-1,1,1,-1}));
  assert(latest_frame({{999999999999LL,1000000000000LL}}, {1000000000000LL}, 1) == std::vector<int>({0}));
  std::cout << "OK\\n";
}`,
    oral:'把所有帧都处理完后，为什么吞吐量看起来很高，控制侧却会连续拿不到有效结果？给出一条包含采集、到达队列、开始处理和完成四个时间戳的时间线。',
    rubric:'吞吐是单位时间完成的帧数，控制侧还要求完成发生在查询前，并要求采集时刻足够近。例如 0 ms 采集、2 ms 入队、20 ms 开始、25 ms 完成，服务仅 5 ms，25 ms 查询时帧龄已是 25 ms。应分别记录排队、服务、端到端帧龄与拒用率。',
    transfer:'底盘沿直线匀速运动，地标静止。同一帧改用完成时刻的位姿，地图坐标会怎样偏？如果两类时间戳来自不同的时钟，怎样验证你的解释？',
    transferRubric:'朝向不变时，有符号偏移约等于速度乘选错位姿的时间差。静止和反向运动是可检验的对照。在比较时间戳之前确认时钟域、单位与同步误差，记录同一帧在各节点的标识并核对延迟分布。'
  }
];

export function makeMockPrompts(formId, variant) {
  const n = 3 + variant % 6;
  if (formId === 'search-vpr-v1') return [
    {chapter:'grid-shortest-path', step:'layers', prompt:`两条独立支路各有 ${n} 条单位边，从同一起点通向同一终点。最近距离是多少？`, expected:String(n), reason:'路径长度按边数计。并行支路增加可选路径，不会缩短其中一条的长度。'},
    {chapter:'visual-place-retrieval', step:'recall', prompt:`10 次查询中有 ${n} 次的前 5 名包含正例。固定这 5 个候选，仅重排时 Recall@1 最高为多少？可填分数。`, expected:`${n}/10`, reason:'理想重排可以让每个已命中查询的正例排第一，不能补回缺失的正例。'}
  ];
  if (formId === 'windows-dl-v1') return [
    {chapter:'temporal-gradient', step:'chain', prompt:`ŷ=wx，w=1，x=2，y=${n+2}。损失为 (ŷ−y)²/2，写出对 w 的梯度。`, expected:String(-2*n), reason:`链式法则给出 (2−${n+2})×2。`},
    {chapter:'dynamic-array', step:'sum', prompt:`缓存容量初始为 1；装满后扩为两倍。从空缓存写入 ${2**n+1} 条时，仅扩容操作累计搬走多少条旧记录？`, expected:String(2**(n+1)-1), reason:`每次搬移旧容量大小，总数为 1+2+…+${2**n}。`}
  ];
  if (formId === 'frames-fit-v1') return [
    {chapter:'ros-time-frame', step:'time', prompt:`机器人沿地图正 x 方向匀速 ${n} m/s，姿态与外参固定。将观测误用晚 0.1 秒的位姿转换，地图中 x 偏移多少米？`, expected:String(n/10), reason:'在此匀速、无转动假设下，偏移等于速度乘时间差。'},
    {chapter:'pointcloud-arc', step:'mean', prompt:`圆心固定，三点到圆心距离分别是 1、1、${n+1}。最小化径向残差平方和，最优半径是多少？可填分数。`, expected:`${n+3}/3`, reason:'对半径求导并令导数为零，最优解是三个径向距离的算术平均数。'}
  ];
  if (formId === 'camera-deadline-v1') return [
    {chapter:'camera-buffer', step:'latency', prompt:`相机帧在 10 ms 采集，12 ms 入队，等了 ${n} ms 才开始推理，推理耗时 4 ms。完成时距采集共多少毫秒？`, expected:String(n+6), reason:`采集到入队 2 ms，加上排队 ${n} ms 和服务 4 ms。`},
    {chapter:'ros-time-frame', step:'time', prompt:`机器人朝地图正 x 方向匀速 2 m/s，朝向固定。相机测量一个静止地标，用晚 ${n*50} ms 的位姿去变换，估计地图坐标减正确坐标的 x 分量是多少米？`, expected:`${n}/10`, reason:`查询偏晚 ${n*50}/1000 秒，换入更大的车体 x，地图 x 多出 2 × ${n*50}/1000 米。`}
  ];
  throw new Error('模拟卷版本无法识别');
}

export function resolveMockPaper(attempt) {
  const base=MOCK_FORMS.find(form=>form.id===attempt.formId);
  if (!base) return null;
  const version=attempt.paperVersion===undefined ? 'original-v1' : attempt.paperVersion;
  if (version==='original-v1') return base;
  if (version==='transfer-v1' && repeatPapers[base.id]) return {...base,...repeatPapers[base.id]};
  return null;
}

export function mockPaperLabel(version='original-v1') {
  return Object.hasOwn(paperLabels,version) ? paperLabels[version] : '未识别版本';
}

export function buildAttempt(form, number, minutes, now = Date.now(), paperVersion=number%2?'transfer-v1':'original-v1') {
  if (!MOCK_FORMS.includes(form) || ![20,45,60].includes(minutes) ||
      !Number.isSafeInteger(number) || number<0 || !resolveMockPaper({formId:form.id,paperVersion})) {
    throw new Error('模拟设置无效');
  }
  return {
    id:crypto.randomUUID(), formId:form.id, paperVersion, variant:number%6,
    startedAt:now, deadline:now+minutes*60000, answers:{}, code:'', output:'', oral:'', transfer:''
  };
}

export function gradeNumbers(attempt) {
  return makeMockPrompts(attempt.formId,attempt.variant).map((item,index)=>({
    ...item, correct:checkRetrievalAnswer(attempt.answers?.[index],item.expected)
  }));
}

export function mockHasPassingOutput(attempt) {
  return hasText(attempt.code) && typeof attempt.output==='string' && attempt.output.trim()==='OK';
}

export function mockReflectionTarget(attempt,paper,scores=gradeNumbers(attempt)) {
  const choice=attempt.reflection;
  if (choice==='contract' || choice==='solid') {
    const weak=scores.find((item,index)=>{
      const answer=attempt.answers?.[index];
      return !item.correct && (hasText(answer) || Number.isFinite(answer));
    }) ||
      (choice==='solid' ? scores.find(item=>!item.correct) : null);
    if (weak) return [weak.chapter,weak.step];
  }
  if (Object.hasOwn(paper.reviewTargets,choice)) return paper.reviewTargets[choice];
  if (choice!=='solid') return null;
  if (!mockHasPassingOutput(attempt)) return paper.reviewTargets.coding;
  if (!hasText(attempt.oral)) return paper.reviewTargets.reason;
  if (!hasText(attempt.transfer)) return paper.reviewTargets.transfer;
  return null;
}

export function finishAttempt(attempt, now = Date.now()) {
  if (!attempt.finishedAt) {
    attempt.finishedAt = Math.min(now,attempt.deadline);
    attempt.timedOut = now >= attempt.deadline;
  }
}

export function mockDownload(form, code) {
  return form.preamble + code + '\n\n' + form.checks + '\n';
}
