// Every project runs with a local compiler or the Python standard library.
// The session view appends the public tests to the learner's implementation.
function diagnostic(prompt, passId, cases) {
  return {
    prompt, passId,
    options:cases.map(({id,label,startStepId})=>({id,label,startStepId})),
    feedback:Object.fromEntries(cases.map(item=>[item.id,item.feedback]))
  };
}

const dynamicArray = {
  id:'dynamic-array', courseId:'u2', subject:'C++ 基础', nextCourse:'u8',
  filename:'dynamic_array.cpp', language:'cpp',
  title:'动态数组：算清一次扩容的成本',
  goal:'实现按需扩容的容量预测器，给一串追加操作算出总搬运量，解释指针何时失效。',
  diagnostic:diagnostic('从空数组开始，初始容量 2。仅在追加前已满时把容量翻倍。追加 5 个元素后，最终容量与累计搬走的旧元素数各是多少？','ready',[
    {id:'writes',label:'8 和 11',startStepId:'moves',feedback:'11 把 5 次新写入也计入了。单独列出每次扩容迁移的旧元素。'},
    {id:'ready',label:'8 和 6',feedback:'第 3 次和第 5 次追加触发扩容。旧容量分别为 2 和 4，总迁移 6 个。'},
    {id:'last',label:'8 和 4',startStepId:'sum',feedback:'4 只计了最后一次。把每次分配的成本串起来。'}
  ]),
  steps:[
    {id:'moves',title:'画一行容量和大小',concept:'size 是已有元素数，capacity 是当前内存容得下的元素数。每次追加前先比较这两个数。',
      worked:{prompt:'初始容量 2，追加三个字母 a、b、c，谁触发扩容？',solution:'写 a 后 size=1，写 b 后 size=2。继续写 c 前，新空间先容纳 a 和 b，旧元素搬运量是 2。'},
      check:{prompt:'空数组已有 4 个槽，只有装满后再追加才扩容。连续追加 4 次，共搬走几个旧元素？',expected:'0',hint:'第四次追加前，数组里已经有几个元素？',explanation:'只有 3 个，最后一个空位足够。'}},
    {id:'sum',title:'把尖峰摊到整串追加操作',concept:'翻倍时才产生搬运。每轮搬运量等于扩容前的容量，各轮成本组成几何级数。',
      worked:{prompt:'初始容量 1，追加到第 5 个，列出搬运序列。',solution:'第 2、3、5 次追加分别搬 1、2、4 个，总数 7。'},
      check:{prompt:'空数组初始容量为 1，满时翻倍。追加 9 个元素，累计搬走多少个旧元素？',expected:'15',hint:'第 9 次追加还需把容量 8 翻到 16。',explanation:'总量 1+2+4+8=15。'},
      source:{label:'C++ 标准草案 · vector 重分配与引用失效',url:'https://eel.is/c++draft/vector.modifiers'}}
  ],
  coding:{
    prompt:'写函数预测 capacity 和累计搬运量。初始数组为空，1 ≤ initial ≤ 10¹²，0 ≤ count ≤ 10¹²。只用整数，在容量不够时按本题约定翻倍。避免真的分配数组或逐个模拟追加。',
    starter:`#include <utility>
#include <stdexcept>
std::pair<long long, long long> growth(long long initial, long long count) {
    // 返回 {最终容量, 累计搬运的旧元素数}
    throw std::logic_error("TODO");
}`,
    tests:`#include <cassert>
#include <iostream>
int main() {
    assert((growth(2, 0) == std::make_pair(2LL, 0LL)));
    assert((growth(3, 3) == std::make_pair(3LL, 0LL)));
    assert((growth(2, 5) == std::make_pair(8LL, 6LL)));
    assert((growth(3, 13) == std::make_pair(24LL, 21LL)));
    assert((growth(1, 1000000000000LL) == std::make_pair(1LL << 40, (1LL << 40)-1)));
    std::cout << "公开样例通过" << std::endl;
}`,
    command:'c++ -std=c++17 -O2 dynamic_array.cpp -o dynamic_array && ./dynamic_array',expected:'公开样例通过'
  },
  interview:[
    {question:'这段预测器的复杂度是多少？如果实际执行 n 次追加，为什么单次最坏成本和均摊成本不同？',answer:'预测器只经历扩容轮次，时间 O(1+log(max(1,n/initial)))，额外空间 O(1)。真实数组某次满时要搬 Θ(n) 个元素；所有翻倍的搬运量小于 2n，再加 n 次写入，整个序列仍为 O(n)。'},
    {question:'改成每次只增一个位置会怎样？如果调用者缓存了 &v[0]，再 push_back 后还能使用吗？',answer:'容量逐次加一，搬运量是等差和，追加 n 个元素总成本可达 Θ(n²)。std::vector 一旦重分配就使原来的元素指针失效；可保留索引并在操作后重新取得元素。具体增长倍率由实现决定。'}
  ],
  extension:{question:'采集线程每帧追加一次，均摊 O(1) 能保证每帧准时吗？',guidance:'找出发生扩容的帧并单独统计最大耗时。已知数量上界时可提前 reserve；测试超过上界时的行为，再比较峰值延迟和峰值内存。'},
  review:{stepId:'sum',prompt:'将初始容量改为 3，追加 25 次，累计搬走多少个旧元素？',expected:'45',hint:'最后一次从容量 24 扩到 48。',explanation:'搬运依次为 3、6、12、24，合计 45。'}
};

