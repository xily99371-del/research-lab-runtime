import {readTrainingRecord, saveTrainingRecord} from './training-catalog.js';

// All inputs are synthetic. The reference becomes visible after a complete
// learner report; the saved evidence never grants a server grading verdict.
export const TRANSFER_CHALLENGES = {
  'visual-place-retrieval':{
    title:'把分辨率与几何重排的收益拆开',
    setup:'同一组四张查询图、同一图库，每张只有一个正确地点。每种分辨率先取 Top-3，重排只改变这三个候选的顺序。表格给出正确地点的名次，∅ 表示候选池没有它。',
    headings:['查询','低分原序','低分重排','高分原序','高分重排'],
    rows:[['Q1',1,1,1,1],['Q2',2,1,3,2],['Q3',3,2,2,1],['Q4','∅','∅',2,1]],
    task:'实验前预测哪种开关会改变候选命中率。分别计算两种分辨率的候选 Recall@3 和四个条件的 Recall@1，按查询找出一个“分辨率越高总会更好”的反例。',
    findings:'候选 Recall@3 从 3/4 提高到 4/4。表中四列的 Recall@1 依次是 1/4、2/4、1/4、3/4。重排在低分和高分条件下分别增加 25 和 50 个百分点；只看两端组合会把这两种效应混在一起。',
    boundary:'Q2 在低分重排时排第一，在高分重排时排第二。四张图只能说明这组对照的表现；扩展时固定查询与候选预算，另测延迟和不同场景。'
  },
  'dynamic-array':{
    title:'为每帧追加选择容量策略',
    setup:'从容量 1、大小 0 开始，连续追加 8 帧。满时分配新空间，每个保留的旧元素恰搬一次。比较下面两种明确规定的模型，忽略新元素自身的写入。',
    headings:['策略','满时的新容量'], rows:[['A · 翻倍','2 × 当前容量'],['B · 精确增一','当前容量 + 1']],
    task:'先预测哪种策略会出现更大的单帧延迟。列出触发扩容的帧号、总搬运量和最大单帧搬运量；再把终止条件改为 9 帧，比较最终闲置槽位。用结果检验“搬得少就总更省内存”。',
    findings:'8 帧时 A 在第 2、3、5 帧搬运 1、2、4，合计 7，峰值 4。B 在第 2 至 8 帧搬 1 至 7，合计 28，峰值 7。两者最终容量都是 8。',
    boundary:'追加第 9 帧后 A 的容量为 16，空 7 槽；B 的容量为 9，空 0 槽。搬运量是延迟代理，真实延迟还取决于元素移动、分配器与复用策略。'
  },
  'camera-buffer':{
    title:'队列变大后，有多少相机帧还能赶上截止时间？',
    setup:'下表是固定的采集时刻，也是帧到达等待队列的时刻，单位 ms。消费者初始空闲，按 FIFO 每帧连续处理 4 ms。容量只数等待槽，空闲时可直接开工。同刻先完成服务并启动队首，再按表内顺序处理到达。下游队满时丢新帧。',
    headings:['帧','到达时刻（ms）'],rows:[['A',0],['B',1],['C',2],['D',4],['E',4],['F',5],['G',8]],
    task:'把等待槽从 1 个改为 2 个，其余条件固定。预测哪组能按时完成更多帧，再逐帧写下接收或丢弃、开始与完成时刻。以完成减采集计算端到端时延，统计两组收到的帧数、最大时延与 8 ms 内完成的帧数（含 8 ms）。',
    findings:'1 槽接收 A、B、D、G，接受帧的时延依次为 4、7、8、8 ms。2 槽接收 A、B、C、D、G，时延为 4、7、10、12、12 ms。接收数从 4 增到 5，最大时延从 8 增到 12 ms，按时完成数从 4 降到 2。',
    boundary:'再试一种背压策略。下游保留 1 个等待槽，满时阻塞生产者的投递；相机仍按表中时刻采集，SDK 上游缓冲足以保留所有未投递帧。空位一出现就按采集顺序投递，忽略传输耗时。7 帧全部完成，完成时刻依次为 4、8、12、16、20、24、28 ms。G 自采集到完成用 20 ms，只有 A、B 按时。等待转移到了上游；若硬件不能保留帧或能主动降采样，还需重新测量采集与丢帧。'
  },
  'grid-shortest-path':{
    title:'把等步长搜索迁移到带通行时间的图',
    setup:'有向图的六条边如下。A 组把所有边都设为 1，B 组使用表中的通行时间。起点为 S，终点为 T。相同图结构用于两组。',
    headings:['有向边','B 组秒数'],rows:[['S → T',7],['S → A',2],['A → T',2],['S → B',1],['B → C',1],['C → T',1]],
    task:'先预测 BFS 首次发现的终点能否用于两组。枚举三条路线，列出边数与 B 组总秒数；比较“最少边数”和“最短时间”的结果。拿掉 S→T 后再检查结论。',
    findings:'三条路线按直达、经 A、经 B 与 C 的顺序，边数为 1、2、3，耗时为 7、4、3。A 组的最优路线是直达。B 组若跟随 BFS 会用 7 秒，非负权最短路只需 3 秒。',
    boundary:'删掉直达边后，BFS 会选经 A 的 2 步 4 秒，仍比 3 步路线慢 1 秒。边权相同时 FIFO 分层成立，非负可变边权需要比较累计代价。'
  },
  'pointcloud-arc':{
    title:'用留出点检查点云圆弧拟合的稳健性',
    setup:'圆心固定为 (2,1)，单位米。将截面训练点 P5 替换一次，P1–P4 与一个独立留出点保持固定。拟合半径分别取训练点径向距离的均值与中位数。',
    headings:['点','原坐标','替换后'],rows:[['P1','(5,1)','同左'],['P2','(2,4)','同左'],['P3','(−1,1)','同左'],['P4','(2,−2)','同左'],['P5','(3.8,3.4)','(7.4,8.2)'],['留出点','(0.2,−1.4)','同左']],
    task:'先预测哪种拟合会受 P5 改动影响。对两个点集各拟合两次，记录半径与留出点的绝对径向误差。再把五个训练距离换成 [3,3,9,9,9]，检查中位数稳健性的边界。',
    findings:'原训练距离全为 3，留出点距离也是 3。替换后 P5 距离为 9，均值半径 4.2、中位数半径 3；留出误差分别为 1.2 米和 0 米。',
    boundary:'在 [3,3,9,9,9] 上，中位数为 9，留出误差达 6 米。多数异常时中位数也会偏离真值。本实验固定了圆心和切面，不能量化圆心估计或斜切引入的偏差。'
  },
  'temporal-gradient':{
    title:'同一预测器，为什么换一种时间切分就失准',
    setup:'四段彼此独立的采集事件，每段有两个重叠窗口，表中区间覆盖输入及目标时刻。用固定的简单预测器：若训练见过事件码，预测该事件的训练目标均值；未见过时预测所有训练目标的均值。',
    headings:['事件码','窗口 1','窗口 2','两个目标'],rows:[['A','[0,2]','[1,3]','10,10'],['B','[10,12]','[11,13]','20,20'],['C','[20,22]','[21,23]','30,30'],['D','[30,32]','[31,33]','40,40']],
    task:'部署目标是预测新事件。先预测哪种验证更接近部署。切分一用每段第一个窗口训练、第二个验证。切分二用时刻 20 之前的 A/B 训练、C/D 验证。写出两组预测及平均绝对误差 MAE。',
    findings:'切分一按事件码预测 10、20、30、40，MAE=0。切分二遇到两个新事件，只能预测训练均值 15；四个验证误差为 15、15、25、25，MAE=20。',
    boundary:'同事件、重叠窗口可让记忆器取得满分。若上线目标本来就是同一事件的下一时刻，则应重新说明信息可见性。如果 C/D 的真实目标碰巧全为 15，留出 MAE 也会为 0，不能由此证明模型学会了时间规律。'
  },
  'ros-time-frame':{
    title:'用两档车速区分时间错配与外参误差',
    setup:'地标固定在地图 x=10 米。车体朝向 +x，t=0、1、2 秒时车体 x 依次为 0、1、4 米，两段内各自匀速。下表是无噪声前向测距。',
    headings:['观测时刻（秒）','车体系距离（米）'],rows:[[0.5,9.5],[1.5,7.5]],
    task:'分别重建两次地标位置。对照组用正确位姿；组 A 单独把查询位姿调晚 0.1 秒；组 B 用正确时间，但给前向距离统一加 0.2 米。记录各组有符号误差，并说明单一匀速片段为何不足以辨别原因。',
    findings:'正确重建均为 10 米。组 A 估出 10.1、10.3 米，有符号误差随速度从 +0.1 变为 +0.3 米。组 B 均估出 10.2 米，两次误差都是 +0.2 米。',
    boundary:'若始终以 2 m/s 匀速，晚 0.1 秒与前向外参多 0.2 米会产生同样的偏差。真实系统可加入静止、转弯和多速度片段，分别控制时移与外参再比较残差。'
  }
};

