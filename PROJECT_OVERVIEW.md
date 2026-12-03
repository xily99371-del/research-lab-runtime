# Research Lab 项目概况

运行器的监督程序、ROS 探针、依赖锁与制备入口已纳入 `runner/`。生产使用 Vercel Sandbox；Railway 承担项目原有的诊断服务。快照、实测范围及网站版本见[运行器交接](docs/runner-acceptance-20261202.md)。

## 当前工作区 · 4.3.0 开发版

学习驾驶舱可选择视觉地点检索、点云几何、C++ 容器、图搜索、操作系统与并发、时序深度学习和 ROS 定位。每个项目按起点诊断、按需补练、独立实现、两轮口试和延迟复测推进。记录可对照首次诊断、首次准备验证的源代码与当前稿；两轮口试分别保留首次回答、后续重答与修正依据。次日核对会留存首次错答和提示使用情况。已通过的单元可以做迁移实验及跨周复习，跨周失误后可对同一能力点换数据重练。限时模拟将不同项目放进同一场考试，复盘可回到某个算错的步骤。学习记录、课程目录、正式题库共用原有工作区。[项目学习路线](docs/project-learning-path.md) · [迭代记录和发布证据](docs/product-goal.md)

| 4.3 新增目录或入口 | 用途 |
| --- | --- |
| `scripts/pack-guest-preview.mjs`、`scripts/verify-guest-preview.mjs` | 从指定提交生成独立访客站。普通静态 HTTP 服务可以承载项目训练、资料和公开样例。进度保存在访问该站的浏览器。 |
| `web/src/guided/training-catalog.js`、`retrieval-*.js`、`module-projects.js`、`project-entries.js` | 项目与课程的对应关系、诊断、渐进推导、编程、追问和复习入口 |
| `web/src/guided/training-history.js`、`project-transfer.js`、`weekly-*.js` | 跨单元记录、迁移实验、复测日程和答案历史 |
| `web/src/guided/mock-*.js`、`mock.css` | 限时试卷、交卷、复盘及补练 |
| `web/src/grade-history.js` | 账户页正式提交按题目与结果筛选，逐页查看并打开原报告 |
| `supabase/migrations/`、`supabase/tests/` | 数据库结构演进和隔离库验收 |
| `web/preview.mjs`、`web/qa/`、`web/tests/` | 访客开发服务、浏览器回归、下载契约和单元测试 |

## 4.2 已部署版本审计档案

下列目录、问题和数量均取自初次审计的提交。涉及 4.3 修复的事项以[当前待办](TODO.md)为准。

