#!/usr/bin/env node
/* 应用工作流的行为回归。Node 直接剥离 TypeScript 类型运行同一份实现，不复制判定逻辑。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveAgentWorkflow, restoreAgentWorkflow, runAgentWorkflow } from "../app-v2/src/lib/agent-workflows.ts";
import { findLinks } from "../app-v2/src/lib/linkify.ts";
import { richAnchorMarkdown } from "../app-v2/src/lib/composer-input.ts";

let passed = 0;
function ok(value, label) {
  assert.ok(value, label);
  passed += 1;
  console.log(`✓ ${label}`);
}

const jobs = [
  ["AI Operations Builder", "https://app.mokahr.com/apply/moonshot/148506#/job/86ff8c7f-6ce7-4580-b014-4267cafb20da"],
  ["KIMI产品设计师", "https://app.mokahr.com/apply/moonshot/148506#/job/33f1df2b-19b3-4f60-ac30-6c64c75f42ed"],
  ["AI C端产品经理", "https://app.mokahr.com/apply/moonshot/148506#/job/01488d62-dd0b-4b8a-9837-77fe6a1719d9"],
];
const question = [
  "请从下面三个完整链接抓取全部招聘信息，并刷新管线中已有的同名机会，不要重复创建。",
  ...jobs.flatMap(([role, url]) => [role, url.replace(/^https:\/\//, "")]),
].join("\n");
const urls = findLinks(question)
  .filter((link) => link.kind === "url")
  .map((link) => ({ href: link.href, start: link.start }));
ok(urls.length === 3 && urls.every((item) => item.href.startsWith("https://")), "无协议岗位链接先规范化再进入工作流");
const opportunities = jobs.map(([role, url], index) => ({
  id: `opp-${index + 1}`,
  company: "Moonshot（月之暗面）",
  role,
  /* 首条特意留成无协议旧存档，验证规范化与去重。 */
  ...(index === 0 ? { url: url.replace(/^https:\/\//, "") } : {}),
}));

const plan = restoreAgentWorkflow(urls.map(item => item.href));
ok(plan?.id === "job-link-import-v1", "明确的岗位管线命令进入应用工作流");
assert.equal(plan?.calls.length, 3);
ok(plan?.calls.every((call) => call.name === "create_opportunity"), "每个链接先进入共享导入工具读取页面身份");
assert.deepEqual(plan?.calls.map((call) => call.args.url), jobs.map(([, url]) => url));
ok(plan?.calls.every((call) => Object.keys(call.args).join() === "url"), "工作流不再用相邻标题或内部机会 ID 预选更新目标");

const otherUrl = "https://app.mokahr.com/apply/moonshot/148506#/job/5a9f34bc-7bad-4166-b256-b9b78cd3239e";
const mismatchQuestion = `把这个机会加进管线\nAI Operations Builder\n${otherUrl}`;
const mismatchUrls = findLinks(mismatchQuestion)
  .filter((link) => link.kind === "url")
  .map((link) => ({ href: link.href, start: link.start }));
const mismatch = restoreAgentWorkflow(mismatchUrls.map(item => item.href));
ok(
  mismatch?.calls[0]?.name === "create_opportunity"
    && mismatch.calls[0].args.url === otherUrl
    && mismatch.calls[0].args.name === undefined,
  "标题与另一个完整 URL 不一致时不覆盖标题对应的旧机会",
);

const pasted = richAnchorMarkdown("app.mokahr.com/apply/moonshot/148506", otherUrl);
assert.ok(pasted);
const pastedQuestion = `帮我把这个机会加进管线\n${pasted}`;
const pastedUrls = findLinks(pastedQuestion)
  .filter((link) => link.kind === "url")
  .map((link) => ({ href: link.href, start: link.start }));
const pastedPlan = restoreAgentWorkflow(pastedUrls.map(item => item.href));
ok(pastedPlan?.calls[0]?.args.url === otherUrl, "真实富文本粘贴的短文案不会丢失完整 href 与岗位 hash");

