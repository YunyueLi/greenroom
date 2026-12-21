# 助手任务生命周期（Issues #375、#376、#377）

本设计把一次用户提问、助手回答、模型轮次、工具执行、可见步骤、服务端操作和 Credits 结算收进同一条可恢复事实链。它不靠提示词承诺“诚实”，也不靠按钮禁用来保证一次性。

## 事实链

| 事实 | 权威所有者 | 稳定标识 | 写入者 | 读取者 | 派生视图 | 终态 |
|---|---|---|---|---|---|---|
| 用户提问与助手回答的归属 | `ChatMsg` 持久状态 | `turnId` | `beginTurn` | Agent、历史、Conversation | 一组用户轮＋助手轮 | 助手轮 `completed/canceled/failed/interrupted` |
| 一次工具执行收据 | D1 `assistant_tool_receipt` | `(user_id, turn_id, call_id)`＋`attempt` | 唯一工具执行器 | Agent 重连、多标签接管 | 助手轮 `steps[]` | `completed/failed/canceled`；读操作 `running` 有租约；写操作在副作用前进入不可接管的 `prepared` |
| 工具的用户可见投影 | 助手轮的 `steps[]` | `step.id`＋协议 `callId`＋`attempt` | 唯一工具执行器 | Conversation、撤销 | Trace/Plan/链接 | `done/failed/missed/canceled` |
| 当前执行控制器 | Agent 内存运行时 | `turnId` | `activateTurn` | 停止与清理 | 输入框停止态 | 比较身份后删除；不按 `threadId` 盲删 |
| 用户取消或系统超时意图 | 账号绑定的 `ChatMsg.cancelIntent` | `threadId + turnId` | `stopTurn` / 统一超时器 | 所有标签页、刷新恢复器 | 用户取消或超时失败 | Worker 父操作终态且账务不再 pending 后才由 `pending → confirmed`；同身份重试以更高 `lifecycleRevision` 写入 `cleared` 墓碑 |
| 一次模型业务操作 | D1 `ai_operation` | `(user_id, operation_id)` | 统一收费模型入口 | HTTP 重连、结果重试、停止、刷新、账务恢复 | 内容哈希、固定统计、Credits 状态 | `completed/failed/canceled`；`running/settling` 仅为可恢复中间态；没有结果正文列 |
| 一次计费工作流父操作 | D1 `ai_user_operation` | `(user_id, user_operation_id)` | `/api/operations/begin` 与服务端终态器 | 所有收费子步骤、取消、恢复 | 一轮 Agent、正文丢失后的恢复计算、JD、简历视觉、岗位动作或实时回答 | `completed/failed/canceled`；只有注册的端点、顺序与数量可加入；可见 `turnId` 不必与正文恢复计算的隐藏父身份相同 |
| 一次模型尝试 | `ai_operation.attempt` | `(user_id, operation_id, attempt)` | 操作抢占器 | 计费与诊断 | 尝试次数 | 由所属操作收口 |
| Credits 预留 | D1 `credit_reservation` | `request_id`，并唯一关联操作尝试 | `gateUser` | 结算、释放、定时恢复 | `/api/credits.reservations` | `settled/released/declined` |
| 父操作计费分量 | D1 `credit_reservation_component` | `(request_id, operation_id)` | `gateUser` | 父预留、批次恢复、审计 | 父预留累计金额 | 每个逻辑子操作按服务端注册价最多追加一次；同一操作的重试复用原分量 |
| Credits 消耗 | D1 `credit_ledger` | `reservation_id`＋`operation_id`＋`attempt` | `reserved → settled` 触发器 | 余额页、审计 | 已结算流水 | 仅有效结果产生负流水 |

## 单一路径