const fields = [
  ['hypothesis','实验假设与对照条件'],
  ['observation','实际观测（手算或本地运行的数值）'],
  ['limitation','反例、假设边界或局限']
];

export function renderProjectTransfer(panel,ctx,chapter,{e}) {
  const challenge = TRANSFER_CHALLENGES[chapter.id];
  if (!challenge) return;
  const read = ()=>readTrainingRecord(ctx.data.progress,chapter).transferEvidence || {};
  const save = values=>saveTrainingRecord(ctx,chapter,{transferEvidence:{...read(),...values}});
  const details = e('details',null,'retrieval-details');
  details.dataset.transferChallenge = chapter.id;
  details.append(e('summary','迁移实验 · '+challenge.title),e('p',challenge.setup,'retrieval-copy'));
  const table = e('table');
  table.setAttribute('aria-label','合成实验输入');
  const head = table.createTHead().insertRow();
  for (const name of challenge.headings) {
    const header = e('th',name);
    header.scope = 'col';
    head.append(header);
  }
  const body = table.createTBody();
  for (const values of challenge.rows) {
    const row = body.insertRow();
    for (const value of values) row.insertCell().textContent = value;
  }
  const scroller = e('div',null,'transfer-data');
  scroller.append(table);
  details.append(scroller,e('p',challenge.task,'retrieval-copy'));
  const form = e('form');
  const controls = new Map();
  const reference = e('div');
  const status = e('p','','retrieval-feedback');
  status.setAttribute('role','status');

  function showReference() {
    reference.replaceChildren(e('h4','对照要点'),e('p',challenge.findings),e('p',challenge.boundary));
  }
  for (const [key,label] of fields) {
    const wrapper = e('label',label,'learn-field');
    const area = e('textarea');
    area.rows = 2;
    area.required = true;
    area.value = read()[key] || '';
    area.oninput = ()=>{
      save({[key]:area.value,pending:true});
      status.textContent = '草稿已记录，可稍后回来继续。';
      reference.replaceChildren();
    };
    controls.set(key,area);
    wrapper.append(area);
    form.append(wrapper);
  }
  const submit = e('button','保存自述实验并对照要点');
  submit.type = 'submit';
  form.append(submit,status);
  form.onsubmit = event=>{
    event.preventDefault();
    for (const control of controls.values()) {
      if (!control.value.trim()) {
        status.textContent = '请分别写下假设、实际观测和局限。';
        control.focus();
        return;
      }
    }
    save({...Object.fromEntries([...controls].map(([key,area])=>[key,area.value.trim()])),
      pending:false,submittedAt:new Date().toISOString()});
    status.textContent = '已保存自述实验记录，可再次修改。';
    showReference();
  };
  if (read().submittedAt && !read().pending) {
    status.textContent = '已保存自述实验记录，可再次修改。';
    showReference();
  } else if (read().pending) {
    status.textContent = '已恢复上次的实验草稿。';
  }
  details.append(form,reference);
  panel.append(details);
}
