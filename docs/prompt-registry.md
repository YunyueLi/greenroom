# 提示词注册表（为什么话术不许写在前端）

> 2026.08.12 起生效。搬迁已完成：前端包里不再有任何提示词，构建时由
> `scripts/check-prompts.mjs` 把关。

## 一句话

仓库是私有的，但**构建出来的前端包是公开可读的**——它部署在 greenroom.ungetsu.net，
任何人开一次 devtools 就能把话术整段抄走。怎么问、问什么、判什么，是这个产品真正
值钱的那部分，所以**提示词只写在 `prompts/tasks.json`，由服务端渲染**，浏览器只交
结构化材料（他自己的简历、招聘信息、邮件正文——那些本来就是他的东西）。

搬走的量：13 个一次性生成任务（约 8,200 字）+ 指挥台系统提示词（1,463 字）+
26 条工具说明（9,123 字）。

## 三个部件

| 部件 | 在哪 | 管什么 |
|---|---|---|
| 注册表 | `prompts/tasks.json` | 所有话术。后端读，浏览器永远拿不到 |
| 生成端点 | 托管 worker `/api/gen` | 一次性生成：渲染提示词、调模型、回纯文本 |
| 对话端点 | 托管 worker `/api/agent` | 指挥台那条多轮工具对话 |

客户端那一侧：`app-v2/src/lib/gen.ts`。`genJson` / `genStream` / `genText` 对应
一次性生成，`agentRound` 对应对话。除它以外，前端没有别的地方发提示词。

`agents.workflow_intent` 使用同一 Agent 端点识别岗位导入请求，只接收当前问题、用户侧指代上下文与候选链接。其 `json: true` 要求 JSON 输出且由服务端禁用工具；客户端验证候选 ID 后交给已有工作流。执行结果直接来自收据，不再调用模型复述成功或失败。

## 注册表长什么样

```jsonc
{
  "frag": {                                  // 公共片段，可以互相嵌套
    "zh_no_template": "…",
    "hard_rules": "…{{zh_no_template}}…"
  },
  "tasks": {                                 // 一次性生成
    "jd.judge": {
      "act": "setup",                        // 计价动作，必须是 worker CREDIT_COST 里已有的键
      "system": "……{{zh_no_template}}……",
      "user": "{{brief}}",                   // 多数任务的用户材料就叫 brief
      "temperature": 0.2,
      "max_tokens": 5000,
      "json": true,                          // true = 不流式、要 response_format
      "note": "岗位要求 + 候选人材料 → 逐条判断"
    }
  },
  "agents": {                                // 多轮对话
    "console": { "act": "chat", "act_more": "chat_tools", "system": "…", "temperature": 0.4, "max_tokens": 2000 }
  },
  "tools": {                                 // 工具说明与参数表（执行在客户端）
    "look_workspace": { "description": "…", "parameters": { "type": "object", … } }
  }
}
```

**渲染规则（两侧必须一致）**：片段先递归展开（最多四层），用户材料**最后**填一次。
顺序反过来的话，招聘信息原文里凑巧出现的 `{{…}}` 会被当占位符展开——用户数据永远
不该被当模板执行。`scripts/check-gen.mjs` 盯着这一条。

## 怎么加一个任务

1. 在 `prompts/tasks.json` 的 `tasks` 里加一条，`act` 用价目表里已有的键
   （`chat` / `setup` / `tailor` / `score` / `stories` / `mail` / `translate` …，
   见 worker 的 `CREDIT_COST`）。要新动作就得同时改 `CREDIT_COST` 和
   `lib/credits.ts` 的 `PER_CALL`，`scripts/check-credits.mjs` 会验。
2. 客户端调 `genJson("你的任务名", { brief: 材料 })`。**不要在客户端拼任何话术**，
   连一句「只输出 JSON」都不要——那也是提示词。
3. `npm run build`，postbuild 的 `check-prompts` 会告诉你名字对不对、有没有漏。

## 怎么加一件工具

说明和参数表进 `prompts/tasks.json` 的 `tools`，执行留在
`app-v2/src/lib/agent-tools.ts`（那边只留 `def: { name: "…" }` 和 `run`），两边靠
名字对。`check-prompts.mjs` 双向核对：注册表里少一条，模型根本不知道有这件工具，
界面上一点异常都看不出来；多一条，就是前端删了工具而注册表没跟着删。