1. `beginTurn` 一次提交用户消息、助手消息、共同 `turnId` 与 `running` 状态。
2. Agent 以 `turnId` 注册唯一活动控制器；新轮接管同线程时先取消旧轮，再用比较删除清理自己的控制器。
3. 每次模型轮从 `turnId` 派生稳定 `operation_id`，HTTP 自动重试继续使用同一个值。
4. Worker 先抢占 `ai_operation`，再预留 Credits，再外呼模型。同一次在线请求直接交付正文；重复连接只返回终态、不可逆哈希与固定结构统计，不再次外呼或预留，也不会从 D1 回放正文。
5. 工具调用先向服务端收据表 claim。读操作拥有者每 5 秒续租一次 15 秒租约；浏览器退出后另一实例只能在租约过期后以新 `attempt` 接管，旧 owner 的迟到终态会被 CAS 拒绝。写操作在副作用前把同一 receipt CAS 为 `prepared`：此后不再接管，崩溃恢复只提示结果待确认，绝不自动重做。逻辑重试按“工具名＋规范参数”复用步骤；同名但参数不同的调用不会合并。
6. 工具注册表的 `effect` 与 `conflictKey` 是调度事实：相邻且资源键不同的读取最多三路并行，写入与交互边界顺序执行，结果始终按模型原调用顺序投影。工作区修改、外部表单和文件下载都属于副作用；其中 `apply_to_job` 不得与其他写入并行。
7. 正文只能追加。已经发布的正文不因重连、承诺核对或晚到回调被截断；工具事实和更正继续原位追加。不存在不带工具收据的 `plainRun` 第二生命周期。
8. Worker 在当前请求内验证完整结果，只把不可逆哈希、固定结构统计和子操作终态写入 D1。Agent 的有效模型轮一律 hold；无工具回答仍可能需要执行事实核对，`ask_user` 则可直接结束应用轮次，两条出口统一调用 `/api/operations/complete`。Worker 核验有效无工具终轮，或与本次模型选择参数指纹一致的已完成收据；同一选择可跨 delivery 复用，旧选择不能结束新的读取或不同选择。无活动子操作/工具收据、最新模型 attempt 和无取消意图等条件在结算事务中再次核验，再统一结算父预留并发布父终态。无效主 Agent 协议结果立即释放父预留并进入 `failed`。
9. 页面刷新把失去执行环境的 `running` 轮收成 `interrupted`，按持久父身份和子操作身份退避查询服务端；只持久化父身份的崩溃窗口也能核对。服务端计费终态不证明本地成品已交付，Agent、JD、写作和视觉任务都不得仅凭父 `completed` 显示成功。用户重试保留原用户消息、助手消息、`turnId`、文本附件与工具 receipt。有精确内存 checkpoint 时复用原失败父操作及模型操作；刷新丢失精确请求，或已结算正文丢失时，先核实旧父操作与账务已终结，再建立单调递增的 `${turnId}:delivery:N` 隐藏恢复计算。不得以不同请求复用旧模型操作，也不得放宽服务端 request hash 校验。恢复计算失败且精确 checkpoint 仍在时继续复用该失败身份。已完成、prepared 或 uncertain 工具收据跨恢复计算只回放；已确认在副作用前失败的工具，只有旧父操作与账务已收口才能通过同一 attempt CAS 交给新父操作。生命周期版本与 cleared 墓碑继续阻止旧标签页覆盖新恢复。
10. 停止先在账号绑定的聊天事实中一次写入 `cancelIntent=pending` 和本地 `canceling`，所有标签页订阅同一事实；真正持有请求的生产页收到后立即中断。远端取消是应用拥有的可恢复工作流：同一父身份单飞，网络未送达、`202/billing_pending` 和短暂失败只触发退避重放，直到 Worker 父操作与账务都到终态才确认并显示 `canceled`。新问题的可见轮次立即建立；在创建新收费子操作前先用同一取消工作流释放旧预留，因此最后一次 Credits 不会等陈旧任务清理器。15 分钟系统时限复用同一工作流，但父操作和界面都落 `failed/timeout`，不冒充用户取消。Worker 的模型终态、Credits 转移和工具 receipt 只在父操作仍为 running 且无取消意图时提交；即使首次释放失败，晚到模型结果也不能抢先结算。任何晚到正文、步骤、receipt claim/prepare/complete 或工具回调都受本地与 Worker 双重 CAS 拦截。

