#!/usr/bin/env node
/** Real domain/store modules; synthetic material and an intercepted generation boundary only. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(resolve(root, "app-v2/package.json"));
const { build } = req("esbuild");
const values = new Map();
globalThis.localStorage = {
  getItem: (k) => values.get(k) ?? null,
  setItem: (k, v) => values.set(k, String(v)),
  removeItem: (k) => values.delete(k),
};
globalThis.window = { addEventListener() {} };
globalThis.__storyReplies = [];
globalThis.__storyRequests = [];
const bundled = await build({
  stdin: {
    contents:
      'export * from "./app-v2/src/data/store.ts"; export * from "./app-v2/src/lib/stories.ts"; export * from "./app-v2/src/lib/story-reconcile.ts"; export * from "./shared/story-extraction.ts";',
    resolveDir: root,
  },
  define: { "import.meta.env": "{}" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  plugins: [
    {
      name: "isolated-generation",
      setup(b) {
        b.onResolve({ filter: /^\.\/gen$/ }, (args) =>
          args.importer.endsWith("/lib/stories.ts") ? { path: "gen", namespace: "audit" } : null,
        );
        b.onLoad({ filter: /.*/, namespace: "audit" }, () => ({
          contents:
            'export async function genJson(task, input, opts) { globalThis.__storyRequests.push({task,input,opts}); const value=globalThis.__storyReplies.shift(); if(opts.validate && !opts.validate(value)) throw new Error("invalid-domain-result"); return value; }',
        }));
      },
    },
  ],
});
const temp = await mkdtemp(resolve(tmpdir(), "greenroom-story-test-"));
const modulePath = resolve(temp, "domain.mjs");
await writeFile(modulePath, bundled.outputFiles[0].text);
const m = await import(pathToFileURL(modulePath).href);
let count = 0;
const check = async (label, fn) => {
  await fn();
  count++;
  console.log("PASS", label);
};
const fact = "优化了推荐策略，实验指标提升35%。";
const source = {
  artifactId: "resume-a@r1",
  documentId: "resume-a",
  revision: 1,
  label: "虚构简历",
  excerpts: [],
  text: `星澜科技（Xinglan）\n2025.08 - 2026.04\n推荐策略\n${fact}\n设计对照组并记录归因口径。`,
};
const story = (patch = {}) => ({
  id: "candidate-a",
  title: "推荐策略",
  org: "星澜科技",
  period: "2025.08 - 2026.04",
  facts: [fact],
  metrics: [{ value: "35%", label: "实验指标" }],
  bestFor: [],
  tellAs: "",
  avoid: "",
  traps: [],
  ...patch,
});
const reset = (stories = []) =>
  m.replaceWorkspace({ ...m.getWorkspace(), stories, storyImports: [], removed: {}, touched: true });
