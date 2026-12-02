# Research Lab 评测环境交接 · 2026-12-02

## 源码与依赖

从项目绑定快照的独立副本取回了三个文件。在沙箱和本地分别计算 SHA-256，全部一致。项目现存材料未提供最初的制备脚本。本次依据恢复出的程序、包清单和实际评测协议重建制备流程。[监督程序](../runner/rl-supervisor.py) · [ROS 探针](../runner/trusted/ros_probe.py) · [DDS 配置](../runner/trusted/dds.xml)

| 生产旧镜像中的路径 | SHA-256 |
| --- | --- |
| `/opt/rl-supervisor.py` | `1d9be8c51feb3dd3f00d0b31c7277092e8d9133cbcf0daa28747990a78079e34` |
| `/opt/ros-root/trusted/ros_probe.py` | `7077f1f2b09a20902cc0180b9b9f957d091b0d7d60912e7824ccd25c46bba9b0` |
| `/opt/ros-root/trusted/dds.xml` | `b8f1293897b52e550c83eb0bb5740edf629b77df52f1df0e5b4c82d47366e64e` |

外层为 Vercel 的 amd64 Ubuntu 26.04.1，运行 Python 3.14.4 和 `chroot`。学生进程位于 Ubuntu Noble 的 `/opt/ros-root`，通过 Python、G++ 13 和 ROS 2 Jazzy 运行。监督程序对学生进程设置 UID/GID 65534、资源限额和禁止提权。独立 microVM 承担外层隔离，正式执行时禁用外连。[应用调用](../web/api/evaluate.js) · [依赖来源与哈希](../runner/runtime-lock.json)

旧环境内层有 576 个 Debian 包，独立制备候选有 601 个。336 项名称和版本相同，239 项名称相同、版本有变化，旧环境独有的包名为 `locales`，候选独有 26 个包名。新环境的包清单 SHA-256 为 `c1aef3281979f2a749ff11a542cf385a8d804a3c1fe72559438d2b19c67ff404`。[旧环境清单](../runner/legacy-packages.lock) · [重建清单](../runner/candidate-packages.lock)

## 快照与数据边界

| 用途 | Vercel Sandbox 快照 | 管理面回读 |
| --- | --- | --- |
| 原生产环境 | `snap_loj53Hw2YPGwP3kVFvEPMRAiPtli` | 将随最近使用续期。12 月 2 日 22:01 北京时间查询时显示的到期时刻为 2027-01-01 21:55:19 北京时间。 |
| 原环境灾备 | `snap_McgjW8XKAQLZQjnU8AP0ezm0J3uw` | 上一行的直接子快照。创建时未在源副本中执行任何提交。状态为 `created`，无到期时间。 |
| 独立重建 | `snap_Bi7YFRW4o3KfC2xIJGXDuNQFAuSy` | 从官方外层镜像启动，安装固定 ROS 文件系统和经验证的依赖。状态为 `created`，无到期时间，无旧快照父节点。 |

捕获首次重建快照前，另用只读命令逐项核对 supervisor 和两份 ROS 文件的哈希，以及 `root:root` 所有权。内层 `/work`、`/tmp/learner` 及外层请求目录均为空，未留存学员代码、评测结果或制备下载物。平台回读该会话为 `stopped`，停止原因为 `snapshot`。Vercel 的永久保留快照仍会计入存储用量。[Vercel 快照保留说明](https://vercel.com/docs/sandbox/concepts/snapshots)

## 验收范围

每次在指定快照的独立副本上运行相同的十个固定用例。各副本均为单 vCPU、无公开端口、禁止外连且关闭持久化。两种算法参考各验证三个输入。ROS 2 检查 Topic 发现与消息、Service 请求响应、TF 变换与四元数、Action 目标与结果。四个反向用例分别检查 Python 错答、Python 报错、C++ 编译错误和错误的 Service 运算。比较固定输入的行为、阶段、退出码与各子项结论，保留耗时作为观测值。[回归套件](../scripts/runner-regression.mjs)

| 固定用例 | 旧环境、灾备、独立重建的实测结果 |
| --- | --- |
| Python、C++17 | 各 3/3 |
| ROS Topic、Service、TF、Action | 依次为 5/5、5/5、4/4、4/4 |
| Python 错答与运行错误、C++ 编译错误 | 错答被判错，两种报错的学生进程退出码均为 1 |
| 错误 ROS Service | 2/5，总判定失败 |

三个环境均为 10/10。旧环境与重建、灾备与重建分别运行比较命令，均为零项差异。[旧环境报告](../runner/evidence/old.json) · [灾备报告](../runner/evidence/retained.json) · [重建报告](../runner/evidence/rebuilt.json)

将 GitHub 提交 `ac36a46` 检出到独立构建环境后执行 `node runner/rebuild.mjs --verify-only`。第二台干净 VM 完全依靠仓库和公开依赖完成制备，断网后重读的 601 项包清单和三个受信文件摘要均与首次候选相同；工作目录为空。平台确认该核验实例已停止。[干净重建的机器记录](../runner/evidence/clean-rebuild.json) · [制备命令](../runner/README.md)

## 生产切换与回退

2026-12-02 22:15 北京时间，生产域名已指向 READY 部署 `dpl_4vQhUPd1dU3hTSb9HcooPqARwvtN`。应用仍是 4.2.0、`eb07cc3`、100 个题目。Production 使用新的独立重建快照。Preview 与 Development 仍使用原绑定。线上固定维护检查从正式域名发起后返回 HTTP 200 和两次 5；平台会话记录同时确认它使用新的快照、拒绝外连、无公开路由，随后已停止。部署后的 `/api/config`、`/release.json` 与两数之和公开样例也已复核。[生产证据](../runner/evidence/production-cutover.json)

如果需要立即回退，Vercel 的上一可用生产部署为 `dpl_AnzsLMd7Wpcmh1tunwkvten23jSv`，该部署固定指向原快照。先确认原快照仍可启动，再恢复该部署，并同步恢复 **Production** 的 `SANDBOX_SNAPSHOT_ID` 供后续构建使用。原快照若已过期，将 Production 绑定至已验证的永久灾备 `snap_McgjW8XKAQLZQjnU8AP0ezm0J3uw`，从相同的应用提交创建新部署。切换后复核正式域名、固定运行时检查和实际会话的源快照。[Vercel 即时回退](https://vercel.com/docs/instant-rollback) · [环境变量生效时机](https://vercel.com/docs/environment-variables/managing-environment-variables)

本次运行器验收没有使用真实账户、生产成绩或数据库迁移。4.2 生产提交 `eb07cc3` 中，`evaluate.js` 对 ROS 的空算法用例列表提前返回 HTTP 400。隔离实例中的 ROS 通信验收与网站登录后的完整交卷验收应分别记录。[4.2 提交入口](https://github.com/xily99371-del/research-lab-runtime/blob/eb07cc39f50b108d55758dc103fca6ee312bb344/web/api/evaluate.js)