工具说明里那几处清单（有哪几屏、面试官有哪几种风格）不是话术——界面上本来就看得见
——所以留在客户端，注册表里写成 `{{screens}}` 这类占位，由客户端每轮随请求交上来。
加一屏、加一种风格都不用改注册表。

## 计价：服务端说了算

`gate(req, env, ep, ctx, forcedAct)` 的第五个参数是服务端自己定的动作。
`/api/gen` 按任务查表，`/api/agent` 看报文里有没有出现过工具结果（有 = 又跑了一趟，
按 `act_more` 算），`/api/mock` 按 `stage` 分出题与出报告。客户端能自己报动作名，
就等于能挑一个便宜的报——凡是服务端自己判得出的，都不该问客户端。

## 模型密钥边界

托管站自 2026-08-13 起**不再接受客户端自带密钥**：`pickKey` 不读任何请求头，CORS
预检只放行 `Content-Type, Authorization, X-Greenroom-Act`。此前曾支持
`X-Greenroom-Key` / `X-Greenroom-Base` / `X-Greenroom-Wire` 把请求代发到用户自选的
服务商，那条路连同它作为代发跳板的风险一起撤掉了。

仓库不提供客户端自带密钥、本机模型代理或替代后端。模型凭据只存在于受控的 Worker
secret 中，浏览器不能选择上游、提交密钥或覆盖官方 API 地址。

## 发布必须成对

**没有本地兜底，这是故意的。** 留一条「后端没有这个接口就用本地提示词」的退路，
等于提示词仍要打包进前端，等于没修。代价是 worker 要**先于、或至少同批于**前端上线。

顺序错了会怎样：前端调 `/api/gen`，旧 worker 回 404，客户端把它认成
`stale-backend`，界面上显示「后端还是旧版本，不认识这件事。等一次发布，或把后端
仍是旧版本。」——不会白转圈，但相关功能会暂时不可用。

```bash
cd worker && npx wrangler deploy      # 先
bash scripts/build-pages.sh           # 后
```

## 怎么验

```bash
node scripts/check-gen.mjs            # 用假上游把两个端点真跑一遍，不联网不花钱
cd app-v2 && npm run build            # postbuild 扫产物里有没有话术残留
node scripts/check-tools.mjs          # 每件工具在注册表里都有说明（要开发服务器）
node scripts/check-credits.mjs        # 价目没被动过
```

`check-gen.mjs` 验的是「搬对了」：系统提示词与注册表渲染结果一字不差、材料原样送
上游、JSON 类任务不流式、正文类任务按帧推、用户材料里的 `{{…}}` 没被当模板执行、
工具说明取自注册表、工具调用攒齐了一次性回。`check-prompts.mjs` 验的是「搬走了」：
把注册表每一段挑一句最长的当指纹，去产物里搜（先把 `\uXXXX` 解回真字符——打包器
默认转义，直接搜中文一个都搜不到，那样这道卡口会永远「通过」）。

## 前车之鉴

- **旧的那份 worker 已整目录删除（2026.08）**。第一版 BYOK 代理 `workers/worker.js`
  曾与 `worker/src/index.js`（`greenroom-cloud`）各带一份 wrangler 配置、写着同一个
  `greenroom-api.ungetsu.net`，在旧目录里误执行 deploy 会试图抢占生产域名。现在线上
  域名唯一的来源是 `worker/src/index.js`，端点只写在那里。
- **提示词原文要从当前 main 取**，别用几天前的快照：上游会改。搬之前先逐段比对
  （`jd.judge` 就从 1,332 字长到过 1,442 字）。
- **CORS 的头名单要跟着加**。少一个名字，浏览器在预检那一步就把请求挡掉，而且错误
  只出现在控制台里——`X-Greenroom-Act` 之前就漏在名单外，托管用户的 `/api/model`
  因此全线不通，界面上看不出任何异常。

## 模型升级与提示词精简

修改系统提示词时，保持任务名、字段契约与服务端权限/计费边界。对照方法和本轮未采纳结论见仓库内 `docs/prompt-evaluation.md`；该内部评估资料不随发行包分发。开发 Agent 的 Astra 指令优化不能直接视为产品模型提示词的验证结果。