const draft = (id = "draft-a", candidates = [story()]) => {
  m.saveStoryImport({
    id,
    status: "running",
    operationId: "op-" + id,
    source,
    candidates: [],
    choices: {},
    rejected: 0,
    updatedAt: new Date().toISOString(),
  });
  m.finishStoryImport(id, candidates, 0);
  return m.getWorkspace().storyImports.find((d) => d.id === id);
};
await check("机构别名不重复，不同年份/项目不自动吞并", () => {
  assert.equal(m.planStory(story({ org: "星澜科技（Xinglan）｜项目组" }), [story()]).kind, "existing");
  assert.equal(m.planStory(story({ period: "2022.03 - 2022.07" }), [story()]).kind, "new");
  assert.equal(
    m.planStory(story({ title: "推荐策略数据质量治理", facts: ["搭建数据质量检查流程。"] }), [story()]).kind,
    "conflict",
  );
  assert.equal(m.knownStory(story({ title: "完全不同", facts: ["独立项目。"] }), [story()]), false);
});
await check("单位、正负号、来源和指标归属必须核对", () => {
  assert.equal(m.storyNeedsReview(story(), source.text), false);
  assert.equal(m.sourceContains("增长3.5%", "增长35%"), false);
  assert.equal(m.sourceContains("增长-35%", "增长+35%"), false);
  assert.equal(m.storyNeedsReview(story({ metrics: [{ value: "35%", label: "收入" }] }), source.text), true);
  assert.equal(m.storyNeedsReview(story({ facts: ["编造的新事实。"] }), source.text), true);
});
await check("结构错误拒绝，不将对象转为字符串；服务端和前端同一契约", async () => {
  assert.equal(m.validStoryExtractionResult({ stories: [null] }), false);
  assert.equal(m.validStoryExtractionText('{"stories":[null]}'), false);
  assert.equal(m.validStoryCandidate(story({ org: { name: "错误结构" } })), false);
  assert.equal(m.validStoryCandidate(story({ facts: [{}] })), false);
  globalThis.__storyReplies.push({ stories: [null] });
  await assert.rejects(m.extractStoryCandidates(source, []), /invalid-domain-result/);
});
await check("同批重复只产生一条；完整来源和稳定操作身份传入生成器", async () => {
  const long = { ...source, text: source.text + "\n".repeat(8100) + "简历尾部材料，不允许静默截断。" };
  globalThis.__storyReplies.push({ stories: [story(), story()] });
  const result = await m.extractStoryCandidates(long, [], undefined, {
    operationId: "op-a",
    userOperationId: "parent-a",
  });
  assert.equal(result.stories.length, 1);
  const call = globalThis.__storyRequests.at(-1);
  assert.ok(call.input.brief.endsWith("简历尾部材料，不允许静默截断。"));
  assert.equal(call.opts.operationId, "op-a");
  assert.equal(call.opts.userOperationId, "parent-a");
  assert.equal(result.stories[0].sources[0].artifactId, source.artifactId);
});
await check("不同项目的简短相同事实不会因候选 ID 碰撞丢失", async () => {
  globalThis.__storyReplies.push({ stories: [story({ title: "产品项目甲", facts: ["推进产品交付。"] }), story({ title: "产品项目乙", facts: ["推进产品交付。"] })] });
  const result = await m.extractStoryCandidates(source, []);
  assert.equal(result.stories.length, 2);
  assert.equal(new Set(result.stories.map((s) => s.id)).size, 2);
});
await check("草稿与选择进入同一可同步工作区；关闭/序列化不丢产物", () => {
  reset();
  const d = draft();
  assert.equal(d.choices["candidate-a"].selected, true);
  m.flushSave();
  const saved = JSON.parse(values.get("gr_workspace"));
  assert.equal(saved.storyImports[0].source.text, source.text);
  assert.equal(saved.storyImports[0].choices["candidate-a"].selected, true);
  m.replaceWorkspace(saved);
  assert.equal(m.getWorkspace().storyImports[0].status, "review");
});
await check("提交与重复提交幂等，新增后不留下大份重复源材料", () => {
  const first = m.applyStoryImport("draft-a");
  assert.equal(first.ok, true);
  assert.equal(first.receipt.created.length, 1);
  assert.equal(m.applyStoryImport("draft-a").receipt.created.length, 1);
  assert.equal(m.getWorkspace().stories.length, 1);
  assert.equal(m.getWorkspace().storyImports[0].source.text, "");
  draft("draft-b");
  const second = m.applyStoryImport("draft-b");
  assert.equal(second.receipt.created.length, 0);
  assert.equal(m.getWorkspace().stories.length, 1);
});
await check("分批确认保留未处理候选与来源，不需要再次生成", () => {
 reset();const next=story({id:"next",title:"另一项目",facts:["设计对照组并记录归因口径。"],metrics:[]});draft("partial",[story(),next]);m.chooseStoryImport("partial","next",false);
 assert.equal(m.applyStoryImport("partial").ok,true);
 let d=m.getWorkspace().storyImports[0];assert.equal(d.source.text,source.text);assert.equal(d.candidates.length,2);
 m.patchStoryImport("partial",{status:"review"});m.chooseStoryImport("partial","next",true,true,false,true);
 assert.equal(m.applyStoryImport("partial").ok,true);assert.equal(m.getWorkspace().stories.length,2);
});
await check("并发新增不出现相同 ID；新证据触发重新核对而非静默覆盖", () => {
  reset();
  draft();
  m.addStory(story({ facts: ["另一入口新补充的事实。"] }));
  const result = m.applyStoryImport("draft-a");
  assert.equal(result.ok, false);
  assert.equal(result.conflict, true);
  assert.equal(m.getWorkspace().stories.length, 1);
  assert.equal(m.getWorkspace().stories[0].facts[0], "另一入口新补充的事实。");
  assert.throws(() => m.addStory(story()), /story-id-conflict/);
});
await check("已有经历原位补充，保留 ID、旧事实、原有建议和可撤销快照", () => {
  reset([story({ id: "existing", tellAs: "用户自己的讲法。" })]);
  const candidate = story({ facts: [fact, "设计对照组并记录归因口径。"], tellAs: "生成的讲法。" });
  draft("update", [candidate]);
  m.chooseStoryImport("update", candidate.id, true);
  const applied = m.applyStoryImport("update");
  assert.equal(applied.receipt.updated[0], "existing");
  assert.equal(m.getWorkspace().stories[0].tellAs, "用户自己的讲法。");
  assert.equal(m.getWorkspace().stories[0].facts.length, 2);
  assert.equal(m.undoStoryImport("update"), true);
  assert.equal(m.getWorkspace().stories[0].facts.length, 1);
});
await check("修改后的经历不被旧撤销覆盖，删除后的记录也不会导致异常", () => {
  reset();
  draft();
  m.applyStoryImport("draft-a");
  m.updateStory("candidate-a", { title: "后来修改的标题" });
  assert.equal(m.undoStoryImport("draft-a"), false);
  m.removeStory("candidate-a");
  assert.equal(m.undoStoryImport("draft-a"), false);
});
await check("不可信事实默认不选，未确认不能写入；明确核对后可接受", () => {
  reset();
  draft("review", [story({ facts: ["用户待确认的新事实。"] })]);
  assert.equal(m.getWorkspace().storyImports[0].choices["candidate-a"].selected, false);
  m.chooseStoryImport("review", "candidate-a", true);
  assert.equal(m.applyStoryImport("review").ok, false);
  m.chooseStoryImport("review", "candidate-a", true, true);
  assert.equal(m.applyStoryImport("review").ok, true);
});
await check("冲突只能经明确确认替换，保留目标身份并可完整撤销", () => {
  reset([story({ id: "existing" })]);
  draft("conflict", [
    story({ facts: ["优化了推荐策略，实验指标提升40%。"], metrics: [{ value: "40%", label: "实验指标" }] }),
  ]);
  m.chooseStoryImport("conflict", "candidate-a", true, true);
  assert.equal(m.applyStoryImport("conflict").ok, false);
  m.chooseStoryImport("conflict", "candidate-a", true, true, false, true);
  assert.equal(m.applyStoryImport("conflict").ok, true);
  assert.equal(m.getWorkspace().stories[0].id, "existing");
  assert.equal(m.getWorkspace().stories[0].metrics[0].value, "40%");
  assert.equal(m.undoStoryImport("conflict"), true);
  assert.equal(m.getWorkspace().stories[0].metrics[0].value, "35%");
});
await check("取消、丢弃或已应用的草稿拒绝迟到生成回调", () => {
  reset();
  draft();
  m.patchStoryImport("draft-a", { status: "canceled" });
  assert.equal(m.finishStoryImport("draft-a", [story()], 0), false);
  assert.equal(m.applyStoryImport("draft-a").ok, false);
});
await check("跨设备草稿按身份/版本合并，正文只取对应产物", () => {
  reset();
  const d = draft();
  const updated = { ...d, status: "applied", updatedAt: "2099-01-01T00:00:00.000Z" };
  assert.equal(m.mergeStoryImports([d], [updated])[0].status, "applied");
  assert.equal(m.mergeStoryImports([d], [{ ...updated, id: "other" }]).length, 2);
});
await check("日期排序识别至今和月份", () => {
  assert.ok(m.storyOrder(story({ period: "2024.01 - 至今" }), story({ period: "2026.01 - 2026.09" })) < 0);
  assert.ok(m.storyOrder(story({ period: "2026.01 - 2026.09" }), story({ period: "2026.01 - 2026.02" })) < 0);
});
console.log(`Experience import: ${count} groups passed (isolated, no upstream calls).`);
m.flushSave();

await rm(temp, { recursive: true, force: true });