界面的 Conversation、历史上下文和 Credits 页面只读取上述权威事实；不存在第二个全局任务卡、第二条助手消息、前端余额或提示词推断状态。

## 取消所有者与发布顺序

- `agentRound` 只有 Agent turn 两个调用点；其类型与运行时都要求 `signal + userOperationId`，远端父操作由该持久 turn 的取消工作流收口。
- `genStream` 只有 `draftSpec`、`scriptSpec`、`storySpec` 三个调用点；三者都从统一 `startRun → JobCtl` 取得必填父操作，再派生收费子操作。`JobCtl.operation` 是必填类型，运行时也拒绝“有 signal、无父身份”的旧 bundle 或 JavaScript 调用。因此响应 reader 只负责停止本地传输，不重复发送第二次语义取消。
- 取消控制面直接使用当前会话 JWT，不在清理 critical path 触发令牌刷新；每次 Worker 取消请求有 8 秒硬时限，超时进入同一持久取消工作流的退避重试。

本协议必须按 **D1 `0013` 迁移 → Worker → Pages** 的顺序发布。0011 增加生命周期表与兼容旧账务的触发器；0012 清除新生命周期表中的临时正文列并去重收据；0013 补齐父身份。Worker 先兼容并开始返回严格的 `billing_pending`、父操作和状态结构，Pages 最后启用强校验。Pages 的 `bad-reply` 只保留 pending、不会伪造终态；预发布必须实际走通取消、`202/billing_pending` 与刷新恢复后才能放量。回滚时先回滚 Pages，再回滚 Worker；加法迁移保留，不能在仍有新 Worker/Pages 流量时删列。当前提交没有执行任何部署或生产验证。

## 写入点与失败语义

- `beginTurn`：唯一的新轮次创建点。失败或补额后的重试不调用它，而由 `retryFailedTurn` 把原用户消息、助手消息和 `turnId` 原位重开；正文、步骤、操作号和收据均保留。
- `appendTurnText`、`patchTurnStep`、`patchRunningTurn`：只有 `threadId + turnId + running` 同时匹配才写；终态后晚到事件是无操作。
- `addTurnStep`：也是执行权的本地 CAS；返回失败必须立即退出，禁止继续 claim receipt 或调用工具。
- `finishTurn`：只允许第一次 `running → terminal`。终态竞争、重复停止和重复清理不能覆盖先到事实。
- `claimOperation`：同操作同请求返回已有终态元数据；同操作不同请求哈希返回冲突；仍在运行则等待，不并起第二次上游调用。
- `claimToolReceipt`：只有对应父操作确实存在且仍为 `running`、且不存在取消意图时才可建立或重领执行权；同 `callId + args hash` 复用终态元数据；同 owner 续租；不同 owner 在读租约有效时只能等待，过期后 CAS 接管并递增 attempt。`prepareToolReceipt` 在写副作用前建立不可接管栅栏；`completeToolReceipt` 只接受当前 owner 与 attempt，并再次核对父操作与取消事实。
- `finalizeOperation`：在请求内计算结果哈希与固定统计，先写 `settling/failed` 元数据，再执行不可吞错的结算/释放，最后写 `completed`；三个写入阶段都以“无持久取消意图”为同一 SQL 前置条件，表结构没有模型或工具结果正文列。
- `credit_settle_after_update`：负流水只在 `reserved → settled` 发生。预留只是冻结可用余额；释放只解除冻结，不生成“先扣后补”流水。

## 必须覆盖的竞争与恢复

