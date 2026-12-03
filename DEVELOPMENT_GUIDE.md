# Research Lab 本地开发与部署核对

评测环境的独立制备入口、依赖锁和固定回归均随仓库提供。维护前先核对项目身份、当前生产绑定和目标快照。构建和验收各用独立实例。[制备步骤](runner/README.md) · [云端验收](docs/runner-acceptance-20261202.md)

## 4.3 开发与验收

从仓库根目录开始。使用 Node.js 22、npm、Python 3 和支持 C++17 的编译器。运行访客预览会先构建，并在终端打印本机地址。它提供课程、工作区缓存、公开题面和样例接口。使用浏览器中独立的访客会话即可练习。公开课程与账户配置分别加载。账户连接暂时中断时，先使用访客工作区。恢复连接后，账户草稿与访客草稿各自保留。

```sh
npm ci --prefix web
npm run preview --prefix web
```

以下命令同样在仓库根目录执行。浏览器验收会自行在回环地址选择临时端口。若本机已有兼容版 Chrome，可跳过下载并使用 `PLAYWRIGHT_CHANNEL=chrome npm run qa --prefix web`。

```sh
npm ci --prefix web
npm run build --prefix web
npm ci --prefix supabase/tests
npm test --prefix supabase/tests
node --test web/qa/mock-downloads.test.mjs web/qa/project-downloads.test.mjs
(cd web && npx --no-install playwright install chromium)
npm run qa --prefix web
```

自动化覆盖七个项目的完整学习路径、迁移实验、跨周复习、四套混合卷，以及所有项目和试卷下载文件的编译执行、11 个窄屏页面状态的自动可访问性扫描、学习导航与正式评测。隔离库覆盖真实迁移、签名、行级权限和两个合成账户。云端运行器验收使用固定参考实现，具体结果与仍待核准的发布步骤随[迭代记录](docs/product-goal.md)更新。[CI 配置](.github/workflows/ci.yml) · [数据库测试依赖与约定](supabase/README.md)

### 准备独立访客试学包

在仓库根目录执行下列命令。打包器从指定 Git 提交导出源码，在临时目录用锁文件安装和构建，再将已验证提交的静态资源放入新的目标目录。需要 Node.js 22、npm、Git 和 tar。重复打包时选一个新的目标目录。浏览器验收使用上节安装的 Playwright 与 Chromium。

```sh
mkdir -p artifacts/guest-preview
node scripts/pack-guest-preview.mjs research-lab/4.3-candidate artifacts/guest-preview/trial
node scripts/verify-guest-preview.mjs artifacts/guest-preview/trial
```

学习者只需取得 `.vercel/output/static/` 的内容。在含 `index.html` 的目录运行以下命令，并打开 `http://127.0.0.1:8000/`。保留原浏览器和端口即可在下次启动时取回访客记录。要从另一个端口或设备继续，先在「账户与数据」导出工作区。

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

