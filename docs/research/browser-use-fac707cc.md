# browser-use 源码研究快照

- 上游：<https://github.com/browser-use/browser-use>
- 基线提交：`fac707cccf7d7c2ccf743944499baeed916bf827`
- 核对日期：2026-08-26
- 许可：MIT
- 用途：Greenroom 浏览器助手的通用架构基线，不是站点适配器清单

## 为什么要学它

browser-use 最有价值的不是“会点网页”，而是把浏览器操作做成观察、决策、执行、验证、恢复的闭环。Greenroom 原来的缺陷正是少了验证：扩展报告 click 命令执行完成，产品就当作已经进入申请表；Moka 同页多个响应式“申请职位”按钮中，第一个实际不可交互，于是产品在页面毫无变化时仍进入“已填 0 格”。

## 上游架构拆解

| 能力 | 上游证据 | 对 Greenroom 的意义 |
| --- | --- | --- |
| 页面指纹 | `browser_use/agent/views.py` 的 `PageFingerprint` 用 URL、元素数和正文散列描述页面 | 每个动作前后都要得到稳定、可比较的页面状态 |
| 停滞与重复检测 | 同文件的 `ActionLoopDetector` 同时记录动作散列和连续不变页面 | 页面没变时换策略，不能重复点同一元素 |
| 结果判断 | `browser_use/agent/system_prompts/system_prompt.md` 明确禁止因工具执行过就假定成功 | Greenroom 把判断落在确定性代码，不只依赖模型自评 |
| 失效动作保护 | `browser_use/agent/service.py` 的 `multi_act` 在每个动作前后比较 URL 和焦点，页面变化就停止后续旧动作 | 一次重绘后不能继续使用上一轮编号 |
| 页面真实状态 | `browser_use/dom/enhanced_snapshot.py` 采集 display、visibility、opacity、pointer-events、边界和可点击性 | 过滤隐藏、禁用、透明代理和不可点击的响应式副本 |
| 真实点击 | `browser_use/browser/watchdogs/default_action_watchdog.py` 通过 CDP 几何位置点击，并检查遮挡 | 不能只调用 DOM `click()` 就认为用户可点击 |
| 控件结果复核 | 同一 watchdog 对 checkbox/radio 检查点击前后状态，不变时才走后备策略 | 文本、选择、勾选都必须读回页面确认 |
| 状态刷新 | `browser_use/agent/service.py` 在页面变化后停止动作链并获取新状态 | Greenroom 每次动作后重新观察、重新编号 |
| 敏感数据 | `browser_use/tools/registry/service.py` 用占位符、域名约束和日志过滤限制敏感数据 | Greenroom 进一步收紧：密码、验证码和敏感字段不进入模型或执行器 |
| CAPTCHA | `browser_use/browser/watchdogs/captcha_watchdog.py` 为云浏览器提供自动求解等待 | Greenroom 不采纳自动求解，识别后必须返还用户本人 |
| 成功判定 | `browser_use/agent/judge.py` 把登录缺失、验证码和未达成目标列为失败/阻塞 | “页面仍在详情页”“0 个字段”不能包装成完成 |
| 可观测历史 | `browser_use/agent/views.py` 保存动作、页面和结果历史 | Greenroom 保留轮次、阻塞原因和交接状态，便于恢复与复盘 |

## 本轮已经应用

| 原则 | Greenroom 落点 | 验证方式 |
| --- | --- | --- |
| 页面指纹 | `app-v2/src/lib/browser-outcome.ts` 比较 URL、标题、登录态、阻塞信号、可填数、控件结构和正文 | 内容轮播单独变化不能冒充进入申请表 |
| 动作结果复检 | `app-v2/src/lib/auto-apply.ts` 在点击申请入口后有界轮询观察 | 只有出现可验证结构变化才继续 |
| 重复入口恢复 | 同一原生控件的嵌套“按钮”节点先去重，动作按相邻观察间稳定的 DOM 身份记账，失效后改试下一个 | Moka 外壳、按钮、文字三层不再耗尽轮次，第一颗无效副本后进入真实入口 |
| 停滞状态 | 全部入口无效时进入 `page-stalled`，保留原标签页和任务 | 不调用模型、不显示“已填 0 格”，用户进入表单后自动恢复 |
| 交互性过滤 | `extension/observe.js` 同时检查 disabled、aria-disabled、inert、pointer-events、控件几何和中心点遮挡 | 观察时过滤，执行前滚到可见区再次检查，防止重绘或浮层后用 DOM click 穿透 |
| 登录信号贯通 | `extension/observe-merge.js` 合并 iframe 时保留 login 和 notice | 登录页上即使有手机号输入框也不代填，直接交给用户 |
| 顶层导航证据 | 页面状态必须表达用户实际看到的浏览器页面，而不是控件最多的子 frame | URL 与标题以顶层 frame 为准，字段、登录和验证信号继续合并所有 iframe；顶层进入 `/apply` 不再被内嵌 frame 的稳定 URL 掩盖 |
| 新状态后重新编号 | 执行器只按当前观察写入的 `data-gr-obs` 找元素，找不到就返回 gone | 旧编号不能误填到重绘后的其他字段 |
| 人类最终控制 | 观察、编排、执行三层分别阻止密码、验证码、同意条款、敏感字段和提交 | 所有测试都停在“核对并提交”之前 |