- 正常完成：一个轮次、一个结果、一个 settled 预留、一个负流水。
- 开始前取消：轮次进入 `canceled`，未抢占服务端操作，不外呼、不预留。
- 执行中取消：控制器按 `turnId` 中断；部分正文和步骤原位保留，操作没有有效终态结果则释放。
- 跨标签取消：取消页先持久化意图；原生产页从共享聊天订阅取得同一意图并中断。`run:<turnId>`、普通 Agent turn 与 `delivery:N` 都按同一可见 turn 校验工具收据。
- 取消释放暂时失败：取消意图仍先落库；晚到模型完成因 SQL 取消栅栏不能结算，重试取消后原操作与预留收成 canceled/released。
- 跨标签重试：较高 `lifecycleRevision` 的 running/cleared 状态双向合并均胜过旧 failed/confirmed 快照，不另建可见轮次或模型操作。
- 两个终态竞争：第一个终态胜出；后续完成、失败或取消回调不能改写。
- 部分发布失败：流式正文不回滚；客户端收到失败，服务端操作为 failed，Credits 释放。
- 重复清理：清理器比较控制器身份和 `turnId`，旧轮 finally 不能删掉新轮控制器。
- 刷新或进程退出：客户端收成 `interrupted`；服务端 `settling` 从持久结果补结算，陈旧无结果 `running` 释放。
- 重复请求与响应丢失：同 `operation_id` 等待同一终态，模型调用和扣费都保持一次；终态重放只返回元数据，绝不返回先前正文。
- JSON 结果无效：第一次尝试只保存无效元数据并释放；客户端以同操作号和明确原因发起下一 attempt，只有最终有效结果结算。
- 补额后重试：同页保有精确 checkpoint 时复用失败父/子身份；刷新丢失 checkpoint 时先核对旧父账务终结，再用新隐藏恢复计算身份。两种情形都保留可见消息、turn 和已有工具 receipt，不重复已完成或不确定的副作用。新恢复计算按实际模型调用计费，不能承诺正文不可恢复时免费重新计算。
- 正文交付丢失：已完成父操作不可重开，也没有正文可回放；计费完成和本地业务结果保存分别核验。缺少本地成品证据时明确显示恢复失败。原可见 turn 下的 delivery 恢复计算只在旧父与账务结束后创建；精确请求仍在时可以复用失败 delivery，刷新后重新构造的请求必须使用新的计算身份。
- 工具执行进程退出：读操作收据停在带租约的 `running`，过期后新 owner 接管；写操作若已到 `prepared` 则绝不接管，页面显示“结果待确认”，以 at-most-once 优先于自动补做。能安全幂等的业务写仍使用稳定实体身份原地更新。
- 父工作流累计计费：Agent 每轮、读图、付费工具模型及 JD/视觉批次按服务端价目追加唯一 component；Agent、JD、job、resume_vision 共用显式 complete 事务。Agent 核对轮结束和 ask_user 交互边界都必须收口，不以模型 finish_reason 猜整个工作流完成。实时回答仍由独立 live 父操作的有效回答终态结算。

## 收费入口与非收费控制面

以下 HTTP 路由会真实调用收费模型，全部必须经过 `startPaidOperation → claimOperation → gateUser → finalizeOperation`，客户端重试必须复用同一个稳定操作号：

- `/api/gen`、`/api/agent`、`/api/model`
- `/api/answer`、`/api/mock`、`/api/setup`
- `/api/vision`、`/api/resume-vision`
- `/api/ping`（它会真实调用模型，不是健康检查）

`/api/transcribe` 是按分钟收费的长连接 ASR 会话，使用自己的会话级分钟预留与断线续接，不冒充一次 HTTP 模型完成；它仍受登录、额度、空闲超时和场次上限约束。

以下是非收费读取或控制面，不调用模型、不产生新的 Credits 结算：`/health/live`、`/health/ready`、`/`、`/config`、`/api/credits`、`/api/operations/begin`、`/api/operations/complete`、`/api/operations/status`、`/api/operations/cancel`、`/api/operations/clear-content`、`/api/tool-receipts/claim`、`/api/tool-receipts/prepare`、`/api/tool-receipts/status`、`/api/tool-receipts/complete`。父操作、取消和收据接口会改变既有生命周期状态，但不会自己建立收费模型调用。

## 保留与删除

- `ai_operation` 与 `assistant_tool_receipt` 在迁移 `0012` 后没有结果正文列。不可逆结果哈希最多保留 24 小时；为拒绝同身份换请求或同轮重复副作用而必需的请求/参数指纹不含原文，与固定结构的状态、字节数、布尔能力标记、尝试及账务元数据按 90 天审计周期保留。
- 用户执行“删除云端数据”时，客户端先删除账号绑定的工作区行，再调用 `/api/operations/clear-content` 立即清空该账号的短期结果哈希。账务与生命周期元数据继续保留，不能因删除内容派生值而制造可重复扣费或失去退款审计。
- 日志默认只记录 endpoint、operation、attempt、耗时、状态和诊断码，不记录简历、招聘信息、对话、图片或工具结果正文。