const gridSearch = {
  id:'grid-shortest-path',courseId:'u3',subject:'图算法',nextCourse:'u15',
  filename:'grid_bfs.cpp',language:'cpp',
  title:'网格 BFS：从队列顺序推出最短路',
  goal:'从空白写一个四邻接网格最短步数函数，用反例解释首次入队标记和单位边权假设。',
  diagnostic:diagnostic('有向边 S→A、S→B、A→T、B→T，每条代价 1。从 S 入队开始，只在首次入队时标记，T 最终入队几次？S 到 T 的距离是多少？','ready',[
    {id:'twice',label:'2 次，距离 2',startStepId:'visited',feedback:'第一次发现 T 后，另一条边仍能到 T，但不会再入队。'},
    {id:'nodes',label:'1 次，距离 3',startStepId:'layers',feedback:'路径有三个结点。距离数的是相邻结点间的边。'},
    {id:'ready',label:'1 次，距离 2',feedback:'T 首次入队时前驱距离为 1，T 距离为 2；另一条边看到标记后跳过。'}
  ]),
  steps:[
    {id:'visited',title:'区分发现和处理',concept:'发现时把距离从未访问改成 d+1 并入队，出队时才处理邻居。两个前驱可能在同一层发现同一格。',
      worked:{prompt:'A、B 都只连向同一个未访问格 T。A 出队发现 T 后，队列还含 B。B 处理时会看到什么？',solution:'T 虽然还没出队，距离已经有值。B 跳过它。'},
      check:{prompt:'BFS 队列起初依次为 A、B，两者各有一条边指向尚未入队的 T。只在出队时标记已访问，入队前只检查该标记。处理完 A、B 后，T 总共入队几次？',expected:'2',hint:'B 处理时 T 的访问标记是否已设置？',explanation:'A、B 都会尝试首次标记前的 T，各入队一次。'}},
    {id:'layers',title:'从第零层开始数边',concept:'起点距离为 0。FIFO 队列先处理较小距离的结点，等代价边使下一批新结点都比其前驱多一步。',
      worked:{prompt:'无障碍 2×2 网格，从左上到右下，可上下左右走。最短步数是多少？',solution:'先右后下或先下后右，都走两条边。'},
      check:{prompt:'无障碍 2×3 网格，每步只能上、下、左、右走一格。从左上到右下最少走几步？',expected:'3',hint:'至少向右两次、向下一次。',explanation:'例如右、右、下，正好达到下界 3。'}}
  ],
  coding:{
    prompt:'网格用等长字符串表示，非空，点号为可通行格，# 为障碍。只走上下左右，每步代价 1。返回左上到右下的最少步数，两端被阻挡或目标不可达时返回 -1。应能处理环路，时间、空间均为 O(行数×列数)。',
    starter:`#include <vector>
#include <string>
#include <queue>
#include <utility>
#include <stdexcept>
int shortest_steps(const std::vector<std::string>& grid) {
    throw std::logic_error("TODO");
}`,
    tests:`#include <cassert>
#include <iostream>
int main() {
    assert(shortest_steps({"."}) == 0);
    assert(shortest_steps({"#"}) == -1);
    assert(shortest_steps({"..", ".#"}) == -1);
    assert(shortest_steps({".#", "#."}) == -1);
    assert(shortest_steps({"...", "..."}) == 3);
    assert(shortest_steps({".#...", ".#.#.", "...#."}) == 10);
    std::cout << "公开样例通过" << std::endl;
}`,
    command:'c++ -std=c++17 -O2 grid_bfs.cpp -o grid_bfs && ./grid_bfs',expected:'公开样例通过'
  },
  interview:[
    {question:'如何返回一条最短路径，而不用在队列里一直复制整条路径？同长度路径出现两条怎么办？',answer:'首次入队时保存前驱；回溯终点直到起点，再翻转。每格一个前驱，额外空间 O(行×列)。同层首次发现的前驱即可给一条最短路；要可重现就固定邻居顺序。'},
    {question:'若有边 S→T 权重 8，S→A 和 A→T 权重均为 1，原程序哪项保证失效？应该何时确定距离？',answer:'按步数可先发现一条边的直达路径，但代价 8 大于两步的 2。非负权图用 Dijkstra，弹出当前最小且未过期距离再定型；首次发现时仍可能改进。'}
  ],
  extension:{question:'一张室内地图上要同时计算每格到最近出口的步数，怎样复用这一实现？',guidance:'把所有可通行出口以距离 0 同时入队，再逐层扩展。每格首次到达的距离就是到最近出口的步数。在单向通道图里应从出口沿反向边搜索。'},
  review:{stepId:'layers',prompt:'无障碍 3×4 网格，不许斜走。从左上走到右下至少几步？',expected:'5',hint:'上下方向、左右方向分别至少移动多少次？',explanation:'向下 2 步加向右 3 步，共 5 步。'}
};