## 明确不照搬

1. 不使用云端浏览器代替用户当前 Chrome。求职网站的登录态属于用户，Greenroom 只在用户授权的当前浏览器中工作。
2. 不让开放式 Agent 决定是否提交。模型可以建议普通字段动作，但提交门禁是不可被模型绕过的产品代码。
3. 不自动解决 CAPTCHA，不代填登录凭据，不自动同意条款。
4. 不把“支持所有网页”写成静态站点名单。支持范围由通用 DOM、可访问性树、页面状态闭环和安全降级定义；陌生页面无法可靠操作时必须原页交接，不能伪造成功。
5. 不直接引入 browser-use 的 Python 运行时。Greenroom 是 Chrome 扩展和 React 应用，复用架构原则比在用户机器上再启动一套云/本地浏览器更符合隐私、登录态和分发约束。

## 下一轮重点

以下是持续跟踪项，不是本轮已完成声明：

1. 在已有中心点遮挡检查上继续覆盖 sticky header、多滚动容器和非矩形可点击区域。
2. 为跨重绘控件增加基于语义、表单路径和附近文本的稳定身份，不依赖站点选择器。
3. 把动作前后截图差异作为复杂页面的第二证据，但不得上传密码、验证码或敏感字段区域。
4. 扩充 ATS 夹具：Greenhouse、Lever、Workday、Ashby、SmartRecruiters、iCIMS、SuccessFactors、Moka、北森和各类企业自建站。
5. 继续研究 browser-use 的 DOM snapshot、watchdog、会话恢复与评测体系；每次更换上游基线时记录“采纳、暂缓、拒绝”理由。

## 更新规则

1. 运行 `git ls-remote https://github.com/browser-use/browser-use.git refs/heads/main` 获取上游提交。
2. 从本快照提交到新提交审阅 `agent/`、`browser/watchdogs/`、`dom/`、`tools/registry/` 的差异。
3. 更新上面的架构拆解、采纳矩阵和下一轮重点，不允许只改提交号。
4. 运行 `node scripts/check-browser-assistant-baseline.mjs`、`node scripts/check-apply-flow.mjs` 和 `node scripts/check-apply-agent.mjs`。
5. 真实 Chrome 至少验证一个动态招聘站；只允许走到用户核对页，不允许提交。

## 2026-08-30 完成判定增量核对

- 上游当前主分支：`d2fcda58b8a6933e164d5e33e50d389661224a25`。
- [judge.py](https://github.com/browser-use/browser-use/blob/d2fcda58b8a6933e164d5e33e50d389661224a25/browser_use/agent/judge.py) 明确规定：只完成一部分必须判失败；模型自报成功不能作为完成证据，必须逐项核对用户标准与页面结果。
- [message_manager/service.py](https://github.com/browser-use/browser-use/blob/d2fcda58b8a6933e164d5e33e50d389661224a25/browser_use/agent/message_manager/service.py) 要求：只有历史中出现明确成功确认，步骤才可以被记为完成，不能从上下文推断。
- [agent/service.py](https://github.com/browser-use/browser-use/blob/d2fcda58b8a6933e164d5e33e50d389661224a25/browser_use/agent/service.py) 在耗尽步骤或连续失败时仍要求未完整达成就报告失败，不能因“必须收尾”而改写成成功。

本轮采纳：Greenroom 不再接受模型的 `review` 自评。每个可操作字段必须由页面读回已填、明确留给本人并给出原因，或保留真实失败；可选字段也参与完整性检查。连续两次误报完成会有界停手并如实交接，绝不显示全完成。基线提交暂不更换，因为本次只审阅了完成判定相关差异，没有宣称完成整个上游目录的全量差异审阅。

同一原则也应用到重复经历：页面上“六个公司名称都写了字”不等于任务正确完成。Greenroom 现在先把主档解析为逐段事实，再用网页的经历分组与顺序建立字段级对应，动作后仍以页面回读为证据；公司、岗位、时间、描述必须来自同一段。页面组数不足时，每次只执行一次安全的新增动作并重新观察，控件没有真实增加就不继续假定成功。最终提交、登录、验证码、敏感项与同意条款仍不自动处理。