## 一手研究与取舍

原研究固定到 2026-09-04；本次 2026-09-06 重新读取 Codex 当前官方 main 与 Cloudflare D1 官方文档，具体取舍如下：

- tt-a1i/simplify-codebase `add872f3db2a96f90081bedc070dde5d723afa95`：采用“先追踪消费者、持久化与真实运行路径，再画事实所有者、失败窗口、终态保证和恢复验证”的调查顺序；取消前、取消中、竞争终态、部分发布和重复清理都作为独立边界验证。参考 [SKILL.md](https://github.com/tt-a1i/simplify-codebase/blob/add872f3db2a96f90081bedc070dde5d723afa95/SKILL.md)、[boundaries-and-lifecycle.md](https://github.com/tt-a1i/simplify-codebase/blob/add872f3db2a96f90081bedc070dde5d723afa95/references/boundaries-and-lifecycle.md) 与 [execution-and-recovery.md](https://github.com/tt-a1i/simplify-codebase/blob/add872f3db2a96f90081bedc070dde5d723afa95/references/execution-and-recovery.md)。
- OpenAI Codex `ac192cd7937b0d73edc6dffe009940ae53782dd4`（2026-09-06 本轮实时核验）：[router.rs:347](https://github.com/openai/codex/blob/ac192cd7937b0d73edc6dffe009940ae53782dd4/codex-rs/core/src/tools/router.rs#L347) 将 turn、step、call 和 cancellation token 汇入统一调用；[registry.rs:759](https://github.com/openai/codex/blob/ac192cd7937b0d73edc6dffe009940ae53782dd4/codex-rs/core/src/tools/registry.rs#L759) 以唯一运行时发布终态；[command_lifecycle.rs:314](https://github.com/openai/codex/blob/ac192cd7937b0d73edc6dffe009940ae53782dd4/codex-rs/tui/src/chatwidget/command_lifecycle.rs#L314) 只结束匹配 call id 的活动，孤立完成事件单独归档。采用明确归属与单一终态所有者；Greenroom 由应用决定终轮、D1 原子核验和结算，不复制 Rust 原子量、本地会话和 SQLite 存储结构，也不把模型完成等同于工作区成品落盘。
- PURISTA Harness `75a715f4e3f4921fa6227a35831057bed85929ef`：采用“模型 Agent 负责开放判断，应用 Workflow 负责确定性编排、持久化、恢复和副作用”的边界。参考 [Architecture](https://github.com/puristajs/harness/blob/75a715f4e3f4921fa6227a35831057bed85929ef/docs/concepts/architecture.md) 与 [Workflow Guide](https://github.com/puristajs/harness/blob/75a715f4e3f4921fa6227a35831057bed85929ef/docs/guides/workflows.md)。
- Cloudflare D1 文档（2026-09-06 核验）：采用 `batch()` 内语句顺序执行、任一失败整体回滚的事务边界，把系统超时清除取消意图与父操作原位重开、以及账务状态转移放在同一批次；等待与重试 Promise 均由调用方 `await`，不把未观察的异步工作遗留给请求结束后。参考 [D1 batch statements](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch) 与 [Workers Best Practices](https://developers.cloudflare.com/workers/best-practices/workers-best-practices/)。

2026-09-06 定向本地验证：`check-agent-recovery-boundaries.mjs` 通过 15 条生产模块断言，覆盖真实页面重载、精确请求 hash、旧操作/账务未收口、成品交付缺失、核对模型轮与用户选择结算；`check-agent-stop.mjs`、`check-agent-timeouts.mjs` 和 `check-agent-cross-tab.mjs` 均通过。Worker 的 `agent-terminal-boundaries.test.js` 与 `ai-operation-lifecycle.test.js` 合计 50/50 通过，包含新边界先失败后修复的证据。上述只证明本地生产模块、浏览器边界与 Worker/D1 集成；CI、K3 和生产验收必须另行记录，尚未上线。

没有采用 simplify-codebase 的特定日志/存储实现，也没有复制 Codex 的 JSONL、SQLite、进程内任务结构或 UI 数据结构；没有引入 PURISTA 运行时，也没有把 D1 事务扩大为跨模型请求的长事务。Greenroom 保留账号绑定的 Supabase 对话/工作区事实、Cloudflare D1 生命周期事实、现有 Conversation 投影和浏览器缓存恢复边界。工具调用仍使用模型标准 `auto`，确定性写入、取消、重试、结算与恢复由应用工作流拥有；退避等待只控制下一次核对时间，不决定业务成功或失败。

## 2026-09-07 第一批合入复核

- 从主分支 `73c75075` 单独集成助手修复；保留最新简历翻译严格结构与英文页眉修复，岗位批量发现和浏览器归属修复留在各自批次。
- 再次核验 Codex 最新主分支 `694b6319d3ad2399f6e435760a22d9b9357f0697` 的 [ToolRouter](https://github.com/openai/codex/blob/694b6319d3ad2399f6e435760a22d9b9357f0697/codex-rs/core/src/tools/router.rs) 与 [ToolRegistry](https://github.com/openai/codex/blob/694b6319d3ad2399f6e435760a22d9b9357f0697/codex-rs/core/src/tools/registry.rs)，集中分发、显式取消与终态归属仍适用。PURISTA Harness 最新提交仍为 `75a715f4e3f4921fa6227a35831057bed85929ef`，应用拥有确定性编排的取舍不变。不引入外部运行时或本地持久工作区。
- 只读核查生产 D1：已登记 0001–0010，尚无 AI 生命周期表。自动发布新增 `d1 migrations apply DB --remote --env=""`，按迁移、Worker、Pages 顺序执行。单项迁移失败时 Wrangler 回滚该项并中止后续部署；已完成的兼容迁移保留。
- 兼容性注意：旧账务预留默认 `billing_version=1`，新 Worker 显式写版本 2，结算与释放触发器区分版本；0012 删除的仅是新增生命周期表的临时结果正文，工作区和账务流水不在删除范围。

- 长时间保持打开的旧页面不具备稳定操作标识。新 Worker 在任何模型调用和预留之前返回明确的刷新提示，不走无身份收费兼容分支。因此前后端切换期间与回滚 Pages 后，旧页面模型操作会要求刷新；不能声称无缝向后兼容。工作区数据保留。

- 当前评审政策见 AGENTS.md：由当前 Agent 承担审查与验证，外部模型评审不再是合入或发布门槛。首轮 K3 因输出长度上限没有产出可用结论，不计为评审通过；本批依据本地回归、CI 和生产验收分别记录交付状态。

- 首轮 Linux CI 暴露跨标签检查写死 macOS Chrome 路径，以及 100 请求压力测试的部分认证失败。本批将浏览器定位提为共享的跨平台辅助函数，并使并发测试复用同一已签发会话、沿用池子的统一 hosted 配置；每个请求仍真实验签、读取权威 Auth、执行 D1 预留和结算，未放宽任何状态或扣费断言。必须以修正后的 CI 结果为准。
- 补充验收：连续 100 轮真实生产 Agent 模块（合成网络）完成 200 次模型轮、100 份工具收据和 100 次父操作收口；逐次订阅正文变更并核对持久状态，没有发现处理中缩短或跨轮污染。这属于本地确定性压力验证，不能代替真实账号验收。

- 第二轮 CI 的跨刷新取消检查暴露测试时序假设：要求恰好两次控制请求，未区分可重复的幂等核对与业务执行。现在用独立浏览器存储，强制刷新前至少两次 pending 响应、刷新后确认终态，并逐条验证相同 turn/父操作/子操作身份。并发扣费测试先通过真实 `/api/credits` 确认登录前置条件并加载验签公钥，再以同会话发送100个模型请求，仍不接受401或放宽账务断言。