const curveFit = {
  id:'pointcloud-arc',courseId:'u39',subject:'点云几何',nextCourse:'u40',
  filename:'fit_arc.py',language:'python',
  title:'点云截面：从径向残差拟合一段圆弧',
  goal:'在圆心已知的截面上拟合半径，比较平方损失和绝对损失对一个离群点的反应。',
  diagnostic:diagnostic('圆心已标定。四个点离圆心分别为 1、1、1、5 米。最小化径向残差平方和、绝对值和，各得到什么半径？','ready',[
    {id:'ready',label:'2 米，1 米',feedback:'平方损失的最优半径是距离均值，绝对损失的最优半径可取中位数。'},
    {id:'squares',label:'√7 米，1 米',startStepId:'mean',feedback:'√7 是距离的均方根。目标函数写的是每个距离与待求半径之差的平方。'},
    {id:'outlier',label:'2 米，2 米',startStepId:'median',feedback:'在半径 2 米处，三个点希望它变小，一个点希望它变大。'}
  ]),
  steps:[
    {id:'mean',title:'写出一个可求导的几何目标',concept:'圆心 c 固定，观测的径向距离 dᵢ=‖pᵢ−c‖。对半径 r，平方残差和的导数为 2Σ(r−dᵢ)。',
      worked:{prompt:'两个距离 1、3，最优半径是多少？',solution:'令 2(r−1)+2(r−3)=0，得 r=2；二阶导数为 4，确实取最小值。'},
      check:{prompt:'三个距离 2、2、8，平方残差和最小的半径是多少？',expected:'4',hint:'令 3r−(2+2+8)=0。',explanation:'r=12/3=4。'}},
    {id:'median',title:'看清一次离群测量如何移动最优解',concept:'对于绝对损失，r 向右挪一点时，比 r 小的距离增加损失，比 r 大的距离减少损失。中位数可平衡两侧，本章偶数个距离取中间两个的均值。',
      worked:{prompt:'距离为 1、1、9。把半径从 1 调到 2，总绝对误差怎么变？',solution:'原先 0+0+8=8，调整后 1+1+7=9，最优仍在 1。'},
      check:{prompt:'四个径向距离为 1、2、4、15。绝对损失有多个最优半径，取最优区间的中点，半径是多少？',expected:'3',hint:'取排序后中间两个数的平均。',explanation:'中间是 2 和 4，取 3。'}}
  ],
  coding:{
    prompt:'输入非空二维截面点列表 points 和已知圆心 center，单位米。返回 (平方损失半径, 绝对损失半径)，距离按欧氏范数计算。偶数个点取两个中间距离的算术平均。只需 Python 标准库。',
    starter:`from math import hypot

def fit_radii(points, center):
    raise NotImplementedError`,
    tests:`from math import isclose, sqrt

def check_radii(points, center, expected):
    a, b = fit_radii(points, center)
    assert isclose(a, expected[0], abs_tol=1e-8), ("平方损失", a, expected[0])
    assert isclose(b, expected[1], abs_tol=1e-8), ("绝对损失", b, expected[1])

check_radii([(1, 0), (-1, 0), (0, 1), (3, 4)], (0, 0), (2, 1))
check_radii([(11, -2), (10, 0), (6, -2), (10, 13)], (10, -2), (5.5, 3))
check_radii([(2, 3)], (1, 2), (sqrt(2), sqrt(2)))
print("公开样例通过")`,
    command:'python3 fit_arc.py',expected:'公开样例通过'
  },
  interview:[
    {question:'只把最远的点再向外移动 100 米，四点均值和中位数各改变多少？这能证明哪一种拟合永远更好吗？',answer:'均值增 25 米，中位数不变，假定仍是同一个最远点。平方损失对大误差敏感；若误差小且近似高斯，均值仍可能更有效。要基于噪声模型、验证集和损失选择。'},
    {question:'现在圆心也未知，只看到很短一段弧。即使半径拟合残差很小，为什么结论仍不可靠？',answer:'小弧近似直线，多组圆心和半径在采样范围内能产生几乎相同的弧。扩大角覆盖，比较不同初值、重采样或扰动后的半径变化，并用另一段弧验证。'}
  ],
  extension:{question:'如果三维点云截面本身切斜了，调整半径损失能解决吗？',guidance:'倾斜切过圆柱会形成椭圆。先估计轴线并在垂直平面取截面，再比较残差是否随角度呈系统性变化；重复采样区分切面偏差和孤立离群点。'},
  review:{stepId:'mean',prompt:'五个径向距离为 1、2、2、2、3。仅把最大的距离从 3 改到 13 米，平方损失半径增大多少米？',expected:'2',hint:'距离总和增加 10，点数仍为 5。',explanation:'均值增加 10/5=2 米；排序的中位数仍为 2 米。'}
};

