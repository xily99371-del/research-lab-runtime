export const PYTHON_REPEAT_PAPERS = {
  'windows-dl-v1': {
    filename:'replay_mean.py',
    brief:'回放标签延迟到达的预测过程，比较误差与预测覆盖率。',
    signature:'def replay_mean(rows, validation_start):  # -> (predictions, mae)',
    preamble:'',
    task:'回放一个标签延迟到达的在线预测器。rows 中每条记录是 (发出预测的时刻, 标签确认时刻, 真实值)，按发出时刻非递减排列。确认时刻严格晚于本条发出时刻，各条的确认顺序可能不同。时刻均为整数，真实值为绝对值不超过 10⁶ 的整数。\n\n预测发出时，取此刻及以前已确认的所有标签的均值。同一时刻先接收全部到期标签，再发出预测。训练段和验证段的标签都在各自确认后加入均值。没有已确认标签时预测为 None。\n\n只返回发出时刻 ≥ validation_start 的预测，按输入顺序排列；再用这些预测对应的真实值计算平均绝对误差，跳过 None。返回 (预测列表, 平均绝对误差)，没有可评分的预测时误差为 None。记录数最多 2×10⁵，要求 O(n log n) 或更快。',
    example:'rows=[(0,4,8),(1,2,2),(2,5,5),(4,8,7),(5,9,5)]，验证从 2 开始。时刻 2 只收到 2，时刻 4 收到 2 和 8，时刻 5 又收到标签 5。预测依次为 [2,5,5]，对应真实值 [5,7,5]，返回 ([2,5,5], 5/3)。',
    checks:`if __name__ == "__main__":
    from math import isclose

    def check(rows, start, expected, expected_mae):
        predictions, mae = replay_mean(rows, start)
        assert len(predictions) == len(expected)
        for actual, wanted in zip(predictions, expected):
            if wanted is None:
                assert actual is None
            else:
                assert actual is not None and isclose(actual, wanted, abs_tol=1e-9)
        if expected_mae is None:
            assert mae is None
        else:
            assert mae is not None and isclose(mae, expected_mae, abs_tol=1e-9)

    check([(0,4,8),(1,2,2),(2,5,5),(4,8,7),(5,9,5)], 2, [2,5,5], 5/3)
    check([(0,9,90),(0,1,0),(1,4,4),(2,6,-2)], 1, [0,0], 3)
    check([(0,2,-2),(1,2,4),(2,3,0),(2,4,5)], 2, [1,1], 2.5)
    check([(2,3,7),(2,5,1),(3,6,-1)], 2, [None,None,7], 8)
    check([(0,3,9),(1,4,3)], 1, [None], None)
    check([(0,1,2)], 3, [], None)
    check([], 0, [], None)
    print("OK")`,
    oral:'把时刻 0 发出、时刻 9 才确认的标签值从 90 改成 900。时刻 2 和时刻 9 的预测分别可能怎样变？给出在代码里判定可用标签的条件，再说明验证段出现的一个标签何时能参与后续预测。',
    rubric:'时刻 2 的预测必须保持原值。时刻 9 收到这次修正后，若此时共有 k 个已确认标签，均值增加 810/k。筛选依据是确认时刻 ≤ 发出预测的时刻。验证段中已确认的标签可以用于更新后续预测，前提是上线时也能在此刻取得它。',
    transfer:'上线后，一个模型在 10 次验证预测中只给出 2 个数，误差都是 0。另一个模型给出全部 10 个数，MAE 为 1。怎样重做比较，才能决定上线用哪个？',
    transferRubric:'先报告覆盖率 2/10 和 10/10，各自在可预测子集上的 MAE 分母不同。可以在共同覆盖的两次上比较误差，再为拒答约定实际可用的回退预测或代价，按十次都计分。若 8 次回退的绝对误差都是 3，第一个方案全量 MAE 为 2.4。保留同一验证时间段与标签确认规则。'
  },
  'frames-fit-v1': {
    filename:'segment_offsets.py',
    brief:'把地图点变换到机体系，计算有限线段的最近位置与距离。',
    signature:'def segment_offsets(map_points, pose, length):  # -> list[tuple[float, float]]',
    preamble:'import math\n',
    task:'机器人前方有一条有限参考线段，在机体系中从 (0,0) 到 (length,0)，length ≥ 0。输入的点已经在地图系中。pose=(tx,ty,yaw) 描述机体系到地图系的位姿，平移单位为米，yaw 单位为弧度，逆时针为正。\n\n对每个地图点，找出线段上离它最近的位置，返回 (s,d)。s 是从线段起点沿线段量出的米数，范围为 [0,length]；d 是该点到最近位置的非负欧氏距离。超出端点时取最近端点。零长度时整段退化为起点。点坐标和位姿平移的绝对值均不超过 10⁶，length 在 [0,10⁶] 内，yaw 在 [−π,π] 内。点数不超过 2×10⁵，按原顺序输出，要求 O(n) 时间。',
    example:'pose=(10,2,π/2)，length=3。地图点 (8,3) 在机体系中为 (1,2)，最近位置在段内。点 (10,7) 在机体系中为 (5,0)，比终点远 2 米。依次输入这两个点，返回 [(1,2),(3,2)]。',
    checks:`if __name__ == "__main__":
    from math import isclose, pi, sqrt

    def check(points, pose, length, expected):
        actual = segment_offsets(points, pose, length)
        assert len(actual) == len(expected)
        for (s, d), (wanted_s, wanted_d) in zip(actual, expected):
            assert isclose(s, wanted_s, abs_tol=1e-8)
            assert isclose(d, wanted_d, abs_tol=1e-8)

    check([(8,3),(10,7),(11,1)], (10,2,pi/2), 3, [(1,2),(3,2),(0,sqrt(2))])
    check([(-3,4),(2,-3),(6,-4),(0,0),(4,0)], (0,0,0), 4,
          [(0,5),(2,3),(4,sqrt(20)),(0,0),(4,0)])
    check([(2,2),(3,1)], (2,3,-pi/2), 2, [(1,0),(2,1)])
    check([(4,7),(1,3)], (1,3,0), 0, [(0,5),(0,0)])
    check([], (0,0,0), 3, [])
    print("OK")`,
    oral:'机体系中线段从 (0,0) 到 (3,0)。对点 (4,0) 和 (2,1) 分别手算 (s,d)。若直接取点到无限直线的距离，哪个点会判错？位姿给的是机体系到地图系，从地图点求局部坐标要按什么顺序处理？',
    rubric:'两点依次得到 (3,1) 和 (2,1)。第一个点虽然在直线上，却离有限端点 1 米；第二个点的垂足在段内。先从地图点减去 (tx,ty)，再以 −yaw 旋转到机体系。最近位置取局部 x 截到 [0,length] 的值。',
    transfer:'实际墙面比地图标注长。地图只画了 x∈[0,2] 的墙，机体系与地图系本来重合，观测点为 (1,0)、(2.3,0)。有人把两点的 x 都减 0.3，发现残差全部为零，据此修改外参。这个判断成立吗？提出一个独立验证办法。',
    transferRubric:'改动前距离是 0 和 0.3，改动后是 0 和 0。端点的标注误差也能产生这种下降，而沿墙移动仍可让内点落在段上。可固定这次外参，在留出的垂直墙面或位置已知的角点上比较改动前后的坐标误差，并分开统计端点附近与段内点。'
  }
};
