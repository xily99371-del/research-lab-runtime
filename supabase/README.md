# 数据库迁移与本地验收

按文件名前缀升序执行 [migrations](migrations/) 即可在具有 Supabase 基础设施的空应用库中建立 Research Lab 的表、RLS、业务函数和索引。基础设施提供 `auth.users`、`auth.uid()`、`anon` 和 `authenticated` 角色，以及安装在 `extensions` schema 的 pgcrypto。测试环境用合成身份核对账户隔离与多个用户的共享运行配额。

| 版本 | 内容 |
| --- | --- |
| `20261111065146` | 工作区、早期学习记录、所有者策略及授予登录角色的表权限 |
| `20261111072738` | 评测作业、工作区乐观锁、领取、签名结算与私有运行参数 |
| `20261111084452` | 收紧匿名和登录角色的表级权限 |
| `20261202114818` | 96 道算法题和 4 道 ROS 题的领取契约及语言检查 |
| `20261202115420` | 当前账户已通过题目的去重摘要及部分索引 |
| `20261202124212` | 样例租约、正式/样例共享的原子领取和滚动用量限制 |

前三个版本取自 2026-12-02 只读核对的生产迁移历史。签名参数由 SQL 在新数据库首次执行时随机生成，仓库只保存生成逻辑。完整集成环境需要让评测函数的 `GRADER_SIGNING_KEY` 与该环境的私有设置配对。生产库在审计日已经登记前三个版本；其后版本尚待按发布流程核准。部署新客户端与评测函数前应先确认目标库已具备对应 RPC。

样例与正式提交共用每人 1 个运行位、全局 4 个运行位，以及每人每分钟最多 6 次、每小时最多 30 次的领取预算。服务端为每次样例生成随机令牌，只将其 SHA-256 摘要交给领取函数；结束时用原令牌与租约 ID 释放。令牌留在评测函数内，释放后仍计入滚动用量。正式报告写入时若未确认虚拟机回收，评测服务会在签名报告中记录 `runner_release_pending: true`。成绩当即可以回读，个人与全局运行位保留到最初领取后 180 秒。到期后，两种提交都可重新领取，原成绩和通过记录继续保留。样例租约也在领取 180 秒后自动让出运行位，超过一小时的样例回执在后续成功领取时清理。样例不写入成绩历史。领取 RPC 使用 PostgreSQL 默认的 READ COMMITTED 隔离级别，取得互斥锁后再读取上一笔已提交的领取结果。

## 从空库复验

在仓库根目录使用 Node.js 22。测试使用内存 PostgreSQL（PGlite），进程退出后释放，无需真实 Supabase、Vercel 凭据或 Docker。

```sh
npm ci --prefix web
npm ci --prefix supabase/tests
npm test --prefix supabase/tests
```

第一项集成测试运行全部迁移，验证 196 组合法的题目与语言组合、非法组合、并发领取、工作区和评测记录的两账户隔离、有效签名写入、无效签名拒绝及结算幂等结果；随后验证排在最近 80 次之外的通过记录、样例与正式提交的混合并发和频次上限、租约过期、重复释放、错误令牌与跨账户拒绝，以及样例不进入成绩历史。签名正式成绩在回收待确认期间仍可回读，两种领取均受限；测试调整领取时间来复核 180 秒到期后两种领取恢复且原成绩完整。

第二项直接运行站点的 `/api/evaluate` 处理器。认证和沙箱返回使用本地替身，领取、Node 端签名、数据库校验、成绩写入、RLS 下的回读和摘要查询均走实际实现，覆盖 `two_sum`、`recall_at_k`、`ros_topic`。真实邮箱投递、线上沙箱执行、ROS 通信探针和生产密钥配对需在对应环境另验。[联动测试](../web/qa/graded-database.test.mjs)

如已有**全新的本地测试 PostgreSQL**，也可通过 `node supabase/tests/claim-catalog.mjs | psql -X -v ON_ERROR_STOP=1 -d grader_test` 直接运行 SQL 验收。脚本会在事务中创建临时基础设施角色和 schema，测试后回滚。运行账户需要创建角色与安装 pgcrypto 的权限。

## 用真实本地账号核对完整提交

