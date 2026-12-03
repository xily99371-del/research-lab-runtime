const steps = {
  'visual-place-retrieval':['recall','recall'], 'dynamic-array':['moves','sum'],
  'grid-shortest-path':['layers','layers'], 'pointcloud-arc':['mean','median'],
  'temporal-gradient':['chain','windows'], 'ros-time-frame':['time','frame'],
  'camera-buffer':['latency','backlog']
};
export function weeklyStepId(chapterId,round) {
  return steps[chapterId]?.[(round-1)%2];
}

// variant advances the data within the same skill. Older unsubmitted drafts
// use their original inputs exactly once, then retain a snapshot like new ones.
export function makeWeeklyPrompt(chapterId,round,variant=0) {
  if (!Number.isSafeInteger(round) || round<1) throw new Error('复测轮次应为正整数');
  if (!Number.isSafeInteger(variant) || variant<0) throw new Error('变式编号应为非负整数');
  const seed=Math.floor((round-1)/2)%52;
  return {...question(chapterId,round,3+seed+variant,false),stepId:weeklyStepId(chapterId,round)};
}
export function legacyWeeklyPrompt(chapterId,round) {
  return {...question(chapterId,round,(round-1)%7+3,true),stepId:weeklyStepId(chapterId,round)};
}
function question(chapterId,round,n,legacy) {
  const alternate=round%2===0;
  switch(chapterId) {
    case 'visual-place-retrieval': {
      const total=legacy ? 12 : 4*n+5;
      if (alternate) {
        const extra=legacy ? 1+round%3 : n%2===0 ? n : 2*n;
        const covered=legacy ? n : 4;
        return {prompt:`有 ${total} 个查询。粗排 Top-4 已覆盖 ${covered} 个查询的正确地点，扩大到 Top-8 后额外找回 ${extra} 个。理想重排后的 Recall@1 上界提高了多少？填比例或分数。`, expected:`${extra}/${total}`, explanation:`每个新增覆盖的查询最多多贡献一次命中，提升上界为 ${extra}/${total}。实际重排仍可能排错。`};
      }
      const singleHits=legacy || n%2===0 ? n : 3*n;
      return {prompt:`有 ${total} 个查询。Top-3 中有 ${singleHits} 个查询各找回一个正确地点，另有 1 个查询找回两个正确地点，其余均未命中。查询级 Recall@3 是多少？`,expected:`${singleHits+1}/${total}`,explanation:'每个查询最多记一次，分母是查询数。'};
    }
    case 'dynamic-array': {
      const initial=legacy ? 1 : n-1;
      const cap=legacy ? 2**n : 8*initial;
      return alternate ? {prompt:`容量初始为 ${initial}，装满后翻倍。连续插入恰好 ${cap} 个元素时，累计拷贝了多少个旧元素？`,expected:String(cap-initial),explanation:`最后一次从 ${cap/2} 扩为 ${cap}，几何级数和为 ${cap-initial}。`} :
        {prompt:`容器当前 size 与 capacity 都是 ${cap}。现在再追加 ${cap} 个元素，满时翻倍。不计新元素写入，本段操作会搬运几个旧元素？`,expected:String(cap),explanation:`第一次追加触发搬运 ${cap} 个，之后直到恰好填满新空间都无须再扩容。`};
    }
    case 'camera-buffer': {
      const rule = '单消费者初始空闲，FIFO，不抢占，满时丢新帧。容量只数等待槽。同刻先完成服务并启动队首，再按输入顺序处理到达。';
      if (alternate) {
        return {prompt:rule+`有 2 个等待槽，每帧服务 4 ms。第 0 ms 同时到达 ${n} 帧，第 4 ms 同时到达 ${n+1} 帧，之后没有新帧。两批合计丢几帧？`,
          expected:String(2*n-3),explanation:`首批 1 帧开工、2 帧排队，丢 ${n-3} 帧。第 4 ms 队首开工，腾出 1 个等待槽，第二批丢 ${n} 帧。合计 ${2*n-3} 帧。`};
      }
      return {prompt:rule+`有 1 个等待槽，每帧服务 ${n} ms。A 至 F 的到达时刻依次为 0、1、${n}、${n}、${n+1}、${2*n} ms。F 从到达到完成的时延是多少毫秒？`,
        expected:String(2*n),explanation:`A、B、C 依次在 0、${n}、${2*n} ms 开工，D、E 因等待槽已满而丢弃。F 等到 ${3*n} ms 开工，在 ${4*n} ms 完成；等待与服务各占 ${n} ms。`};
    }
    case 'grid-shortest-path': {
      const width=legacy ? 2 : n-1;
      return alternate ? {prompt:`一条单位边走廊顶点依次为 0 到 ${2*n+1}。同时从两个端点做多源 BFS，顶点 ${n+1} 到最近源点的距离是多少？`,expected:String(n),explanation:`两端到它的距离分别为 ${n+1} 和 ${n}，取小者。`} :
        {prompt:`无障碍网格从 (0,0) 到 (${n},${width})，每步只可上下左右走一格。最短路比允许四向加对角线（每步也为 1）的情形多几步？`,expected:String(width),explanation:`四向需 ${n+width} 步，对角移动可同时消去两个方向的差值，需 ${n} 步。`};
    }
    case 'pointcloud-arc':
      return alternate ? {prompt:`固定圆心，径向距离为 2、2、2、${2+n}。平方损失的最优半径比绝对值损失的最优半径大多少？`,expected:`${n}/4`,explanation:`均值为 2+${n}/4，中位数为 2。`} :
        {prompt:`固定圆心，三个径向观测的距离是 1、1、${n}，权重为 1、1、2。最小化加权径向残差平方和，最优半径是多少？`,expected:`${2+2*n}/4`,explanation:'对半径求导，最优值为距离的加权和除以权重和。'};
    case 'temporal-gradient': {
      const error=legacy ? 8 : n+2;
      return alternate ? {prompt:`窗口长 3，在时刻 t 的已有观测依次是 ${n-1}、${n}、${n+1}。下一时刻的真实值为 ${n+error}。严格因果的窗口均值基线在这一步的绝对误差是多少？`,expected:String(error),explanation:`只能用三个已知观测，均值为 ${n}。把目标放进窗口会改变预测协议。`} :
        {prompt:`ŷ=wx，w=2，x=${n}。目标值恰好比预测值小 2。损失为 (ŷ−y)²/2，梯度 ∂L/∂w 为多少？`,expected:String(2*n),explanation:`误差为正 2，乘输入 ${n} 得到梯度。`};
    }
    case 'ros-time-frame':
      return alternate ? {prompt:`地图系中机器人原点为 (0,${n})，机体相对地图顺时针旋转 90°。机体前方 2 米的观测点，其地图 y 坐标是多少米？`,expected:String(n-2),explanation:'机体正 x 对应地图负 y，先旋转再加平移。'} :
        {prompt:`机器人沿地图 x 负方向匀速 ${n} m/s，朝向不变。误用晚 200 ms 的位姿变换静止地标，估计 x 减去正确 x 是多少米？`,expected:`-${n}/5`,explanation:`带符号速度为 −${n}，乘 0.2 秒。`};
    default: throw new Error('没有对应的周复测单元');
  }
}
