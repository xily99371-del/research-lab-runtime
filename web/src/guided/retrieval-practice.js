const diagnosticOptions = [
  {id:'dot', label:'第一名 B，Recall@2 = 1/2', startStepId:'cosine'},
  {id:'ready', label:'第一名 A，Recall@2 = 1/2'},
  {id:'ascending', label:'第一名 C，Recall@2 = 1/2', startStepId:'ranking'},
  {id:'count', label:'第一名 A，Recall@2 = 1/4', startStepId:'recall'},
  {id:'start', label:'我还算不出，先看一个小例子', startStepId:'cosine'}
];

const starter = `from math import sqrt


def rank_places(query, gallery, k):
    """gallery 是 [(地点ID, 向量), ...]。返回前 k 个地点 ID。"""
    raise NotImplementedError


def recall_at_k(rankings, positives, k):
    """每个查询有一个候选 ID 列表和一个正确 ID 集合。返回命中查询比例。"""
    raise NotImplementedError`;

const publicTests = `if __name__ == "__main__":
    gallery = [("B", [8, 6]), ("C", [0, 2]), ("A", [2, 0])]
    first = rank_places([1, 0], gallery, 3)
    second = rank_places([0, 1], gallery, 3)
    assert first == ["A", "B", "C"], ("水平查询", first)
    assert second == ["C", "B", "A"], ("竖直查询", second)
    assert rank_places([1, 0], [("Y", [2, 0]), ("X", [2, 0])], 1) == ["X"], "同分时按 ID 升序"
    assert rank_places([1, 0], gallery, 0) == [], "K=0"
    assert rank_places([1, 0], gallery, 9) == first, "K 大于图库大小"
    positives = [{"A", "B"}, {"A"}]
    assert recall_at_k([first, second], positives, 2) == 0.5, "同一查询命中两个正确 ID 也只计一次"
    assert recall_at_k([first, second], positives, 3) == 1.0, "扩大候选范围"
    assert recall_at_k([first, second], positives, 0) == 0.0, "空候选"
    print("公开样例通过")`;

