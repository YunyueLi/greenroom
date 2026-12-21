# Agent 与后端工程边界

修改 Agent、工作流、招聘导入、后端接口或浏览器执行链路时，读取与本次改动相关的小节。本文保存领域约束和参考资料；执行权限、评审与交付规则以根目录 [AGENTS.md](../AGENTS.md) 为准。

## 何时研究外部架构

新增架构边界、改变持久化或并发模型、引入重大依赖时，先定位现有注册表、路由器、执行器和实际消费者，再查阅与问题直接相关的一手源码或官方文档。记录采用的设计、适用原因、失败与恢复语义，并固定引用版本；只有影响最终取舍的未采用方案才需说明。

现有契约内的修复依据当前实现、测试和失败证据推进。普通接口修正、文案或样式调整不触发外部架构研究。所有设计仍须符合账户绑定、隐私、数据一致性和既有用户体验。

## Agent/Workflow 边界

- `Agent` 循环只处理需要模型判断的开放任务；工具是否调用可以使用模型的标准 `auto` 选择，但不能依赖模型“也许会调用”来保证确定性业务副作用。
- 明确的产品命令、持久化写入、多步骤编排、幂等更新和可恢复任务必须进入应用工作流。新工作流注册到 `app-v2/src/lib/agent-workflows.ts`，不得在 `app-v2/src/lib/agent.ts` 内追加业务专用的临时路由分支。
- 工作流只产生类型化的已注册工具调用，不直接修改工作区状态。工具能力统一注册在 `app-v2/src/lib/agent-tools.ts`，并通过同一执行器获得步骤记录、取消、撤销、错误处理、结果链接和可观测生命周期。
- 写操作必须定义稳定身份与幂等策略：优先按规范化来源 ID/URL 命中，其次使用无歧义的业务身份；已有记录原地更新，失败时保留原数据，禁止静默复制或部分覆盖。
- 顺序、并行与重试必须由数据一致性决定。会竞争同一持久化边界的写入默认顺序执行；允许并行时需有明确并发上限、逐项结果和部分失败语义。
- 所有长任务都必须支持取消；重试不得制造重复副作用；错误应保留可诊断原因，但面向用户只展示产品语言。
- 同一任务只能有一个用户可见投影：对话工具触发的长任务必须挂在触发它的助手回复内原位更新，完成后折叠；没有对话上下文的界面任务才创建独立、按时间排序的活动消息。禁止同时渲染全局任务卡、第二条助手消息和原回复步骤。

## 招聘信息导入的单一路径

- 助手、管线“添加岗位”、浏览器扩展和其他入口必须复用同一招聘信息导入管线：来源读取归一到 `app-v2/src/lib/job-sources.ts`，机会创建/更新归一到 `app-v2/src/lib/agent-tools.ts`，解析与后台分析归一到 `jdSpec -> startJob`。
- 岗位链接读取统一经 `job-import.ts`：优先使用 `job-sources.ts` 的公开接口；没有完整正文时由已授权的本机扩展读取动态页面，复用完整 URL 相同的标签页，否则后台打开并读后关闭。导入不得依赖云端浏览器配额；query/hash 均属于岗位身份。读取成功前不得准备或提交机会写入。
- 完整链接（包括 hash、查询参数和无协议粘贴形式）在展示、匹配、抓取和持久化各层都必须保持同一身份；不得只保留可见的主路径而丢失 `#/job/...`。
- 已有机会刷新时必须原地补全 JD 和结构化字段；读取失败不能清空已有 JD，也不能降级为要求用户复制原文或截图，除非所有产品内读取路径都已给出可验证失败结果。

## 工具、隐私与用户界面

