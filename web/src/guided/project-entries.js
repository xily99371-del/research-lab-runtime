import {checkAnswer} from './model.js';

// Each diagnostic samples one prerequisite and points to existing courses.
export const PROJECT_ENTRIES = [
  {
    id: 'cpp', chapter: 'dynamic-array', name: '计算机基础 · C++ 容器',
    question: '一个动态数组初始容量为 1，装满时扩为原来的两倍。从空数组连续插入 5 个元素，只数扩容时搬走的旧元素，一共搬了几个？',
    answer: '7', hint: '分别画出容量从 1 到 2、2 到 4、4 到 8 时，旧数组里有几个元素。',
    why: '三次扩容分别搬走 1、2、4 个旧元素，共 7 个。增长策略是本题的假设。',
    stretch: '为什么一次插入可能是 O(n)，连续追加的均摊成本仍是 O(1)？扩容后保留的元素指针还能用吗？',
    bridge: 'u8', deeper: 'u2'
  },
  {
    id: 'search', chapter: 'grid-shortest-path', name: '算法机考 · 图搜索',
    question: '有向边为 S→A、S→B、A→T、B→T。BFS 从 S 开始，仅在出队时标记已访问，入队前只检查该标记。按 FIFO 遍历到队列清空，T 会入队几次？',
    answer: '2', hint: '写出 S 出队后的队列。处理完 A 时，T 已经入队，它此时有访问标记吗？',
    why: 'A 和 B 出队时，T 都还没有出队，两条边都会将它加入队列。',
    stretch: '独立写出无权图的 BFS。用菱形图和不可达顶点测试，解释为什么在首次入队时记录前驱可以还原一条最短路。',
    bridge: 'u3', deeper: 'u15'
  },
  {
    id: 'systems', chapter: 'camera-buffer', name: '系统基础 · 相机帧队列',
    question: '一个推理线程每帧固定耗时 5 ms，等待队列只有一个槽，另有一帧可在服务。三帧在 0、1、2 ms 先后抵达，初始空闲。第三帧到达时有几个空等待槽？',
    answer: '0', hint: '在 2 ms 时，第一帧仍在推理。看看唯一的等待槽里放着哪一帧。',
    why: '第一帧还在服务，第二帧占满了等待槽。第三帧如按丢新策略会被丢弃。',
    stretch: '如果生产者改为阻塞等待，采集、排队和推理三个环节分别要留什么时间戳，才能找到端到端延迟的来源？',
    bridge: 'u5', deeper: 'u14'
  },
  {
    id: 'geometry', chapter: 'pointcloud-arc', name: '点云几何 · 曲线拟合',
    question: '圆心已知，四个观测点到圆心的距离是 1、1、1、5 米。选择半径 r，使四个径向残差 (r − d) 的平方和最小。r 是多少米？',
    answer: '2', hint: '先只看一个点：损失 (r − d)² 对 r 的导数是 2(r − d)。四项相加后令导数等于零。',
    why: '导数为 2(4r − 8)，二阶导数为 8，所以最优半径是 2 米。',
    stretch: '把平方损失换成绝对值损失会怎样？再放开圆心，只看到一小段圆弧时，怎样构造两个难以区分的候选圆？',
    bridge: 'u21', deeper: 'u39'
  },
  {
    id: 'temporal', chapter: 'temporal-gradient', name: '深度学习 · 时序预测',
    question: '先把时序模型缩成一步预测 ŷ = wx。上一个时刻的读数 x = 2，下一个真实值 y = 5，当前 w = 1。对损失 (ŷ − y)²/2，梯度 ∂L/∂w 等于多少？',
    answer: '-6', hint: '先算预测误差 ŷ − y，再乘上预测值对权重的导数 x。',
    why: '预测值为 2，梯度为 (2 − 5) × 2 = −6。取小的正学习率做梯度下降会增大 w。',
    stretch: '用有限差分核对梯度。换成有重叠窗口的真实序列后，如何按时间或事件划分训练集，并与简单基线公平比较？',
    bridge: 'u20', deeper: 'u86'
  },
  {
    id: 'robot', chapter: 'ros-time-frame', name: 'ROS 机器人 · 坐标与定位',
    question: '同一时刻，机器人原点在地图坐标 (2, 1) 米，机体相对地图逆时针旋转 90°。机体系中的点 (1, 0) 变换到地图系后，y 坐标是多少米？',
    answer: '2', hint: '先把机体的正 x 方向画到地图上，再加机器人原点的地图坐标。',
    why: '旋转后相对位移是 (0, 1)，再平移到地图中得到 (2, 2)。',
    stretch: '画出正变换和逆变换。如果静止地标随机器人移动而在地图中漂移，如何用时间戳与 TF 日志区分时间错配和外参偏差？',
    bridge: 'u72', deeper: 'u74'
  }
];

export function projectEntryPicker(ctx, openCourse, openChapter) {
  const panel = document.createElement('details');
  panel.className = 'learn-details project-entries';
  const summary = document.createElement('summary');
  summary.textContent = '按项目选择补课起点';
  const label = document.createElement('label');
  label.className = 'learn-field';
  label.textContent = '想先检查哪项基础？';
  const select = document.createElement('select');
  select.add(new Option('选择方向', ''));
  for (const entry of PROJECT_ENTRIES) select.add(new Option(entry.name, entry.id));
  label.append(select);
  const body = document.createElement('div');
  const progress = () => ctx.data.progress.__journey__?.entryChecks || {};

  function courseLink(id, prefix) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = prefix + (ctx.courses.find(course => course.id === id)?.title || id);
    button.onclick = () => openCourse(id);
    return button;
  }

  function showEntry() {
    body.replaceChildren();
    const entry = PROJECT_ENTRIES.find(item => item.id === select.value);
    if (!entry) return;
    const form = document.createElement('form');
    form.className = 'learn-check';
    const field = document.createElement('label');
    field.className = 'learn-field';
    field.textContent = entry.question;
    const answer = document.createElement('input');
    answer.type = 'text';
    answer.inputMode = 'text';
    answer.placeholder = '填入数值';
    answer.required = true;
    answer.value = progress()[entry.id]?.answer || '';
    field.append(answer);
    const check = document.createElement('button');
    check.type = 'submit';
    check.textContent = '核对起点';
    const feedback = document.createElement('p');
    feedback.setAttribute('role', 'status');
    const next = document.createElement('div');
    next.className = 'actions';

    function showResult(value) {
      const correct = checkAnswer(value, entry.answer);
      feedback.textContent = correct ? entry.why + '  追问：' + entry.stretch : entry.hint;
      const train = document.createElement('button');
      train.type = 'button';
      train.textContent = '进入本方向手写训练';
      train.onclick = () => openChapter(entry.chapter);
      next.replaceChildren(train,correct ? courseLink(entry.deeper, '深入练习 · ') : courseLink(entry.bridge, '补这一环 · '));
    }

    form.onsubmit = event => {
      event.preventDefault();
      const value = answer.value.trim();
      if (!value) { answer.focus(); return; }
      const journey = ctx.data.progress.__journey__ ||= {};
      journey.entryChecks ||= {};
      journey.entryChecks[entry.id] = {answer: value};
      ctx.changed();
      showResult(value);
    };
    if (answer.value) showResult(answer.value);
    else next.append(courseLink(entry.bridge, '直接打开 · '));
    form.append(field, check, feedback, next);
    body.append(form);
  }

  select.onchange = showEntry;
  panel.append(summary, label, body);
  return panel;
}
