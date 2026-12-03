# Research Lab 系统架构

运行器采用两层环境。Vercel 启动禁止外连的独立 microVM，受信的 Python 监督程序在外层运行；学生 Python、C++17 与 ROS 节点以内层 Ubuntu Noble 的 UID 65534 执行。固定 ROS 探针与 Fast DDS 配置已恢复到仓库。[运行器源码及实测](docs/runner-acceptance-20261202.md)

## 4.3 开发版的数据流

首页入口加载项目训练、模拟与工作区。进入任务中心时再加载题目及公式资源，进入普通课程时再取讲义、推导与实验资料。构建后的资源名包含内容哈希。页面在切换后会忽略前一个页面迟到的加载结果。账户连接按已存会话、邮件回跳或登录动作加载 SDK。[浏览器入口](web/src/app.js) · [资源加载](web/src/page-assets.js) · [分包构建](web/build.mjs)

学习驾驶舱 → 项目目录 → 诊断与补练 → 手写实现及本机公开断言 → 两轮口试 → 次日变式 → 跨周复测。课程内容和试题随静态包发布，当前界面由浏览器渲染。学习历史汇总七个项目的证据，按到期日和中断位置提供入口。四套混合卷在交卷后分别展示手算核对、本人记录的运行输出和口试核对要点。[训练目录](web/src/guided/training-catalog.js) · [学习历史](web/src/guided/training-history.js) · [限时模拟](web/src/guided/mock-view.js)

| 数据 | 版本与持久化方式 |
| --- | --- |
| 项目记录 | 视觉检索继续使用 `progress.u37.learning.retrievalPractice`；其他单元使用对应课程的 `learning.projectPractice[chapterId]`。次日核对逐次保存作答原文与当时的提示状态。跨周作答保存题面、能力点和日期。新一题与草稿关联，刷新后仍按同一题核对。 |
| 普通课程的独立实现 | 提交时将当时的站内帮助来源随作答保存。初次带教与独立实现后的回看分别记录，旧版证据使用其原有记录范围。 |
| 模拟试卷 | `progress.__mockPractice__.attempts` 按作答 ID 保存试卷版本、开始、截止、代码、答案与复盘。旧记录缺少版本字段时按原卷回读。还原后按保存的截止时间收卷。首页模拟补练由手算结论、自评时间和对应基础点核对时间推导。试卷的作答不随补练而改变。 |
| 工作区与账号 | 访客和登录账户使用不同的本地缓存。登录后按版本同步，三方合并保留双方独立字段，用户决定冲突字段用哪一端。导入按数据库 JSONB 文本字节上限校验。 |
| 正式成绩 | 登录浏览器调用同源 `/api/evaluate`。领取、签名结算和当前用户已通过题目的持久摘要由 PostgreSQL 函数提供。算法与 ROS 各按自己的输入契约进入 Sandbox。账户页按提交时间与 ID 稳定分页，每页 20 条，题目和结果筛选在数据库执行。打开具体记录时按账户与提交 ID 取报告。关卡使用通过摘要，不受页面选择限制。 |

六个 SQL 版本可在无云凭据的隔离库从零执行。初次核对时生产已登记前三个。后三个分别扩充题库、补全通过摘要和统一样例与正式提交的运行配额。运行公开样例前先领取私有槽，确认实例停止后归还，释放后的回执继续计入滚动用量。样例回执不含源码，不进入成绩列表。正式作业结束时若无法确认实例停止，签名报告保留当时的回收状态；结算后仍占用原运行槽，直至 180 秒租期届满。[数据库说明](supabase/README.md) · [可复现的数据库验收](web/qa/graded-database.test.mjs)

## 4.2 生产架构审计档案

下文记录初次审计时的配置、数据边界和问题。4.3 各项实现与运行器的复验结果见[发布验收记录](docs/product-goal.md)。

审计日期为 2026-12-02（北京时间）。GitHub `main`、Vercel 生产部署和 Railway 的 ros2-evaluator 部署的提交一致，短 SHA 为 `eb07cc3`。以下架构结合该提交的源码与平台只读元数据。对登录、评测和数据库写入的描述是对实现的核查，本轮没有用生产帐号提交代码、改动用户数据或创建沙箱。