普通文件服务器通过 `/guest-data/` 提供访客配置与公开样例。若后续使用 Vercel 预览环境，完整项目的 `.vercel/output/config.json` 将相同数据映射到原有 `/api/config` 和 `/api/samples?task_id=…` 接口。产物只包含静态文件与路由，连接策略限于同源。线上访问保护及发布后的实际响应需要在目标环境另验。[打包器](scripts/pack-guest-preview.mjs) · [本机验收](scripts/verify-guest-preview.mjs) · [Vercel Build Output API](https://vercel.com/docs/build-output-api/configuration)

## 4.3 正式发布与回退

**目标环境。** 2026-12-02 23:51 北京时间只读复核，`research-lab-learning.vercel.app` 在项目 `research-lab-learning`（`prj_FRX1EhSy99SKXk16spuYAP2AR1yw`）下，当前为 READY 的 Production 部署 `dpl_4vQhUPd1dU3hTSb9HcooPqARwvtN`。`/release.json` 与 Vercel 都指向 `main` 的 `eb07cc39f50b108d55758dc103fca6ee312bb344`，公网版本为 4.2.0。该部署切换记录中的运行器快照 `snap_Bi7YFRW4o3KfC2xIJGXDuNQFAuSy` 在平台上仍为 `created`（`iad1`），两数之和样例接口返回两组数据。每次发布重新读取这些值，保留可回退的部署 ID。[线上发布清单](https://research-lab-learning.vercel.app/release.json) · [运行器切换及灾备记录](docs/runner-acceptance-20261202.md)

1. **验收确定的 Git 提交。** 从仓库根目录执行下例，用实值替换大写参数。目标目录须尚未创建。传入隔离原生工具目录时也会测试真实 PostgreSQL、Auth 和 PostgREST。省略该选项时，报告中这一项为 `not-configured`。使用 Playwright 自带 Chromium 时去掉 `PLAYWRIGHT_CHANNEL=chrome` 并加 `--install-browser`。保存输出中的 `release-check.json`，以其中的完整提交 SHA、迁移文件哈希和各项结果核对后面每一步。[验收脚本](scripts/verify-release.mjs) · [原生工具准备](supabase/README.md)

   ```sh
   PLAYWRIGHT_CHANNEL=chrome node scripts/verify-release.mjs GIT_REF NEW_DIRECTORY --native-tools TOOL_DIRECTORY
   ```

2. **确认数据库和恢复点。** 本次 Supabase 管理面返回 `https://gjmbyqchmljlcxmnfynj.supabase.co`。该地址与正式站 `/api/config` 一致，首页响应及候选 `web/vercel.json` 的 `connect-src` 都列出这个主机的 HTTPS、WSS。若使用独立测试库，测试部署须允许对应主机，并在该库的 Auth 设置核对 Site URL 和允许回跳的应用 origin。上线前由数据库维护者在目标项目的 Database → Backups 中记录实际可恢复的备份 ID 和 UTC 时间，或启用 PITR 时记录覆盖迁移前的可恢复区间和选定时刻。若使用自管备份，先在隔离库验证包含所需身份、工作区和成绩数据，并可恢复。记录可接受的数据损失窗口，再决定是否进入迁移。本次只读预检未确认生产备份、PITR 或托管邮件送达。[数据库备份](https://supabase.com/docs/guides/platform/backups) · [Auth 回跳地址](https://supabase.com/docs/guides/auth/redirect-urls)

3. **在切换应用前按版本迁移。** 本次读到生产库已登记 `20261111065146`、`20261111072738`、`20261111084452`。从验收通过的提交核对目标项目迁移历史，再预览待执行版本。使用支持 `--remote` 的 Supabase CLI 可在仓库根目录执行 `supabase migration list --remote=gjmbyqchmljlcxmnfynj` 和 `supabase db push --dry-run --remote=gjmbyqchmljlcxmnfynj`。按当前基线，仅应新增下表三条。迁移清单或目标项目有差异时先查明。经批准后由一名维护者执行相同目标的 `supabase db push --remote=gjmbyqchmljlcxmnfynj`，复查六个版本及新 RPC 的签名与授权。若中途失败，按实际已登记的版本定位，再预览剩余迁移。[迁移文件](supabase/migrations/) · [Supabase 迁移流程](https://supabase.com/docs/guides/deployment/database-migrations)

   | 顺序 | 迁移版本 | 核查内容 |
   | --- | --- | --- |
   | 1 | `20261202114818` | 领取题目扩展到 96 道算法题和 4 道 ROS 题，保留原有正式提交接口。 |
   | 2 | `20261202115420` | `rl_passed_task_ids()` 返回当前账户全部已通过的题目，用于解锁和统计。 |
   | 3 | `20261202124212` | `rl_claim_sample`、`rl_release_sample` 与正式领取共享运行额度，公开样例运行使用单独的租约。 |

4. **在 Production 配置下复核将要接流量的构建。** 在 Vercel 核对项目、Git 来源、构建目录 `web`、输出目录 `public` 和 Node.js 22。通过项目身份配置 Supabase 和运行器，并核对评测签名与目标库匹配。环境变量修改只对后续部署生效，变更 Production 绑定后须从已验收提交重新构建。先创建暂不分配正式域名的 Production 部署，在其独立地址核对 `/release.json` 的 SHA、`/api/config` 的版本与项目 URL、首页 CSP 和公开样例。在获准的测试邮箱检查注册确认、重置邮件和新密码登录；用获准的合成账户核对两端续学、算法与 ROS 的正式成绩回读。公共配置中的 `runnerConfigured` 只表示必需变量存在。确认准备就绪后提升该 Production 部署，复查正式别名指向同一部署 ID，并在正式域名复核清单、配置、样例与获准的验收路径。[部署提升](https://vercel.com/docs/deployments/promoting-a-deployment) · [环境变量生效时机](https://vercel.com/docs/environment-variables/managing-environment-variables)

5. **回退。** 应用回归时先恢复上一步记录的可用 Production 部署，核对正式域名、SHA 和该部署所绑定快照的可用性。Instant Rollback 复用之前构建时的配置；若后续部署也需旧绑定，须核对项目的 Production 配置并重新部署。Supabase 的迁移历史与用户写入独立保留。数据库故障先评估向前修正；若必须恢复，先在隔离项目校验恢复点并核对迁移后的学习记录和成绩，再由维护者决定停写与数据补回范围。原地恢复会影响可用性并丢失恢复点以后的数据。修复后提升经验证的部署，再核对正式域名和自动发布状态。[Vercel 即时回退](https://vercel.com/docs/instant-rollback) · [Supabase 数据恢复](https://supabase.com/docs/guides/platform/backups)

## 4.2 审计复现档案

下列命令、依赖情况和部署信息保留作旧提交复现。日常开发使用上方 4.3 流程。

适用基线为 `main@eb07cc3`、Web 4.2.0。以下命令注明了执行目录。构建和访客预览可以在没有云端凭据的机器上完成。需要改动课程、身份或评测时，可先查看[模块地图](PROJECT_OVERVIEW.md)和[跨服务契约](ARCHITECTURE.md)。

## 从干净检出构建

在仓库根目录开始。Node.js 要求 22.x，包管理器为 npm。根目录服务使用 Python，前端包与锁文件在 `web/`。

```sh
cd web
node --version
npm ci
npm test
npm run build
npm audit --audit-level=high
```

四个直接依赖分别是 `@supabase/supabase-js@2.119.0`、`@vercel/sandbox@3.9.1`、`esbuild@0.28.2` 和 `katex@0.18.2`。锁文件版本为 3，包清单还为 `@vercel/cli-config` 覆写了 zod 的版本。根目录没有 `.gitignore`，在工作树运行安装或构建会出现未跟踪的依赖和产物。需要重现本次审计时，可从根目录导出临时副本。

```sh
lab_audit_dir=$(mktemp -d)
git archive HEAD | tar -x -C "$lab_audit_dir"
cd "$lab_audit_dir/web"
```

`npm test` 用 Node 内置测试运行器执行八个测试文件。`npm run build` 会再运行一次全部测试，检查 UTF-8、导航、函数文件、课程和题库的 ID/数量/先修映射、路径顺序与插图。它将五个实验包复制到 `public/experiments/`，输出 HTML、JS、两份 CSS、字体、增强后的课程目录和 `release.json`。Git SHA 优先取环境变量，其次读 Git；在无 Git 元数据的归档中可显式传入来源 SHA。**保留 `web/public/illustrations/`**，其中的五个 SVG 是受版本控制的构建输入。[构建脚本](web/build.mjs) · [包清单](web/package.json)

## 在本地看页面

项目的 npm 脚本只有 `build` 和 `test`。浏览器启动时同时请求 `/courses.json` 和 `/api/config`，任一失败都会阻止首页内容渲染。只启动静态服务器会缺少后者。以下命令从已构建的 `web/` 开始，在临时目录提供访客配置，可浏览课程、记录周计划和刷新草稿。

```sh
lab_preview_dir=$(mktemp -d)
cp -R public/. "$lab_preview_dir/"
mkdir -p "$lab_preview_dir/api"
echo '{"version":"4.2.0","supabaseUrl":null,"supabaseKey":null,"runnerConfigured":false}' > "$lab_preview_dir/api/config"
python3 -m http.server 4173 --bind 127.0.0.1 --directory "$lab_preview_dir"
```

打开 `http://127.0.0.1:4173/`。此模式会提示云端认证配置缺失，记录保存在该浏览器；题目详情的动态样例、登录、云同步与提交需要相应 API。用 Ctrl-C 停止预览。此次浏览器审计另外用临时本机 HTTP 适配器挂载了仓库原有的 `api/config.js` 与 `api/samples.js`，因此也能核对公开样例读取。[前端初始化](web/src/app.js#L211) · [公开样例](web/api/samples.js)

要联调 Functions，可用 Vercel CLI 在**仓库根目录**关联独立的开发项目，在其项目设置中将 Root Directory 设为 `web`，安装命令为 `npm ci`，再从已关联的仓库运行 `vercel dev`。构建结果与函数应在同一 origin。首次先访问 `/api/config`、`/courses.json`、`/api/samples?task_id=two_sum`，确认能收到配置、课程数组、公开样例。测试环境还需匹配 Supabase Auth 的回跳 origin 与响应头的 CSP。初审提交缺少数据库迁移与监督程序制备脚本。当前开发分支已补齐两类材料，数据库仍需独立环境。[Vercel 配置](web/vercel.json) · [复建待办](TODO.md)

### 环境变量与托管服务

| 名称 | 使用位置与配置要点 |
| --- | --- |
| `SUPABASE_URL`、`SUPABASE_ANON_KEY` | Vercel 通过 `/api/config` 将项目地址和公开 anon key 返回浏览器。服务端用同一项目验证用户 token 和调用 RPC。开发时用测试库公钥，权限由授权与 RLS 决定。 |
| `SANDBOX_SNAPSHOT_ID` | Vercel Functions 创建临时 VM 的源快照；需能运行 Python、C++17、ROS 2 及对应的 supervisor。 |
| `GRADER_SIGNING_KEY` | 仅服务端使用，按十六进制解码。签名需与测试库结算逻辑配置匹配；维护函数也使用它。 |
| Sandbox 项目身份 | SDK 需要有权限的 Vercel 项目身份，支持 OIDC。当前 handler 调用 `Sandbox.create` 时未提供显式凭据；仅有快照 ID 无法启动 VM。 |
| `RL_RELEASE_KEY`、`PORT` | Railway 分别用于受保护的源码传输和服务监听。Docker 启动默认 8080。当前 Web 源码无 `RL_RELEASE_KEY` 消费者。 |
| `VERCEL_GIT_COMMIT_SHA`、`VERCEL_GIT_COMMIT_REF` | Vercel 构建时生成线上发布标识。 |
| `BASE_URL`、`EXPECTED_SHA` | 浏览器 QA 使用的目标地址及可选版本校验；后者在 `staged-browser.mjs` 中读取。 |

2026-12-02 按名称和环境核对 Vercel 配置：两个 Supabase 变量和快照 ID 均覆盖 Production、Preview、Development；签名密钥与源码传输密钥覆盖 Production、Preview。控制台的作用域不能证明各环境的值相同。此次没有解密变量。默认 Development 缺正式结算签名配置，联调正式提交需单独配置测试密钥；`runnerConfigured` 表示配置项均存在，无法判断快照是否可用。[配置端点](web/api/config.js) · [服务端认证](web/lib/auth.js)

### Python 实验与 Railway 服务

五份实验脚本使用合成数据，可在个人电脑单独运行。在仓库根目录执行以下示例，PNG 和数值结果会输出至临时工作目录。

```sh
lab_repo_root=$(pwd)
lab_exp_dir=$(mktemp -d)
python3 -m venv "$lab_exp_dir/venv"
"$lab_exp_dir/venv/bin/python" -m pip install -r web/experiments/requirements.txt
cd "$lab_exp_dir"
MPLBACKEND=Agg ./venv/bin/python "$lab_repo_root/web/experiments/02_multiview_geometry.py"
```

实验声明 `numpy>=1.24`、`matplotlib>=3.7`。Railway 服务另外依赖 ROS 2 Jazzy 系统包、FastAPI 0.115.12、Uvicorn 0.34.0 和 Pydantic 2.11.3。在有 Docker 的环境中，从干净的仓库根目录执行以下命令，再访问 `http://127.0.0.1:8080/health` 和 `/capabilities`。健康检查会实际导入 rclpy 和 std_msgs。此镜像运行诊断与源码传输，评测所需的 Vercel 快照需单独准备。[容器定义](Dockerfile) · [Railway 配置](railway.json) · [实验说明](web/experiments/README.md)

```sh
docker build -t research-lab-diagnostics .
docker run --rm -p 127.0.0.1:8080:8080 research-lab-diagnostics
```

## 变更入口与回归范围

| 要改的功能 | 从哪里改，改后检查什么 |
| --- | --- |
| 课程内容 | 从 `web/data/courses.json` 找稳定 ID，定位讲义和 `src/guided/` 对应方向。检查五阶段、引用、公式和旧记录加载。当前 96 门的数量是显式构建断言。 |
| 新增评测题 | 同时核对客户端题面、课程准备度映射、递进顺序、服务端测试集/参考解和数据库领取白名单。检查公开样例、新旧题、正式提交与签名回读。 |
| 学习档案 | 从 `src/state.js`、`src/app.js` 和测试库工作区 RPC 着手。用两个会话检查正常保存、跨设备不同字段合并、同字段冲突、访客合并和备份恢复。 |
| 页面或样式 | 导航在 `src/index.html`，hash 分发在 `app.js`，课程视图在 `guided/learning-views.js`；桌面与窄屏都检查。浏览器 QA 需要独立安装 Playwright 和 Chromium，仓库未将它们列入依赖。 |

## 部署与本次验证记录

首轮 4.2 审计时，Vercel 生产别名指向 READY 部署 `dpl_AnzsLMd7Wpcmh1tunwkvten23jSv`。GitHub、Vercel 构建日志和线上发布清单一致，源码提交为 `eb07cc39f50b108d55758dc103fca6ee312bb344`。项目返回 Node 22.x、framework 为空，构建日志记录从 GitHub 克隆 `main`，执行 `npm ci` 及 Web 包的 `node build.mjs`。预期根目录 `web` 来自仓库布局、README 与构建记录；此次项目查询没有单独返回后台 Root Directory 字段。`web/vercel.json` 指定输出 `public`，评测函数限时 120 秒，运行器检查与快照维护函数各 90 秒。线上首页响应含 CSP、禁止内嵌、nosniff 和 noindex。GitHub Actions 在 PR 和 main push 上可重算锁文件，且在 main 上可能自动提交源码规范化；审计采用归档副本运行原始锁文件。[线上发布清单](https://research-lab-learning.vercel.app/release.json) · [同提交 CI 记录](https://github.com/xily99371-del/research-lab-runtime/actions/runs/43387237938) · [工作流](.github/workflows/ci.yml)

| 2026-12-02 执行项 | 结果与覆盖边界 |
| --- | --- |
| 安装、测试、构建 | 在临时归档使用 Node 22.23.5、npm 10.9.9。原始锁文件 `npm ci` 安装成功；独立 `npm test` 和构建内测试各通过 71/71。JS 入口/评测函数语法检查及 Python 3.12 的 `compileall` 均通过。 |
| 产物 | 主 JS 为 1,330,982 字节，本地 gzip 约 376 KB；课程 JSON 为 105,210 字节。JS/CSS、字体、插图、实验与发布标识齐全。gzip 是本地压缩结果。 |
| 访客浏览器冒烟 | Chrome 在本机 HTTP 上访问八个页面，读到 96 门课程与 100 道题，例题页渲染 KaTeX，读取 two_sum 两组样例。编辑草稿、新增周计划后刷新可回读；任务页在 390 px 视口文档宽度为 390 px。所测路径无未捕获页面异常。 |
| 登录提交入口 | 用本地模拟的身份与数据库响应走真实登录 UI；在已解锁的 two_sum 点击正式提交，提示 `locked is not defined`，观察到 0 个评测请求。 |
| 仓库浏览器回归 | 使用独立 Playwright 和本机 Chrome 执行原版 `assessment-bank-100.mjs`，第 16 行期望 6 个列表项、实际 0。当前 UI 改为下拉选择；另外两份历史脚本按 26/60 题设计。浏览器测试未被构建调用。 |
| 依赖审计 | `npm audit` 返回 1，唯一条目为 Critical 的 `cross-spawn@7.0.6`，由 Sandbox SDK 经 OIDC/CLI、execa 引入。公告针对 Windows 批处理；现有锁文件会使 high 级审计门禁失败。未执行自动修复。[安全公告](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) |
| 五个教学实验 | Python 3.11.7、NumPy 2.4.3、Matplotlib 3.10.8、Agg 后端。五个脚本分别正常退出，生成五张 PNG。 |
| 已部署服务 | Vercel 首页和发布清单 HTTP 200，公开配置返回 4.2.0 且 runnerConfigured 为 true；two_sum 样例接口返回两组。Railway 诊断服务同提交，健康和能力端点 HTTP 200；另有一个运行通用 HTTP 文件服务的 `ros2-evaluation-runtime`，本仓库未见调用。[Railway 健康检查](https://ros2-evaluator-production.up.railway.app/health) |
| 验证范围 | 本机无 Docker 引擎命令与 ROS 2 环境，未本地构建 Railway 镜像。Vercel CLI 全栈开发模式未实跑。生产 Supabase 仅核对目录元数据、权限和函数定义。真实邮箱送达、跨设备保存和生产沙箱执行/签名落库未经本轮端到端验证。 |

首轮审计发现的问题与后续处理见[待办记录](TODO.md)。