从仓库根目录使用 Node.js 22。可用已启动的隔离 Supabase 环境，也可用本仓库的脚本创建仅绑定回环地址的 PostgreSQL、GoTrue、PostgREST 和临时测试账号。工具目录需要包含 GoTrue 及其随包提供的 `migrations/`、PostgREST，以及 `pg@8.23.1` 和与本机系统架构相符的 `@embedded-postgres/<platform>-<arch>@17.12.0-beta.19`。本轮使用 PostgreSQL 17.12、GoTrue 2.199.0、PostgREST 16.6。[GoTrue v2.199.0](https://github.com/supabase/auth/releases/tag/v2.199.0) · [PostgREST v16.6](https://github.com/PostgREST/postgrest/releases/tag/v16.6)

```sh
npm ci --prefix web
npm run build --prefix web
node supabase/tests/local-auth-stack.mjs /path/to/test-tools graded real-graded study
```

在另一终端读取启动器为对应场景生成的环境文件，再执行浏览器脚本。可用系统 Chrome，或先安装 Playwright Chromium 后省略 `PLAYWRIGHT_CHANNEL=chrome`。测试账号使用已确认的 `@example.invalid` 合成地址。结束后在栈启动终端按 Ctrl-C 回收进程和数据。

```sh
source /path/printed/by/local-auth-stack/graded.env
PLAYWRIGHT_CHANNEL=chrome node supabase/tests/browser-graded-flow.mjs
# 在具有目标项目权限且已配置 Vercel OIDC 的环境运行固定参考作答
source /path/printed/by/local-auth-stack/real-graded.env
PLAYWRIGHT_CHANNEL=chrome RL_TEST_RUNNER_MODE=vercel RL_TEST_RUNNER_SNAPSHOT_ID=snap_... \
  node supabase/tests/browser-graded-flow.mjs
```

从同一栈以另一个终端和合成账号验收跨设备学习。脚本用独立 Chrome 会话模拟电脑和手机，核对项目草稿、模拟试卷的原截止时间、交卷结果、次日与下周复习记录。

```sh
source /path/printed/by/local-auth-stack/study.env
PLAYWRIGHT_CHANNEL=chrome node supabase/tests/browser-study-resume.mjs
```

两种评测运行模式均使用真实登录、网站处理器、数据库作业领取、签名结算和行级权限。全本机模式使用固定作答适配器。Vercel 模式使用目标快照中的真实监督程序。算法覆盖公开样例、错误作答、Python、C++17 和四元数，ROS 覆盖 Topic、Service、Action 与 TF。试题和测试输入来自仓库，只有固定代码与合成用例会交给沙箱。[浏览器验收](tests/browser-graded-flow.mjs) · [学习恢复验收](tests/browser-study-resume.mjs)

要单独验证长期历史，启动隔离栈时传入 `--history`。脚本为两个合成账户写入 87 条与 4 条正式历史，并构造跨页时刻完全相同的记录。第一次读取只选择摘要列；打开一项时按当前用户与提交 ID 读取报告。列表排序用原始时间戳和 ID，沿用现有权限与索引。

```sh
node supabase/tests/local-auth-stack.mjs /path/to/test-tools --history
# 另一个终端
source /path/printed/by/local-auth-stack/history.env
PLAYWRIGHT_CHANNEL=chrome node supabase/tests/browser-grade-history.mjs
```

要验证注册确认和密码重置链接，在临时工具目录另装 `smtp-server@3.21.9` 与 `mailparser@3.15.2`。`--mail-check` 会关闭自动确认，从浏览器触发注册和找回，捕获 GoTrue 发送的两封合成邮件，再使用两个全新浏览器会话打开链接。回环 SMTP 和邮件都只用于本次测试。生产环境的 SMTP、真实收信和域名回跳需用对应环境复验。

```sh
npm install --prefix /path/to/test-tools --save-exact smtp-server@3.21.9 mailparser@3.15.2
PLAYWRIGHT_CHANNEL=chrome node supabase/tests/local-auth-stack.mjs /path/to/test-tools --mail-check
```

要复验既有库升级，单独运行以下命令。脚本先应用前三条，在合成账户下保存工作区并签名结算一条成绩，再应用新增三条。最后核对旧记录逐字段一致、仍可用同一签名配置完成旧题和新题，以及通过摘要和共享样例租约可用。

```sh
node supabase/tests/local-auth-stack.mjs /path/to/test-tools --upgrade-check
```