export const RETRIEVAL_CHAPTER = {
  id:'visual-place-retrieval',
  title:'视觉地点检索：从一张查询图到 Recall@K',
  goal:'给定现成的图像描述向量，独立写出候选排序与地点检索 Recall@K，并解释一次漏检。',
  diagnostic:{
    prompt:'图库图像的向量为 A=(2,0)、B=(8,6)、C=(0,2)。\n第一张查询图的向量为 (1,0)，正确匹配是 B。第二张查询图的候选已排为 C、B、A，正确匹配是 A。\n第一张图按余弦相似度排序，谁排第一？两个查询合起来的地点检索 Recall@2 是多少？',
    options:diagnosticOptions,
    passId:'ready',
    feedback:{
      ready:'A 的方向与 q₁ 完全一致。q₁ 前两名含 B，q₂ 前两名没有 A，两个查询命中一个。可以直接手写实现。',
      dot:'B 的点积为 8，A 的点积为 2。向量长度不同，先看看除以长度以后会发生什么。',
      ascending:'C 与 q₁ 垂直，余弦为 0。相似度越大越靠前，下一步先练排序。',
      count:'你找对了第一名。两个查询各贡献一次命中机会，分母是查询数 2。',
      start:'先用两个向量算一次相似度，再回到这组候选。'
    }
  },
  steps:[
    {
      id:'cosine', title:'消除向量长度的影响',
      concept:'余弦相似度等于两向量的点积除以两个长度的乘积。把同一个非零向量放大两倍，方向和余弦相似度保持不变。',
      worked:{prompt:'q=(1,0)，A=(1,0)，B=(3,4)。为什么按点积取第一会选 B？',solution:'点积是 1 和 3。A 长度为 1，B 长度为 5，余弦分别是 1 和 3/5，归一化后 A 排在前面。'},
      check:{prompt:'换成 q=(0,2)，候选 D=(6,8)。它们的余弦是多少？可填小数或分数。',expected:'0.8',hint:'只需算 0×6+2×8，再分别求两个向量的长度。',explanation:'点积 16，长度 2 与 10，余弦为 16/20 = 0.8。'}
    },
    {
      id:'ranking', title:'从相似度得到 Top-K',
      concept:'先对全部图库候选评分，按分数降序取前 K 个。本章约定同分时按地点 ID 升序，便于复查结果。',
      worked:{prompt:'若 C 得 0、B 得 0.8、A 得 1，Top-2 的 ID 是什么？',solution:'排序为 A、B、C，取前两个得到 A、B。'},
      check:{prompt:'D 得 0.6，C 得 0.9，B 得 0.6。按得分降序、同分按 ID 升序，写下 Top-2 的 ID，用逗号分隔。',expected:'C,B',hint:'先写唯一最高分；另外两个同分，再比较 B 和 D 的 ID。',explanation:'C 得分最高。同分的 B 排在 D 前，输出 C,B。'}
    },
    {
      id:'recall', title:'把候选命中换成查询命中率',
      concept:'本章沿用 NetVLAD 的地点检索评估口径：前 K 名含至少一个正确地点的查询数除以查询总数。论文按地理距离判断正确，本章直接给出正确地点集合。平台算法题 recall_at_k 则统计单个查询找回了多少比例的相关 ID，分母为相关 ID 总数。',
      source:{label:'NetVLAD（CVPR 2016）· 地点评估方法',url:'https://openaccess.thecvf.com/content_cvpr_2016/papers/Arandjelovic_NetVLAD_CNN_Architecture_CVPR_2016_paper.pdf#page=6'},
      worked:{prompt:'q₁ 的候选为 A、B、C，正确集合为 {A,B}；q₂ 的候选为 C、B、A，正确集合为 {A}。Recall@2 是多少？',solution:'q₁ 命中，贡献 1；q₂ 漏检，贡献 0。合计 1/2。'},
      check:{prompt:'三个查询的第一个正确地点分别排第 2、第 1、第 3。Recall@2 是多少？可填分数。',expected:'2/3',hint:'逐个标记第一个正确地点的位置是否 ≤ 2。',explanation:'前两个查询命中，第三个漏掉，命中率 2/3。'}
    }
  ],
  coding:{
    prompt:'独立写出下面约定的两个函数。下一步可以下载实现和公开测试，在本机验证。输入向量非零、等维，地点 ID 唯一，K 为非负整数。按余弦降序、同分按 ID 升序。K 大于候选数时取全部。每个查询有非空正确集合，查询总数至少为 1。先用标准库写通，再解释图库规模增大时哪一步最慢。',
    python:starter, tests:publicTests, command:'python3 retrieval.py', expected:'公开样例通过'
  },
  interview:[
    {question:'如果图库里的每个向量都乘以各自的正数，点积排序和余弦排序分别会怎样？请给一个会交换第一名的例子。',answer:'余弦不变，点积可能变化。例如 q=(1,0)，A=(2,0)，B=(1,1)。原点积为 2、1，把 B 放大三倍后变成 2、3。A 与 B 的余弦始终分别为 1 和 1/√2。'},
    {question:'粗检索 Top-10 在 100 次查询中有 72 次含正确地点。只重排这 10 个候选，Recall@1 的理论上界是多少？要超过该上界，先改哪里？',answer:'上界为 72%。理想重排可把这 72 个查询的一个正确地点提到第一，剩下 28 个的候选池里没有正确地点。要提升上界，先检查粗检索的描述向量、索引及候选数量，再测候选池命中率。'}
  ],
  extension:{
    question:'项目追问：提高输入分辨率并加入几何重排后，怎样判断是哪一步带来了提升？',
    guidance:'固定同一批查询、图库、正例与 K。交叉比较两档分辨率和开关重排的四个组合；每档分辨率先生成一次候选，再给该档两种重排设置复用。分别报告候选 Recall@K、最终 Recall@1 和延迟。对同一查询比较命中变化，抽查遮挡与视角变化的失败例。若候选池没有正确图像，改进重排也无法修复该次漏检。'
  },
  review:{stepId:'recall',prompt:'换一组查询。4 个查询的首个正确地点分别在第 1、4、2、7 位。只保留前 4 名再重排，理想情况下 Recall@1 最高能到多少？',expected:'0.75',hint:'只数前 4 名里至少出现过一个正确地点的查询。',explanation:'第 1、2、3 个查询可在各自候选池内把正确地点提到第一，最后一个无法挽回。上界 3/4。'}
};

function numericAnswer(text) {
  const number = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/;
  if (text.endsWith('%')) {
    const part = text.slice(0,-1).trim();
    return number.test(part) ? Number(part)/100 : NaN;
  }
  const parts = text.split('/').map(part=>part.trim());
  if (parts.length===1 && number.test(parts[0])) return Number(parts[0]);
  if (parts.length===2 && parts.every(part=>number.test(part)) && Number(parts[1])!==0) {
    return Number(parts[0])/Number(parts[1]);
  }
  return NaN;
}

export function checkRetrievalAnswer(actual, expected) {
  const clean = value=>String(value??'').normalize('NFKC').replace(/−/g,'-').trim();
  const target = clean(expected);
  const text = clean(actual);
  if (!text || !target) return false;
  const numeric = numericAnswer(target);
  if (Number.isFinite(numeric)) return Math.abs(numericAnswer(text)-numeric)<=0.0001;
  const ids = value=>value.toUpperCase().split(/[、,\s]+/).join(',');
  return ids(text)===ids(target);
}