- 内部工具名、函数名、原始参数、provider 载荷、堆栈和协议细节不得进入用户消息。诸如 `create_opportunity`、`update_opportunity` 只存在于内部注册与日志；UI 使用稳定的自然语言动作名。
- 工具输入输出必须有显式类型/结构校验；外部 URL 读取必须执行协议、域名、路径、大小、超时和重定向约束，避免 SSRF、无界抓取和失败污染。
- 日志与事件默认只记录运行元数据，不记录不必要的简历、JD、对话、附件正文或身份信息。需要内容诊断时采用最小范围、可撤销且不进入持久遥测的方式。
- 传给 `chrome.scripting.executeScript({ func })` 的函数必须是自足执行单元，不能引用模块作用域或闭包变量；动态数据只通过 JSON 可序列化的 `args` 显式传入。测试必须模拟 Chrome 的函数序列化边界，禁止只把模块 bundle 到同一作用域后直接调用，因为那会掩盖线上 `ReferenceError`。

## 按影响选择验证

- 路由或注册表：命中与不命中、结构校验、既有产品入口复用。
- 持久化与写操作：稳定身份、取消、幂等、原地更新、并发冲突、部分失败与恢复。
- 展示或日志：用户可见状态、内部名称脱敏、最小必要数据。
- 浏览器扩展：service worker 到目标页的真实注入与序列化边界；注入异常不能表示为“没有表单”。

测试使用生产同一模块，保留关键线上事故的真实失败形态；不得在测试内复制判定逻辑。完整测试索引见 [scripts/README.md](../scripts/README.md)。

## 按需参考：2026-08-25 研究记录