const temporalGradient = {
  id:'temporal-gradient',courseId:'u20',subject:'深度学习',nextCourse:'u86',
  filename:'temporal_gradient.py',language:'python',
  title:'时序预测：手推一个梯度，再检查验证窗口',
  goal:'给单步预测器写批量梯度与时间切分，用数值差分和边界样例分别核对。',
  diagnostic:diagnostic('用上一步读数 x 预测下一步 y，模型 ŷ=wx，损失 (ŷ−y)²/2。x=2，y=5，w=1。梯度是多少？协议规定训练与验证不能共享原始时刻，分界为 10，那么覆盖时刻 8 至 11 的窗口归哪里？','ready',[
    {id:'grad',label:'−3，丢弃窗口',startStepId:'chain',feedback:'−3 是预测误差，还需乘上预测值对权重的导数。'},
    {id:'ready',label:'−6，丢弃窗口',feedback:'梯度为 (2−5)×2。该窗口同时含分界两侧的观测，在本章协议下丢弃。'},
    {id:'split',label:'−6，划到训练集',startStepId:'windows',feedback:'窗口开始在训练侧，目标却落在验证侧，训练会用到未来标签。'}
  ]),
  steps:[
    {id:'chain',title:'把误差沿乘法传回权重',concept:'先算预测与误差 e=wx−y，再乘上 ∂(wx)/∂w=x。若损失对样本取平均，批量梯度也需取平均。',
      worked:{prompt:'x=3，y=5，w=1，梯度下降一步（学习率 0.1）后 w 是多少？',solution:'e=−2，梯度 −6。w_new=1−0.1×(−6)=1.6。'},
      check:{prompt:'单样本 x=2、y=1、w=2，损失为 (wx−y)²/2。损失对 w 的梯度是多少？',expected:'6',hint:'预测值是 4，先减目标 1，再乘 x。',explanation:'(4−1)×2=6。'}},
    {id:'windows',title:'沿原始时间轴划分样本',concept:'每个窗口用闭区间 [输入起点, 目标时刻] 表示。本章要求两组的原始时刻完全分离，分界之前组成训练，分界及之后组成验证，跨界样本丢弃。',
      worked:{prompt:'分界 10。窗口 A=[5,8]、B=[8,10]、C=[10,13] 分别去哪？',solution:'A 完整落在训练侧，B 含时刻 8 和 10，丢弃；C 完整落在验证侧。'},
      check:{prompt:'窗口从首个输入时刻覆盖到目标时刻，两端都包含。验证集只用时刻 4 及以后的数据。[0,2]、[2,4]、[4,6]、[6,8] 中，可纳入验证集的窗口有几个？',expected:'2',hint:'检查区间起点是否 ≥ 4。',explanation:'[4,6] 和 [6,8] 都能进入验证集。'},
      source:{label:'scikit-learn · 时间序列切分',url:'https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.TimeSeriesSplit.html'}}
  ],
  coding:{
    prompt:'实现两个函数。loss_grad 接收非空、等长数组 xs、ys，返回平均半平方误差与对 w 的梯度。split_windows 按上面的严格隔离协议，返回两个原始下标列表，保持输入顺序；任一列表可为空。',
    starter:`def loss_grad(w, xs, ys):
    raise NotImplementedError

def split_windows(intervals, cutoff):
    raise NotImplementedError`,
    tests:`from math import isclose

loss, grad = loss_grad(1, [2, 1], [5, 2])
assert isclose(loss, 2.5) and isclose(grad, -3.5), (loss, grad)
w, eps = 0.25, 1e-5
xs, ys = [-2, 0, 3], [1, 4, -1]
plus = loss_grad(w + eps, xs, ys)[0]
minus = loss_grad(w - eps, xs, ys)[0]
assert isclose(loss_grad(w, xs, ys)[1], (plus-minus)/(2*eps), abs_tol=1e-7)
assert split_windows([(0, 2), (2, 4), (4, 6), (6, 8)], 4) == ([0], [2, 3])
assert split_windows([(5, 5), (2, 4), (1, 5)], 5) == ([1], [0])
assert split_windows([], 0) == ([], [])
print("公开样例通过")`,
    command:'python3 temporal_gradient.py',expected:'公开样例通过'
  },
  interview:[
    {question:'解析梯度和中心差分非常接近，就能证明训练实现正确吗？怎样减少两者一起出错的机会？',answer:'若两者共用错误的损失，数值结果仍可自洽。先手算单样本损失与方向，再对非平凡批量做差分，检查平均因子和符号；改变 epsilon 看舍入与截断的影响。'},
    {question:'随机切分相邻滑窗后误差很低，按时间切分后变高，应该怎样验证原因？在真实上线时可以使用边界前的历史输入吗？',answer:'标出每个样本覆盖的原始时间和事件，检查重叠和标签穿越；归一化仅在训练片段拟合。同一预测时刻真实可见的历史可以使用，应按部署可见性设计评估协议。用同一切分对比“沿用上次读数”的基线，区分泄漏和分布变化。'}
  ],
  extension:{question:'换成多步预测，怎样定位“第一步就差”和“误差逐步滚大”？',guidance:'固定完整的时间切分，在相同预测起点报告每个预测步长的误差；分别对比上一观测值基线、使用真历史的一步预测、递归使用自身输出的多步预测。'},
  review:{stepId:'chain',prompt:'两个预测样本的 (x,y) 为 (1,4) 与 (2,4)，w=1。平均半平方误差对 w 的梯度是多少？',expected:'-3.5',hint:'分别求 (wx−y)x，再平均。',explanation:'两个梯度为 −3、−4，均值为 −3.5。'}
};