审计日期为 2026-12-02。本次交接以 `main` 的 `eb07cc3` 为源码基线，Web 包版本为 **4.2.0**。当前代码仍兼容旧版课程 ID 和学习记录，并保留 3.x 的本地缓存命名。阅读旧验收记录时，应同时核对提交号和对应的题库规模。[GitHub 源码基线](https://github.com/xily99371-del/research-lab-runtime/tree/eb07cc39f50b108d55758dc103fca6ee312bb344) · [线上入口](https://research-lab-learning.vercel.app)

| 交接文档 | 可查的问题 |
| --- | --- |
| [项目概况](PROJECT_OVERVIEW.md) | 平台提供哪些学习功能，入口和源文件在哪里？ |
| [系统架构](ARCHITECTURE.md) | 浏览器、函数、数据库、隔离运行器与 Railway 如何分工？ |
| [开发指南](DEVELOPMENT_GUIDE.md) | 从干净检出如何安装、构建、在本地查看和核对部署配置？ |
| [待优化事项](TODO.md) | 哪些问题会阻断学习或判题，怎样验证修复？ |

## 从入口看功能

首页是 `web/src/index.html`。浏览器通过 hash 在八个视图之间切换，由 `web/src/app.js` 把选中的视图渲染到同一个 `#page` 节点。登录与密码恢复使用页面内的对话框。[HTML 外壳](web/src/index.html) · [入口及路由](web/src/app.js)

| 页面及 hash | 用户可以做什么 | 实现位置（相对 `web/src/`） |
| --- | --- | --- |
| 学习驾驶舱 `#dashboard` | 在共同基础、视觉与三维、ROS 与机器人、Transformer 与多模态四条路线中选择主线，继续下一单元，查看例题、学习证据、通过题数和到期复习 | `guided/learning-views.js` 的 `renderJourneyHome`，`guided/model.js` 的 `ROUTES` |
| 课程与讲解 `#courses` | 按方向和关键词查找课程，核对例题，保存推导笔记，使用分层提示，提交独立实现和研究迁移证据，安排复习 | `guided/learning-views.js`、`guided/model.js`、`guided/math.js` |
| 任务中心 / 在线评测 `#code` | 筛选题目、选择语言、查看公开输入输出、编辑与保存草稿、记录复杂度分析。界面提供运行公开样例和正式提交两种动作，正式链路有下节所列阻断 | `app.js` 的 `renderCode` 与 `executeCode`，`task-progressions.js`、`guided/assessment-path.js` |
| 研究与实验 `#research` | 记录假设、基线、实验配置、结果与失败案例；课程附带的 Python 实验另行下载到本地运行 | `app.js` 的 `recordConfigs.research`，`guided/experiment-packs.js` |
| 论文笔记 `#papers` | 新建和编辑论文条目，记录出处、方法、证据、局限与疑问 | `app.js` 的 `recordConfigs.papers` |
| 周计划 `#weeks` | 从课程加入任务，设置预计小时，标记执行状态，从计划返回对应课程 | `app.js` 的 `recordConfigs.weeks`，`guided/learning-views.js` 的 `plan` |
| 导师联系 `#mentors` | 维护导师、实验室、联系状态和跟进笔记 | `app.js` 的 `recordConfigs.mentors` |
| 账户与数据 `#account` | 注册、登录、恢复密码，同步工作区，导入导出 JSON，合入本机访客记录，选择冲突版本，查看提交历史 | `app.js` 的 `auth`、`sync`、`renderAccount`，`state.js` |

## 课程、练习与评测的实际覆盖

**96 门课程分布在六个方向**。计算机基础与工程 15 门，机器学习与深度学习 15 门，计算机视觉与三维视觉 18 门，大模型与多模态智能 21 门，机器人与 ROS 2 有 15 门，科研方法与系统能力 12 门。课程目录按稳定 ID 连接讲义和分阶段引导。每门课依次提供入口检查、讲解与例题、带提示练习、独立实现、迁移与复习。例题答案可在本地核对，学习者填报的实现与实验证据有单独的提交标记。[基础目录](web/data/courses.json) · [六方向引导注册](web/src/guided/catalog.js) · [阶段与证据模型](web/src/guided/model.js)

**资源按课程挂载**。16 门有数学推导实验室，23 门共收录 40 个面试主问题，12 门有论文与源码对照，4 门有额外实践阶梯。面试视图可生成提示词，由学习者复制到 ChatGPT。5 份 Python 实验和 5 张 SVG 图覆盖贝叶斯与优化、多视图几何、点云配准、SLAM 因子图与 Transformer 注意力。[课程扩展视图](web/src/guided/learning-views.js) · [面试题库](web/src/guided/interview-bank.js) · [实验](web/experiments/) · [插图](web/public/illustrations/)

**题库共 100 道**，含 96 道 Python/C++17 算法题和 4 道 ROS 2 Python 集成题，分为 18 条递进路径。README 的“另有 4 道”容易造成重复计数；构建断言与生产发布清单均将这 4 道计入总数。所有题都有课程准备度映射。准备度根据例题核对和练习证据提供建议。同一题目路径中的后续正式提交另有前一关通过与复杂度分析要求。公开样例列表允许浏览，执行代码需登录，ROS 题仅设计了完整集成评测。[构建时覆盖校验](web/build.mjs) · [题目路径](web/src/task-progressions.js) · [准备度映射](web/src/guided/assessment-path.js) · [公开样例接口](web/api/samples.js)

### 正式评测的三个独立阻断

| 层级 | 当前行为 | 用户影响 |
| --- | --- | --- |
| 浏览器提交 | `renderCode` 局部计算 `locked`，`executeCode` 在另一个作用域读取它。以虚拟登录会话运行该函数，得到 `ReferenceError: locked is not defined`，发起请求数为 0 | 即使首关显示可提交，也到不了评测 API。[提交入口](web/src/app.js) |
| 数据库领取任务 | 生产库只读函数元数据表明，`public.rl_claim_job` 调用的 `rl_private.claim_job` 仅认可旧的 22 道算法题和 4 道 ROS 题。Web 已注册 100 道 | 修复浏览器后，新增的 74 道题仍无法领取正式任务。[调用入口](web/api/evaluate.js) · [数据库证据及范围](ARCHITECTURE.md) |
| ROS 分发 | `evaluate.js` 为 ROS 设定空测试数组，随后的空数组判断会提前返回 HTTP 400 | 即使客户端修复且快照参数齐备，四道 ROS 题仍到不了隔离运行器。[分发逻辑](web/api/evaluate.js) |

这三项来自不同层，影响范围有重叠。课程数量和构建校验表明内容已注册，正式评测恢复情况须用真实入口、领取任务、执行与保存成绩的完整流程验证。[待办与验收条件](TODO.md)

## 模块地图

| 模块 | 源头、依赖与产物 |
| --- | --- |
| 课程装配 | `data/courses.json` 提供基础目录，`guided/catalog.js` 汇集六组引导，`lessons.js`、`advanced-lessons.js`、`remaining-lessons.js`、`ros-middleware-lesson.js` 和公式补充提供正文。Web 入口将数据交给 `guided/learning-ui.js` 导出的视图。 |
| 题目与评分 | `src/*problems.js` 定义用户能看到的题面，`src/task-progressions.js` 定义关卡顺序，`lib/*tasks.js` 提供服务端样例和测试，`api/evaluate.js` 验证请求、创建 Vercel Sandbox 并尝试写回成绩。 |
| 学习档案与身份 | 浏览器以访客或用户 ID 为本机缓存分区。登录后由 Supabase Auth 管理会话，通过工作区 RPC 与 PostgreSQL 同步。正式提交历史从 `rl_jobs` 单独读取，最近 80 条历史会影响当前通过数的显示。 |
| 样式与发布 | `style.css` 是全局样式。`guided/learning.css` 与 KaTeX 样式从 JS 导入。esbuild 生成浏览器包、CSS 和字体，构建脚本将课程 JSON、版本信息和 Python 实验放进 `web/public/`。 |
| 运行诊断 | 仓库根的 `Dockerfile`、`railway.json`、`app/main.py` 描述 Railway 的 FastAPI 诊断服务。浏览器评测调用 Vercel 的 `/api/evaluate`，函数创建 Sandbox。该路径没有向 Railway 转发参评代码。 |

## 源码目录全表

目录树列出基线提交的全部 84 个跟踪文件。根目录新增的四份交接文档见页首导航。构建生成的 JS、CSS、字体、课程和版本 JSON、实验副本由 `web/build.mjs` 写入。五张受版控的插图与生成物共用 `web/public/`。

```text
research-lab-runtime/
├── .dockerignore
├── .github/
│   └── workflows/
│       └── ci.yml
├── Dockerfile
├── README.md
├── app/
│   ├── __init__.py
│   └── main.py
├── docs/
│   ├── acceptance-3.2-20261111.md
│   ├── assessment-bridge-3.7.md
│   ├── assessment-expansion-4.0.md
│   ├── learning-rebuild-3.6.md
│   └── learning-upgrade-3.4.md
├── railway.json
├── scripts/
│   └── finalize-source.mjs
└── web/
    ├── api/
    │   ├── base-snapshot.js
    │   ├── config.js
    │   ├── evaluate.js
    │   ├── runtime-check.js
    │   └── samples.js
    ├── build.mjs
    ├── data/
    │   └── courses.json
    ├── experiments/
    │   ├── 01_bayes_and_optimization.py
    │   ├── 02_multiview_geometry.py
    │   ├── 03_pointcloud_registration.py
    │   ├── 04_slam_factor_graph.py
    │   ├── 05_transformer_attention.py
    │   ├── README.md
    │   └── requirements.txt
    ├── lib/
    │   ├── auth.js
    │   ├── expanded-tasks.js
    │   ├── hot100-tasks.js
    │   └── tasks.js
    ├── package-lock.json
    ├── package.json
    ├── public/
    │   └── illustrations/
    │       ├── bayes-optimization.svg
    │       ├── multiview-geometry.svg
    │       ├── pointcloud-icp.svg
    │       ├── slam-factor-graph.svg
    │       └── transformer-attention.svg
    ├── qa/
    │   ├── assessment-bank-100.mjs
    │   ├── assessment-bank-60.mjs
    │   └── staged-browser.mjs
    ├── src/
    │   ├── advanced-lessons.js
    │   ├── app.js
    │   ├── expanded-problems.js
    │   ├── guided/
    │   │   ├── assessment-path.js
    │   │   ├── catalog.js
    │   │   ├── derivation-labs.js
    │   │   ├── experiment-packs.js
    │   │   ├── feedback.js
    │   │   ├── foundations.js
    │   │   ├── interview-bank.js
    │   │   ├── learning-ui.js
    │   │   ├── learning-views.js
    │   │   ├── learning.css
    │   │   ├── machine-learning.js
    │   │   ├── math.js
    │   │   ├── model.js
    │   │   ├── multimodal.js
    │   │   ├── practice-ladders.js
    │   │   ├── research-source-map.js
    │   │   ├── research.js
    │   │   ├── robotics.js
    │   │   └── vision.js
    │   ├── hot100-problems.js
    │   ├── index.html
    │   ├── lesson-formulas.js
    │   ├── lessons.js
    │   ├── lora-guided.js
    │   ├── problems.js
    │   ├── remaining-lessons.js
    │   ├── ros-middleware-lesson.js
    │   ├── state.js
    │   ├── style.css
    │   ├── task-complexity.js
    │   └── task-progressions.js
    ├── tests/
    │   ├── assessment-path.test.mjs
    │   ├── core.test.mjs
    │   ├── expanded-tasks.test.mjs
    │   ├── feedback.test.mjs
    │   ├── guided-curriculum.test.mjs
    │   ├── hot100-tasks.test.mjs
    │   ├── lora-guided.test.mjs
    │   └── task-progressions.test.mjs
    └── vercel.json
```