const compare = await resolveAgentWorkflow({
  question: `比较这三个岗位：\n${question.split("\n").slice(1).join("\n")}`,
  urls,
}, async () => ({ intent: "conversation", selected: [] }));
ok(compare === null, "只比较岗位时不发生写入副作用");

const duplicate = restoreAgentWorkflow([jobs[0][1], jobs[0][1]]);
ok(duplicate?.calls.length === 1 && duplicate.calls[0].name === "create_opportunity", "重复链接只生成一个新建步骤");

let seenInput;
const selected = await resolveAgentWorkflow({
  question: "请把第二个导入机会管线", urls: [],
  previous: [{ question, urls }],
}, async input => { seenInput = input; return { intent: "import", selected: [1] }; });
ok(selected === null && seenInput === undefined,
  "仅指代上文的追问交给完整会话，不能缩减为旧链接导入计划");
for (const decision of [null, {}, { intent: "import", selected: [] },
  { intent: "import", selected: [999] }, { intent: "import", selected: [0, 0] },
  { intent: "import", selected: ["0"] }, { intent: "conversation", selected: [0] }]) {
  await assert.rejects(() => resolveAgentWorkflow({ question, urls }, async () => decision));
}
ok(true, "非法模型结果不猜测、不重试、不生成写入计划");
let called = false;
assert.equal(await resolveAgentWorkflow({ question: "你好", urls: [] }, async () => { called = true; }), null);
ok(!called, "没有候选链接时不增加请求识别调用");
assert.equal(restoreAgentWorkflow(["javascript:alert(1)", "file:///tmp/test"]), null);
ok(true, "只有 HTTP 链接能够进入导入计划");

// Incident: URL failed, then the user pasted the actual page into the same conversation.
const supplied = "复制过来了：\n" + readFileSync(new URL("./fixtures/job-reading/quark-public.txt", import.meta.url), "utf8").trim() + "\n是这个应该";
const continuation = await resolveAgentWorkflow({ question: supplied, urls: [],
  previous: [{ question: `加下这个？${jobs[0][1]}`, urls: [{ href: jobs[0][1], start: 5 }] }],
}, async () => ({ intent: "import", selected: [0] }));
assert.equal(continuation.calls[0].args.jd, supplied);
assert.equal(continuation.calls[0].args.url, jobs[0][1]);
ok(true, "连续会话补贴正文与原链接一起交给工具，不再丢掉正文抓网页");
assert.deepEqual(restoreAgentWorkflow([jobs[0][1]], supplied), continuation);
ok(true, "恢复计划保留同一正文、链接与执行身份");
assert.notEqual(continuation.calls[0].id, restoreAgentWorkflow([jobs[0][1]]).calls[0].id);
ok(true, "正文导入不能复用旧链接读取的失败收据");
assert.equal(await resolveAgentWorkflow({ question: `只分析不要保存\n${supplied}`, urls,
}, async () => ({ intent: "conversation", selected: [] })), null);
ok(true, "正文是材料，不能覆盖用户不保存的指令");
assert.equal(await resolveAgentWorkflow({ question: supplied, urls,
}, async () => ({ intent: "import", selected: [0, 1] })), null);
ok(true, "一份正文不会被盲目复制到多个岗位，交回对话澄清对应关系");

const executed = [];
const result = await runAgentWorkflow(plan, {
  signal: new AbortController().signal,
  async execute(call) {
    executed.push(call.args.url);
    return { content: `imported:${call.args.url}` };
  },
});
assert.deepEqual(executed, jobs.map(([, url]) => url));
ok(result.results.length === 3, "工作流按输入顺序执行并保留每条结构化结果");

const aborted = new AbortController();
aborted.abort();
await assert.rejects(
  () => runAgentWorkflow(plan, { signal: aborted.signal, execute: async () => ({ content: "unexpected" }) }),
  (error) => error?.name === "AbortError",
);
ok(true, "取消信号在下一步执行前终止工作流");

console.log(`\n${passed} 条应用工作流检查全部通过。`);