const rosFrame = {
  id:'ros-time-frame',courseId:'u72',subject:'ROS 2 定位',nextCourse:'u74',
  filename:'align_pose.py',language:'python',
  title:'ROS 2 定位：按观测时刻把地标变换到地图系',
  goal:'用两条合成位姿复现二维时间对齐，手写点变换，分辨方向错误与过期位姿。',
  diagnostic:diagnostic('车体没有转向，沿地图 x 方向匀速前进。t=0 秒时原点 x=0，t=2 秒时 x=4。在 t=1 秒测得车前 1 米的地标，地图 x 应是多少？','ready',[
    {id:'latest',label:'5 米',startStepId:'time',feedback:'这取了最新车体位置。先插值到地标的测量时刻。'},
    {id:'ready',label:'3 米',feedback:'观测时车体在 x=2，车体系的前向位移是 +1 米，地图坐标为 3。'},
    {id:'local',label:'1 米',startStepId:'frame',feedback:'1 米是地标相对车体的位置，还需转到地图系。'}
  ]),
  steps:[
    {id:'time',title:'用观测时间选择位姿',concept:'两个时间戳 t₀<t₁ 夹住观测时，插值比例 α=(t−t₀)/(t₁−t₀)。本章用平移线性插值，航向沿最短有向圆弧插值，两端角差小于 180°。',
      worked:{prompt:'t=0 时 x=2，t=4 时 x=10。观测 t=1 时，地图中的车体 x 是多少？',solution:'α=1/4，所以 x=2+(10−2)/4=4。'},
      check:{prompt:'航向从 +170° 经过最短弧转到 −170°。有向转角是多少度（逆时针为正）？',expected:'20',hint:'−170° 与 +190° 是同一朝向。',explanation:'从 +170° 到 +190° 是 +20°。'}},
    {id:'frame',title:'先旋转局部位移，再加地图平移',concept:'给定车体在地图中的位姿 (x,y,θ)，车体系观测 p 变成 p_map=R(θ)p+(x,y)。观察点和姿态必须对应同一时刻。',
      worked:{prompt:'车体原点 (2,1)，逆时针 90°，机体点 (1,0) 落在哪里？',solution:'先把 (1,0) 转到 (0,1)，再加地图平移 (2,1)，得到 (2,2)。'},
      check:{prompt:'车体原点在地图 (3,4)，航向从地图正 x 轴逆时针为正。航向为 −90°，机体坐标 (2,0) 的地图 y 是多少？',expected:'2',hint:'前方两米朝地图负 y 方向。',explanation:'4−2=2。'}}
  ],
  coding:{
    prompt:'函数输入两条 (t秒, x米, y米, yaw_deg) 位姿，时间严格递增；输入车体系点 (px,py) 与其时间 t。按上述规则返回地图点 (X,Y)。时间超出闭区间时抛 ValueError。只用 Python 标准库，不需要 ROS 安装。',
    starter:`from math import radians, cos, sin

def map_point(before, after, t, point):
    raise NotImplementedError`,
    tests:`from math import isclose

def check_point(before, after, t, point, expected):
    x, y = map_point(before, after, t, point)
    assert isclose(x, expected[0], abs_tol=1e-8) and isclose(y, expected[1], abs_tol=1e-8), (x, y, expected)

check_point((0,0,0,0), (2,4,0,0), 1, (1,0), (3,0))
check_point((0,2,1,90), (2,2,1,90), 0, (1,0), (2,2))
check_point((0,0,0,170), (2,0,0,-170), 1, (1,0), (-1,0))
check_point((0,0,0,0), (1,3,4,-90), 1, (2,0), (3,2))
for outside in [-1, 3]:
    try:
        map_point((0,0,0,0), (2,4,0,0), outside, (1,0))
    except ValueError:
        pass
    else:
        raise AssertionError("缺少观测时刻的位姿时应拒绝外推")
print("公开样例通过")`,
    command:'python3 align_pose.py',expected:'公开样例通过'
  },
  interview:[
    {question:'若 map ← base 的变换是 p_map=Rp_base+t，如何反推 p_base？若把 t 先旋转会怎样？',answer:'逆变换为 Rᵀ(p_map−t)。t 已在地图中表达，把它当成本地位移旋转会引入依赖朝向的偏差。用 90° 和非零平移的小例子做正逆变换回环检查。'},
    {question:'地图里的静止地标在车辆加速时漂移。怎样用同一段数据区分时钟错配与外参标定偏差？',answer:'先核对消息 stamp、frame_id 与 TF 的时间覆盖。同一录制序列按多个偏移重放，观察残差与速度、转速的关系。再用静止和多朝向观测检查外参，控制其中一项再动另一项；单一匀速片段可能使两种误差难以区分。'}
  ],
  extension:{question:'从这段离线程序迁到 TF2，需要补哪些运行时判断？',guidance:'明确目标 frame 为 map、源 frame 为传感器及消息 stamp；核对 base 到传感器的静态外参和定位变换链。查询指定时刻的变换，在超时或缓冲区缺失时记录并跳过，验证是否有延迟、断链或时钟域不一致。三维旋转应使用合适的四元数插值。'},
  review:{stepId:'time',prompt:'机器人不转向，沿地图 +x 方向以 3 m/s 匀速运动。对静止地标误用了晚 0.2 秒的位姿，估计的地图 x 比正确值大多少米？',expected:'0.6',hint:'时间偏差乘以平移速度。',explanation:'3×0.2=0.6 米，此例中误差方向为 +x。'}
};