## 运行拓扑

```mermaid
flowchart LR
    Browser["浏览器 · 原生 JS"] -->|"HTML、JS、CSS、字体、课程 JSON"| Static["Vercel 静态站点"]
    Browser -->|"配置、公开样例、登录后提交"| API["Vercel Functions"]
    Browser -->|"邮箱认证"| Auth["Supabase Auth"]
    Browser -->|"用户令牌、工作区、评测历史"| DB["Supabase Data API / PostgreSQL"]
    Browser -->|"访客或帐号缓存"| Local["localStorage"]
    API -->|"验证 Bearer 令牌"| Auth
    API -->|"领取任务、签名结算"| DB
    API -->|"临时 microVM"| VM["Vercel Sandbox / 快照内 supervisor"]
    Git["GitHub main"] --> Static
    Git --> API
    Git --> Railway["Railway · ROS 诊断、受保护源码传输"]
```

用户从同一站点获取页面和评测 API，浏览器也直接连接 Supabase。Railway 的 FastAPI 服务提供 ROS Jazzy 诊断和受保护的源码传输。旧 `POST /v1/ros2/evaluate` 固定返回 410，当前网站提交代码时只请求同源 `/api/evaluate`。2026-11-11 的 3.2 验收文档记载过 Railway 传输源码的发布方式；该历史路径不能单独复原 4.2，传输过滤器会排除 `public` 素材和实验文件中的 Python/Markdown 等格式。[浏览器提交入口](web/src/app.js#L166) · [Railway 服务](app/main.py#L8) · [3.2 历史记录](docs/acceptance-3.2-20261111.md)

## 静态站点与前端依赖

| 层 | 源文件与数据流 |
| --- | --- |
| 页面和路由 | `src/index.html` 声明八个导航项、容器及认证弹窗。`src/app.js` 初始化配置、课程和会话，通过 URL hash 导航，按页生成 DOM。驾驶舱、课程与部分练习视图通过 `guided/learning-ui.js` 转发到 `learning-views.js`，任务中心、记录表单、账户页和同步逻辑集中在入口。[HTML](web/src/index.html) · [路由](web/src/app.js#L83) · [视图入口](web/src/guided/learning-ui.js) |
| 课程内容 | `data/courses.json` 提供稳定 ID 与基础目录。基础、机器学习、视觉、多模态、机器人和研究六个主题模块通过 `guided/catalog.js` 合成 96 个指引，以课程 ID 关联例题、先修课和在线任务。旧讲义通过 `lessons.js`、`advanced-lessons.js`、`remaining-lessons.js`、ROS 专题及公式补充合并。课程视图另用练习梯度、推导实验、实验包、面试题和研究来源表。[课程目录](web/data/courses.json) · [指引与关联](web/src/guided/catalog.js#L7) · [讲义装配](web/src/app.js#L8) · [视图依赖](web/src/guided/learning-views.js) |
| 练习与判题 | 浏览器从三个 `*problems.js` 模块组合 100 道题的题面和语言。`task-progressions.js` 定义递进关系，`assessment-path.js` 映射课程准备度，`task-complexity.js` 提供复杂度参考。服务端 `lib/tasks.js` 合并基础、扩展及 HOT 题的参考解、测试集与比对逻辑。[任务元数据](web/src/task-progressions.js) · [准备度](web/src/guided/assessment-path.js) · [服务端题库](web/lib/tasks.js) |
| 呈现与资源 | `style.css` 提供页面布局。`learning.css` 和 KaTeX CSS 由 JS 的导入关系打包；公式由 `guided/math.js` 渲染。五张主题 SVG 随库放在 `web/public/illustrations/`，实验脚本与说明由构建复制到公开目录。[样式](web/src/style.css) · [公式](web/src/guided/math.js) · [实验](web/experiments/README.md) |

Web 构建目录为 `web/`。Node 22 和 npm 锁文件确定构建环境。构建脚本执行 Node 回归测试，校验课程 ID、前后端题目 ID、递进路径和资源，生成 `public/index.html`、`style.css`、增强版 `courses.json` 和 `release.json`，用 esbuild 生成 ESM `app.js` 及关联 CSS、字体。Vercel 将静态目录与 `web/api/*.js` 函数分别发布。构建时和浏览器初始化时都会调用 `enrichCourses`；新增课程/题目需要相应修改多处硬编码的数量、映射及测试。构建验证覆盖仓库中的题库契约，覆盖不到线上数据库中的领取规则。[构建脚本](web/build.mjs#L29) · [依赖](web/package.json) · [浏览器初始化](web/src/app.js#L211) · [Vercel 配置](web/vercel.json)

## 认证与用户数据

1. 浏览器并发获取 `/api/config` 和 `/courses.json`，用公开的项目 URL 和 anon key 创建 Supabase JS 客户端。SDK 持久化会话、刷新令牌并处理 URL 中的认证回调。注册验证和密码重置的返回地址为当前站点 origin。[初始化](web/src/app.js#L211) · [配置 API](web/api/config.js)
2. 注册、密码登录、发起重置及恢复后的新密码设置使用 Auth SDK。会话变化后，应用切换账户缓存、重新加载云端工作区和历史。评测 API 单独向 `/auth/v1/user` 验证 Bearer 用户令牌并拒绝匿名帐号，然后带原令牌调用 PostgREST RPC。[认证流程](web/src/app.js#L59) · [服务端认证](web/lib/auth.js)
3. 工作区包含 `progress`、`drafts` 两张映射，以及 `research`、`papers`、`weeks`、`attempts`、`mentors`、`projects` 六组列表。课程新阶段数据在 `progress[课程ID].learning`，与旧自评和笔记共存；题目草稿按题目和语言保存，复杂度说明在 `progress.__taskAnalysis__`。服务端评测结果另存 `rl_jobs`。[工作区结构](web/src/state.js) · [阶段模型](web/src/guided/model.js#L19) · [代码草稿与复杂度](web/src/app.js#L154)
4. 五个课程阶段依次为入口检查、讲解与例题、带提示练习、独立实现、迁移与复习。例题核对和提交证据控制后续阶段；课程对评测的准备度允许提前挑战。递进题另校验上关通过和复杂度说明。目前通过判断依赖最近 80 条评测历史，较早的通过记录滑出该窗口后，页面会重新锁关。[课程阶段](web/src/guided/model.js#L2) · [读取历史](web/src/app.js#L58) · [关卡条件](web/src/app.js#L135)

### 本地缓存与云端同步

- 每次编辑立即把当前数据、上次共同基线、云端版本及未同步标志写入 `localStorage`。缓存键为 `research-lab-v34:guest` 或 `research-lab-v34:<用户ID>`。退出后保留帐号缓存。访客合并需要用户在账户页主动确认。[缓存及变更](web/src/app.js#L34) · [账户操作](web/src/app.js#L200)
- 登录时读取本人的 `user_workspace.payload,version`。编辑后防抖 900 ms，以整个工作区调用 `rl_save_workspace(p_payload,p_expected)`。期望版本为零时尝试首次插入，否则按用户和版本条件更新并递增版本。失败时 RPC 返回当前云端版本与数据。联网、窗口重新获得焦点和手动同步按钮也会触发检查。云端同步依靠上述请求与事件。[读取及同步](web/src/app.js#L40) · [事件](web/src/app.js#L82)
- `merge3` 对照基线、本机、云端，按对象字段或带字符串 ID 的列表记录递归合并。检测到同字段冲突后停止自动覆盖，账户页可选取整份云端版本或重新提交整份本机版本。后者也可能覆盖同批远端已改动的其他字段。[合并](web/src/state.js#L5) · [冲突处理](web/src/app.js#L207)
- 每次输入同步序列化整个工作区及基线，大草稿会放大主线程和存储开销。备份 JSON 仅含工作区；导入限制为 10 MiB，归一化把每类列表截到 2,000 项。生产保存 RPC 限制工作区 JSONB 文本为 2,000,000 字节，两端容量不同。[归一化](web/src/state.js#L3) · [备份](web/src/app.js#L200)

### PostgreSQL 与 RLS

2026-12-02 已用 Vercel CSP 中的项目域名匹配到 Supabase 项目 `research-lab-3`（新加坡、PostgreSQL 17.11）。以下来自该项目的 `pg_class`、`pg_policies`、权限、约束、索引、函数定义及迁移历史。未读取用户工作区、源码、成绩或私有配置表中的数据。

| 数据对象 | 已核实的约束与使用方式 |
| --- | --- |
| `public.user_workspace` | 每个帐号一行，`user_id` 为 UUID 主键，保存 `payload jsonb`、`version bigint`、`updated_at`。登录角色有 CRUD 权限，策略按 `auth.uid() = user_id` 限定本人，插入、更新亦校验归属。版本比较在应用选用的保存 RPC 中执行，直接写本人行的授权依然存在。 |
| `public.rl_jobs` | UUID 主键，记录用户、任务、语言、源码、源码哈希、状态、报告和起止时间。登录角色仅获 SELECT 权限与本人行策略，无直接数据写权限。存在 `(user_id, created_at DESC)` 和运行中任务的部分索引。该表与工作区均通过外键关联 `auth.users(id)`，删除用户会级联。 |
| 其余七张 public 表 | `course_catalog` 允许访客和登录用户读取；`code_submissions`、`course_progress`、`paper_notes`、`profiles`、`research_records`、`weekly_tasks` 的读写策略按本人归属。当前 SPA 通过静态 JSON 加载课程并保存单份工作区，没有直接读写这七张表。 |
| 三个 public RPC | `rl_save_workspace(jsonb,bigint) → jsonb`、`rl_claim_job(text,text,text) → uuid`、`rl_finish_job(uuid,text,text) → boolean`。三者均以调用者权限运行，设空 `search_path`，登录角色可执行，匿名角色不可执行。领取和结算分别委托 `rl_private.claim_job` 与 `rl_private.finish_job`，两个私有函数以定义者权限运行并核对调用者身份。 |

九张 public 表均启用 RLS，匿名角色的公开表 SELECT 授权仅见于课程目录。安全顾问报告泄露密码检测关闭；另对私有 `runtime_settings` 的 RLS 无策略给出信息提示，且匿名及登录角色均无该表的 SELECT、INSERT、UPDATE 权限。性能顾问未列出事项。线上迁移历史记录了 `research_lab_core_schema`、`research_lab_verified_runtime_and_sync`、`research_lab_least_privilege_table_grants` 三次迁移（2026-11-11）。Git 仓库没有相应 SQL，隔离复建时需要补齐脱敏的结构基线与后续迁移。[RLS 说明](https://supabase.com/docs/guides/database/postgres/row-level-security) · [密码检测说明](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection)

## 代码评测与隔离边界

1. `GET /api/samples` 将算法题公开测试的输入和预期输出交给页面。用户点击运行样例或正式提交时，浏览器使用当前 access token，向 `POST /api/evaluate` 发送题目、语言、源码和模式。[样例 API](web/api/samples.js) · [浏览器入口](web/src/app.js#L166)
2. 评测函数校验会话、输入大小与语言，生成公开或完整测试集。正式模式调用 `rl_claim_job`，存储源码与哈希并领取 job；样例模式跳过领取与结算。正式领取限制单用户同时 1 个、全局同时 4 个，每用户滚动一分钟最多 6 个、一小时最多 30 个；下一次领取清理超过 180 秒的运行中任务。源码上限 64,000 字节。样例分支未见等价的应用级配额。[评测函数](web/api/evaluate.js#L9)
3. Vercel 从配置快照创建一次性 microVM，请求 1 vCPU、90 秒超时、拒绝联网。函数写入请求，调用快照里的 `/opt/rl-supervisor.py`，读取执行结果并在清理阶段停止 VM。初审提交缺少镜像内部源码。此后的恢复和隔离核验见本页开头的运行器交接。Vercel Function 的 120 秒上限与 microVM 的 90 秒上限作用在不同层。[沙箱和评分](web/api/evaluate.js#L20) · [Vercel 函数配置](web/vercel.json)
4. 算法判题在函数内逐行解析 JSON 并对照预期输出。公开样例显示输入和输出，隐藏测试只显示通过情况。样例直接返回；正式模式对 `job ID + 分隔符 + 报告` 计算 HMAC-SHA256 后调用结算 RPC。数据库校验签名、本人 job 和运行状态，接受的报告最多 200,000 字节。[生成并结算报告](web/api/evaluate.js#L28)

**实际可达性有三处独立阻断。** 登录用户从 UI 正式提交时，`executeCode` 引用只在 `renderCode` 内定义的 `locked`，请求发出前即会报错。即使修正前端，生产 `rl_private.claim_job` 仍只登记原有的 22 个算法 ID 和 4 个 ROS ID，新增 34+40 道算法题会在领取环节被拒。对于 4 道 ROS 题，当前 API 先设空测试列表，随后的空列表检查直接返回 400。登记 100 道题、构建成功和历史快照验收均不能证明 100 道题的正式提交可用。[按钮与变量作用域](web/src/app.js#L135) · [提交引用](web/src/app.js#L171) · [任务注册](web/lib/tasks.js#L5) · [空测试判断](web/api/evaluate.js#L18)

## 部署配置和外部依赖

| 所在层 | 配置与维护责任 |
| --- | --- |
| Vercel 站点 | 以 `web/` 为根执行 `npm run build`；输出 `public/`。配置为评测、运行时检查和快照操作分别设置函数时限。CSP 将 Supabase HTTPS/WSS 域名写死，独立 Supabase 环境还需要调整对应部署的 CSP。[部署配置](web/vercel.json) |
| Supabase | `SUPABASE_URL`、`SUPABASE_ANON_KEY` 为浏览器和服务端认证所需；`/api/config` 会公开这两项。数据隔离由用户令牌、角色权限与 RLS 提供。[配置端点](web/api/config.js) · [服务端 RPC 客户端](web/lib/auth.js) |
| Vercel Sandbox | `SANDBOX_SNAPSHOT_ID` 选择执行镜像，`GRADER_SIGNING_KEY` 用于正式结算和维护端点的 HMAC。SDK 另需当前项目可用的 Sandbox 身份权限。`runnerConfigured` 只表示两个环境变量均非空。初审时的只读清单显示三枚快照在北京时间 2026-12-11 至 12-12 到期，未解密生产绑定，因此不能确定生产使用哪枚。旧维护端点可运行固定检查或克隆仍存活的快照。[评测](web/api/evaluate.js) · [固定检查](web/api/runtime-check.js) · [维护端点](web/api/base-snapshot.js) |
| Railway | 基于 ROS Jazzy 镜像安装 FastAPI、Uvicorn 和 ROS 依赖，以非 root 用户启动，端口读 `PORT`（默认 8080）。健康检查为 `GET /health`；`/capabilities` 提供能力声明。受保护的 `/internal/release` 依赖 `RL_RELEASE_KEY`。[Dockerfile](Dockerfile) · [Railway 配置](railway.json) · [服务实现](app/main.py) |
| GitHub Actions | push 到 main 或 PR 时运行源码规范化、重算锁文件、安装、依赖审计、构建和 Python 语法检查。在 main 上可能自动提交修改；规范化脚本会写入源文件。单纯运行本地构建与运行整套 CI 的副作用不同。[工作流](.github/workflows/ci.yml) · [源码规范化](scripts/finalize-source.mjs) |

本次对生产确认到部署、数据库元数据和权限定义层。真实邮箱收信、跨设备登录后的数据回读、从学习者提交直到沙箱执行及签名成绩落库的全链路，仍需在隔离环境用测试帐号验收。建议的修复顺序与验收条件见 [TODO.md](TODO.md)。