- OpenAI Codex 的 [`ToolRegistry`](https://github.com/openai/codex/blob/d52478c52ef09f001142a4b82339467c3880877f/codex-rs/core/src/tools/registry.rs)、[`ToolRouter`](https://github.com/openai/codex/blob/d52478c52ef09f001142a4b82339467c3880877f/codex-rs/core/src/tools/router.rs) 和模型请求构造（[`tool_choice: "auto"`](https://github.com/openai/codex/blob/d52478c52ef09f001142a4b82339467c3880877f/codex-rs/core/src/client.rs#L949)）：能力集中注册，调用统一分发，生命周期、取消、并发和观测由运行时管理。
- OpenAI Codex 历史参考提交 `076f17c114b0a82d7235552ccec5ff2d69f3266a` 的 [`command_lifecycle.rs`](https://github.com/openai/codex/blob/076f17c114b0a82d7235552ccec5ff2d69f3266a/codex-rs/tui/src/chatwidget/command_lifecycle.rs)：兼容的执行追加到同一个 active cell，完成后原位归档；无归属的完成事件单独进入历史，不能覆盖、错误合并或隐藏仍在运行的工作。
- PURISTA Harness 的 [Architecture](https://github.com/puristajs/harness/blob/75a715f4e3f4921fa6227a35831057bed85929ef/docs/concepts/architecture.md) 与 [Workflow Guide](https://github.com/puristajs/harness/blob/75a715f4e3f4921fa6227a35831057bed85929ef/docs/guides/workflows.md)：模型驱动的 Agent 负责开放推理；确定性检查、编排、持久化和副作用由应用拥有的类型化 Workflow 负责。

以上是带版本的历史参考。仅在相关设计需要研究时核对其适用性及后续变更，不要求每次修复刷新全部基线。

## 2026-09-16：岗位导入请求与执行结果分离

- 删除固定中文/英文命令表。含候选链接的请求通过注册表 `agents.workflow_intent` 识别当前用户意图；只提供最近六条用户请求用于指代解析，不提供历史助手叙述。模型只选择候选整数 ID，运行时校验范围、唯一性、协议和非空导入计划，非法结果直接失败，不猜测或补关键词。
- 选中的完整链接保存在原助手轮 `workflowUrls`；恢复直接重建稳定调用，不重新识别意图。旧版本的工作流记录原本选择用户消息内全部链接，继续按这一存档契约恢复。
- 执行仍经过同一个注册工具、租约、准备写入与收据管线。终态文案由当前步骤收据生成，取消、部分失败和不确定写入保持原语义，历史失败文本不参与判断本次是否执行。
- 请求识别使用现有 `/api/agent` 身份、计量与取消边界，服务端不给该注册项任何工具，并要求 JSON 输出。导入完成后省去原有叙述模型轮；无候选链接不增加模型请求，含链接但未选择导入的普通对话增加一次短识别，仍受每轮六次模型请求上限约束。不使用云端浏览器或新增服务。
- 设计依据：OpenAI [Structured Outputs 官方文档](https://developers.openai.com/api/docs/guides/structured-outputs)，2026-09-16 查阅。JSON 格式约束不保证语义正确，因此在客户端验证候选 ID，并以真实模型的虚构请求评估语义识别；没有把 JSON 模式当作严格 Schema 保证。实际产品沿用已有模型和接口，不引入 SDK 或供应商迁移。
- 本地真实模型评估：`node --experimental-strip-types worker/test/evaluations/workflow-intent.mjs --live`。只发送虚构请求，不写工作区；与 CI 的离线请求/恢复/账务回归分开记录。

## 2026-09-16：连续对话检查点与明确保存的记忆

- 参照 OpenAI Codex 提交 `4701aa4b4239c70063ab6f2fcb835324f9c109f4` 的 [compact.rs](https://github.com/openai/codex/blob/4701aa4b4239c70063ab6f2fcb835324f9c109f4/codex-rs/core/src/compact.rs)、[history.rs](https://github.com/openai/codex/blob/4701aa4b4239c70063ab6f2fcb835324f9c109f4/codex-rs/core/src/context_manager/history.rs) 与 [交接摘要模板](https://github.com/openai/codex/blob/4701aa4b4239c70063ab6f2fcb835324f9c109f4/codex-rs/prompts/templates/compact/prompt.md)：原始会话与模型工作上下文分开；检查点持久化，后续由检查点和近期消息继续。没有嵌入 Rust CLI，也没有新增 SDK、模型供应商、云浏览器或平行执行器。
- `conversation-context.ts` 接管原 `history()` 的材料投影。达到 40 条或 24,000 字符预算时，使用服务端注册项 `agents.compact` 合并旧检查点和新增历史，保留近期完整轮次；摘要上限 6,000 字符。短对话不调用整理模型。整理、意图识别和主模型共用可见 turn 的父操作、取消、计量及六次调用预算；整理成功的中间检查点立即保存，中断不回退到静默丢弃历史。
- 检查点随已有 `gr_docs` 对话行同步，包含覆盖边界和原始投影的 SHA-256。发送与刷新后重试统一经过同一构造器。编辑、撤销或同步改变已覆盖材料时，旧检查点失效，从仍保存的原始记录重新整理。移除每条对话 120 条消息的静默截断；仍遵守现有账号存储容量和对话数量边界，不能恢复旧版本已经删除的记录。
- Codex 的 [memory pipeline](https://github.com/openai/codex/blob/4701aa4b4239c70063ab6f2fcb835324f9c109f4/codex-rs/memories/README.md) 同时提供后台提取与独立持久记忆。按本次用户选择，只采用独立、可编辑的持久记忆；不启动后台自动提取。记忆使用已有账号偏好文档，自己的编辑时间参与既有合并，空文本是删除事实；旧设备修改其他偏好不能复活已删除记忆。
- 设置 → 助手提供同一记忆文档的查看、修改、删除；`read_memory`、`edit_memory` 复用注册表、写入准备、停止闸门、来源校验与撤销。编辑只接受当前用户消息作为来源，语义授权遵循服务端工具契约并以真实模型虚构样本验证，不增加关键词命令表。摘要生成端由已有 JSON agent 边界强制禁用所有工具，不能更新长期记忆。
- 本地离线回归：`check-conversation-context.mjs`、`check-agent-stop.mjs`、`check-gen.mjs`；账号切换：带虚构认证配置的 `check-account-scope.mjs`。模型语义评估：`node worker/test/evaluations/conversation-context.mjs --live`，只发送虚构内容，需显式启用，不属于离线 CI。

## 2026-09-17：内容读取与交互权限分离

参照 [browser-use 内容读取源码核对](research/browser-use-content-reading.md)，读取快照只描述页面内容及完整性，不以登录文字或密码框否决公开正文。新建、聊天导入与已有机会补全共用 `readJobPostingUrl`；未稳定、截断、旧扩展都在写入准备前停止并说明原因。表单交互继续使用原敏感字段门禁。网站发布与扩展商店发布分别验收，用户实际运行的后台版本必须由 `hello` 核对。

### 岗位导入的连续会话材料传递（2026-09-17）

链接读取失败后，用户在同一对话补贴职位正文时，意图识别选中的链接与当前提供的正文必须一起进入注册工具；不能将请求降为仅包含 URL 的计划。沿用共享 `jobPostingText` 识别正文，单个选定岗位使用正文优先的既有创建流程，多岗位对应不明时交还对话处理。正文和稳定调用身份随计划持久化，刷新与显式重试保留材料；旧版本失败记录的显式重试可以使用原用户消息中的正文。网页内容本身不能授权保存，写入仍由本轮意图确认和统一执行器负责。

回归：`check-agent-workflows.mjs` 覆盖材料传递、不保存意图及多岗位对应不明；`check-agent-recovery-boundaries.mjs` 使用生产工作流、工具、JD 任务、运行时和存储验证补贴正文、冷启动恢复及旧失败重试，断言正文和原链接实际保存且不读取网页。

本次直接复核 Codex CLI 固定提交 `4701aa4b4239c70063ab6f2fcb835324f9c109f4`：[`history.rs` 的 `record_items_with_metadata` / `for_prompt`](https://github.com/openai/codex/blob/4701aa4b4239c70063ab6f2fcb835324f9c109f4/codex-rs/core/src/context_manager/history.rs#L425) 保留消息项目并生成模型输入；[`router.rs` 的 `build_tool_call` / `dispatch`](https://github.com/openai/codex/blob/4701aa4b4239c70063ab6f2fcb835324f9c109f4/codex-rs/core/src/tools/router.rs#L244) 将完整 arguments 放入 payload 后交给注册执行器；[`registry.rs` 的 `AnyToolResult::into_response`](https://github.com/openai/codex/blob/4701aa4b4239c70063ab6f2fcb835324f9c109f4/codex-rs/core/src/tools/registry.rs#L187) 将调用身份、参数和结果关联。Greenroom 此次缺陷是意图识别到应用工作流之间将输入缩减成 URL，发生在普通会话上下文构造之前；并非摘要压缩丢失。修复完整传递本轮正文，并持久化其稳定调用身份。借鉴上述消息与调用保真原则，不声称移植完整 Codex 运行时或已达到全能力等价。

连续会话还必须保留已上传文本附件的完整正文和已产生结果的稳定入口，不能只保留文件名。新一轮执行会从同一线程的持久附件重建工具文件索引；同名修订采用最后一次提供的内容。历史材料仍由统一上下文检查点处理，原会话不截断。`check-conversation-context.mjs` 覆盖刷新后继续使用附件、超过旧 4000 字截断点的正文和结果身份。

仅指代上文的追问没有提供新链接或新正文时，直接进入完整会话和统一工具循环；不能从旧消息抽出 URL 后绕过已经提供的材料与执行结果。会话已有正文或附件时，即使追问再次带链接，也保留完整会话输入。没有已有材料的显式新链接、单独补贴正文仍可进入应用工作流。当前打开的对话由各标签页的会话存储保留，其他标签页保存消息不能改变本页刷新后的选中对话；账号清理同时清除该选择。

工具的完成收据不是工作区的保存凭据。统一执行器对本次执行引起的工作区变更先完成既有 `syncLatest`，云端确认后才能写入成功收据；失败或停止沿用原有不确定写入状态，不宣布完成。`check-agent-recovery-boundaries.mjs` 用实际同步与云端校验模块，阻塞保存响应验证成功收据不会提前产生，并覆盖云端拒绝写入。