const cameraBuffer = {
  id:'camera-buffer',courseId:'u5',subject:'系统基础',nextCourse:'u8',
  filename:'camera_buffer.cpp',language:'cpp',
  title:'相机采集线程比推理线程快，会发生什么？',
  goal:'画出逐帧时间线，用 C++ 模拟有界 FIFO，计算哪一帧被丢弃、哪一帧等得最久，再设计真实线程的等待与关闭流程。',
  diagnostic:diagnostic('单个推理线程每帧占用 4 ms，等待区只有 1 个槽位，满时丢新帧。A、B、C、D 分别在 0、1、2、4 ms 到达。同刻先完成推理并让队首开工，再处理到达。哪帧被丢弃？D 等多久才开始推理？','ready',[
    {id:'slot',label:'B 被丢弃，D 等 0 ms',startStepId:'backlog',feedback:'A 正在推理时不占等待槽。B 先占唯一的等待槽，随后才轮到 C 到达。'},
    {id:'ready',label:'C 被丢弃，D 等 4 ms',feedback:'B 在时刻 4 接替 A 开工，D 随即进入等待区，在时刻 8 开工，等了 4 ms。'},
    {id:'finish',label:'C 被丢弃，D 等 8 ms',startStepId:'latency',feedback:'D 在时刻 12 才完成，但它在时刻 8 就已经开工。要区分排队和推理。'}
  ]),
  steps:[
    {id:'backlog',title:'分开画正在处理的帧和等待的帧',concept:'一名消费者一次处理一帧。容量 C 单指等待区的槽数，所以最多可同时保留 C+1 个尚未完成的帧。消费者空闲时直接接手，忙时把新帧放入队尾。',
      worked:{prompt:'三帧在同一时刻按 A、B、C 顺序到达。消费者起初空闲，等待区容量为 1。逐帧到达后分别发生什么？',solution:'A 立即开工，等候区空。B 入队，等候区为 [B]。C 发现正在处理 A 且槽内已有 B，C 被丢弃。'},
      check:{prompt:'同一时刻依次到达 5 帧，推理时间为 3 ms，消费者起初空闲，等待区改为 2 个槽。这批丢几帧？',expected:'2',hint:'先给第一帧安排消费者，再给后面的帧分配两个等待槽。',explanation:'1 帧处理、2 帧等待，另外 2 帧被丢弃。'}},
    {id:'latency',title:'读出等待时延和完成时延',concept:'为每帧分别记下到达、开始、完成时刻。等待时延=开始−到达，完成时延=完成−到达。队首开工时就释放等待槽。',
      worked:{prompt:'A 在时刻 0 开工，到时刻 5 完成。B 在时刻 2 到达并等待，处理 B 也要 5 ms。B 的两种时延各是多少？',solution:'B 在 5 开工、10 完成，等待 5−2=3 ms，完成时延 10−2=8 ms。'},
      check:{prompt:'单消费者按 FIFO 处理，每帧耗时 5 ms。B 恰在时刻 5 开工。C 随即到达并进入唯一的等待槽。C 从到达到开工等了多少毫秒？',expected:'5',hint:'C 能使用 B 刚释放的槽，要等 B 完成才能开始。',explanation:'C 在 10 开工，10−5=5 ms。'},
      source:{label:'C++ 标准草案 · 单调时钟',url:'https://eel.is/c++draft/time.clock.steady'}}
  ],
  coding:{
    prompt:'实现离散事件模拟，无需创建线程或休眠。arrival_ms 是非负、非递减的到达毫秒数，同刻按输入顺序到达。每帧服务时间相同且为正，capacity≥0，仅计算等待槽。消费者不会抢占正在运行的帧。一个时刻先处理所有已经完成的工作，让队首立即开工，再接收新帧。逐帧返回等待毫秒数，丢弃的新帧记 -1。最多 10⁵ 帧，到达时间与间隔运算使用 64 位整数，所有完成时刻均在其范围内。按事件推进，目标 O(n) 时间。',
    starter:`#include <deque>
#include <stdexcept>
#include <vector>

std::vector<long long> simulate_camera(const std::vector<long long>& arrival_ms,
                                       int capacity, long long service_ms) {
    throw std::logic_error("TODO");
}`,
    tests:`#include <cassert>
#include <iostream>

int main() {
    using Times = std::vector<long long>;
    assert(simulate_camera({}, 1, 4).empty());
    assert(simulate_camera({0, 1, 2, 4}, 1, 4) == Times({0, 3, -1, 4}));
    assert(simulate_camera({0, 0, 0, 4}, 0, 4) == Times({0, -1, -1, 0}));
    assert(simulate_camera({2, 2, 2, 2, 2}, 2, 3) == Times({0, 3, 6, -1, -1}));
    assert(simulate_camera({0, 1, 2, 6, 40}, 2, 3) == Times({0, 2, 4, 3, 0}));
    assert(simulate_camera({4000000000LL, 4000000001LL}, 1, 9) == Times({0, 8}));
    std::cout << "公开样例通过" << std::endl;
}`,
    command:'c++ -std=c++17 -O2 camera_buffer.cpp -o camera_buffer && ./camera_buffer',expected:'公开样例通过'
  },
  interview:[
    {question:'把模拟换成真实采集线程和推理线程。队列空时消费者怎样等待？没有帧也被唤醒，或者程序恰好在它等待时关闭，应该怎样处理？',
      answer:'用同一把互斥锁保护队列和 closed。消费者执行 cv.wait(lock, [&]{ return closed || !queue.empty(); })，唤醒并重新取得锁后检查谓词，伪唤醒也不会触发空队列出队。有等待槽时，生产者在锁内入队，成功后通知。零等待槽需要与空闲消费者直接交接。关闭时在锁内设 closed，拒收新帧并 notify_all。若约定排空后退出，消费者仅在 closed 且队列空时结束；有帧时在锁内取出、在锁外推理，最后 join 再释放队列。'},
    {question:'线上有人说“每秒推理 30 帧，时延一定小于 34 ms”。怎样用日志检验这句话？相机硬件时间和主机时间能直接相减吗？',
      answer:'吞吐量只描述一段时间内的完成数量。按帧 ID 记录主机收到、入队、开始、结束及丢弃原因，用同一单调时钟计算等待与处理时长，报告各自的 P50/P95/P99、丢帧率与最长队列。若计入曝光到输出，还需标定硬件时钟与主机时钟的偏移和漂移；GPU 异步调用要等实际完成事件。固定输入回放与负载再对比，避免只统计成功帧掩盖持续积压。'}
  ],
  extension:{question:'把等待槽从 1 改为 4，怎样判断新配置更适合实时相机？',
    guidance:'以同一串帧时间戳和推理耗时回放两次。记录总到达数、丢弃数、成功帧的等待分位数，以及在业务期限内完成的帧数占全部到达帧的比例。容量更大可吸收短突发，却会让旧帧滞留；在持续超载和短时突发两类输入上分别测量。'},
  review:{stepId:'latency',prompt:'换一批到达时间 [0,1,2,5] ms，服务时间 5 ms，等待槽为 1。最后一帧从到达到完成用了多少毫秒？',expected:'10',hint:'到时刻 5，首帧结束、第二帧刚开工。最后一帧还需等多久，自己的推理又要多久？',explanation:'最后一帧在 5 到达，10 开工，15 完成，共 15−5=10 ms。'}
};

export const PROJECT_CHAPTERS = [dynamicArray,gridSearch,curveFit,temporalGradient,rosFrame,cameraBuffer];
