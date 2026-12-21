#!/usr/bin/env node
/* ============================================================================
   持久化运行态必须收口
   ----------------------------------------------------------------------------
   generating / streaming / 工具 running 都依赖当前页面里的 Promise。一旦它们
   从 localStorage 或云端 gr_jobs / gr_docs 里读回来，那个执行环境已经没了。
   继续显示「生成中」只会变成永久转圈。

   这里直接打包并执行生产的 store / chat / sync 源码，同时锁住两条边界：
     · 真在本页执行的内存态要保留，不能被同步误杀；
     · 传输到云端的包不得再带运行态，旧残留要主动写回修好。
   ============================================================================ */

import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "app-v2", "src");
const require_ = createRequire(join(ROOT, "app-v2", "package.json"));
const esbuild = require_("esbuild");

const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};

const OLD = "2026-08-21T07:58:11.000Z";
const NEW = "2026-08-25T08:00:00.000Z";
const EMPTY_ACTION = { label: "", verb: "" };

const shell = (id, extra = {}) => ({
  id,
  company: "IDG 资本",
  companyShort: "IDG",
  markHue: "#dc3b34",
  role: "投资经理（AI 方向）",
  location: "",
  source: "用户添加",
  stage: "sourced",
  fit: 0,
  fitFactors: [],
  comp: "",
  updated: "",
  updatedAt: OLD,
  nextAction: EMPTY_ACTION,
  risk: { level: "low", label: "" },
  tags: [],
  jd: "负责 AI 方向投资。",
  requirements: [],
  research: [],
  questions: [],
  rounds: [],
  artifacts: [],
  timeline: [],
  ...extra,
});

const workspace = (opportunities = [], removed = {}) => ({
  v: 2,
  savedAt: OLD,
  opportunities,
  stories: [],
  bullets: {},
  removed,
  resumeTranslations: {},
  sheetStyles: {},
  hiddenEntries: {},
  profile: {},
  mailSeen: {},
  notifRead: {},
  touched: true,
});

const runningMsg = () => ({
  id: "a-1",
  role: "assistant",
  text: "正在整理",
  at: OLD,
  streaming: true,
  steps: [
    { tool: "read", label: "读取工作区", state: "done" },
    { tool: "write", label: "更新材料", state: "running" },
  ],
});
const runningThread = (id = "thread-running", at = OLD) => ({ id, title: "请帮我准备", at, msgs: [runningMsg()] });
const chatState = (threads = [], removed = {}) => ({ v: 1, cur: threads[0]?.id ?? null, threads, removed });

/* 一开机就喂入线上这次的形状：业务内容已在，但运行态还留着。 */
const localOpportunity = shell("idg-investment-manager", {
  generating: true,
  nextAction: { label: "生成中", verb: "" },
});
const mem = new Map([
  ["gr_workspace", JSON.stringify(workspace([localOpportunity]))],
  ["gr_chat", JSON.stringify(chatState([runningThread()]))],
]);
globalThis.localStorage = {
  getItem: (k) => mem.get(k) ?? null,
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};
globalThis.window = { addEventListener() {} };
globalThis.location = { search: "", hostname: "localhost" };

const built = esbuild.buildSync({
  stdin: {
    contents: `
      export { getWorkspace, durableOpportunity, settleInterruptedOpportunity } from "./data/store";
      export { getChat, settleInterruptedThread, threadHasLiveState } from "./data/chat";
      export { merge } from "./lib/sync";
    `,
    resolveDir: SRC,
    sourcefile: "interrupted-state-check.ts",
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  write: false,
  platform: "browser",
  logLevel: "silent",
  define: {
    "import.meta.env.DEV": "false",
    "import.meta.env.VITE_SUPABASE_URL": "undefined",
    "import.meta.env.VITE_SUPABASE_ANON_KEY": "undefined",
  },
});

let mod;
try {
  const code = built.outputFiles[0].text;
  mod = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
} catch (e) {
  console.error("\n持久化运行态验收未通过：生产模块无法加载\n", e);
  process.exit(1);
}

const remote = (jobs = [], docs = [], profileExtra = {}) => ({
  jobs,
  docs,
  profile: { v: 2, stories: [], bullets: {}, removed: {}, ...profileExtra },
});
const row = (o) => ({ slug: o.id, data: o, updated_at: o.updatedAt });
const doc = (t) => ({ kind: "chat", key: t.id, data: t, updated_at: t.at });

console.log("\n一、本机读档：上一次执行收成可重试的中断态");
const loadedOpportunity = mod.getWorkspace().opportunities[0];
ok(loadedOpportunity.generating === false, "机会不再显示生成中");
ok(loadedOpportunity.genError === "中断", "机会留下可重试的中断原因");
ok(loadedOpportunity.nextAction.label === "", "旧版写进业务字段的「生成中」也被清理");
ok(Date.parse(loadedOpportunity.updatedAt) > Date.parse(OLD), "修复时间戳已拨新，可覆盖云端旧行");
const savedOpportunity = JSON.parse(mem.get("gr_workspace")).opportunities[0];
ok(savedOpportunity.generating === false && savedOpportunity.genError === "中断", "修好的机会立即写回 localStorage");

const loadedThread = mod.getChat().threads[0];
const loadedMsg = loadedThread.msgs[0];
ok(!("streaming" in loadedMsg), "对话消息的 streaming 已清除");
ok(loadedMsg.state === "interrupted", "助手轮收成明确的 interrupted 终态");
ok(loadedMsg.steps[1].state === "canceled", "工具步骤的 running 也收成 canceled");
ok(loadedMsg.error === "中断", "对话留下中断原因");
const savedMsg = JSON.parse(mem.get("gr_chat")).threads[0].msgs[0];
ok(!("streaming" in savedMsg) && savedMsg.state === "interrupted" && savedMsg.steps[1].state === "canceled", "修好的对话立即写回 localStorage");

console.log("\n二、机会云同步：云端不留无主转圈，本机活任务不误杀");
{
  const stale = shell("remote-stale", { generating: true });
  const out = mod.merge(workspace(), remote([row(stale)]), chatState());
  const merged = out.merged.opportunities[0];
  ok(merged.generating === false && merged.genError === "中断", "只在云端的旧 generating 收成中断态");
  ok(Date.parse(merged.updatedAt) > Date.parse(OLD), "云端修复行拨了新时间戳");
  ok(out.toPush.length === 1 && !("generating" in out.toPush[0]), "修好的机会会写回云端，传输包不带 generating");
}
{
  const live = shell("local-live", { generating: true });
  const out = mod.merge(workspace([live]), remote(), chatState());
  ok(out.merged.opportunities[0].generating === true, "本页真在生成的机会保留内存转圈");
  ok(out.toPush.length === 1 && !("generating" in out.toPush[0]), "同一条机会的云端快照不带运行态");
}
{
  const live = shell("equal-live", { generating: true });
  const stale = shell("equal-live", { generating: true });
  const out = mod.merge(workspace([live]), remote([row(stale)]), chatState());
  ok(out.merged.opportunities[0].generating === true, "平局时本机活任务胜出，不被云端副本误杀");
  ok(out.toPush.length === 1 && !("generating" in out.toPush[0]), "平局的旧云端行仍会被洗掉 generating");
}
{
  const local = shell("newer-clean", { role: "本机新正文", updatedAt: NEW });
  const stale = shell("newer-clean", { role: "云端旧正文", generating: true });
  const out = mod.merge(workspace([local]), remote([row(stale)]), chatState());
  ok(out.merged.opportunities[0].role === "本机新正文", "修转圈不会覆盖本机较新正文");
  ok(out.merged.opportunities[0].updatedAt === NEW, "较新正文的真时间戳不被修复逻辑乱改");
}
{
  const stale = shell("deleted-stale", { generating: true });
  const removedAt = "2026-08-22T00:00:00.000Z";
  const out = mod.merge(workspace([], { [stale.id]: removedAt }), remote([row(stale)]), chatState());
  ok(!out.merged.opportunities.some((o) => o.id === stale.id), "删除记号比运行态修复优先，机会不复活");
  ok(out.toDelete.includes(stale.id), "已删机会会从云端清理");
}

console.log("\n三、对话云同步：流式与工具运行态同时收口");
{
  const stale = runningThread("remote-chat");
  const out = mod.merge(workspace(), remote([], [doc(stale)]), chatState());
  const merged = out.chat.threads[0];
  ok(!mod.threadHasLiveState(merged), "云端对话的 streaming / running 已全部清理");
  ok(merged.msgs[0].error === "中断" && merged.msgs[0].state === "interrupted" && merged.msgs[0].steps[1].state === "canceled", "云端对话收成可识别的中断态");
  const pushed = out.docsToPush.find((d) => d.kind === "chat" && d.key === stale.id);
  ok(!!pushed && !mod.threadHasLiveState(pushed.data), "修好的对话会写回 gr_docs");
}
{
  const live = runningThread("local-chat");
  const out = mod.merge(workspace(), remote(), chatState([live]));
  ok(mod.threadHasLiveState(out.chat.threads[0]), "本页真在跑的对话保留运行态");
  ok(!out.docsToPush.some((d) => d.kind === "chat" && d.key === live.id), "流式中途快照不上传 gr_docs");
}
{
  const live = runningThread("equal-chat");
  const stale = runningThread("equal-chat");
  const out = mod.merge(workspace(), remote([], [doc(stale)]), chatState([live]));
  ok(mod.threadHasLiveState(out.chat.threads[0]), "对话平局时本机活任务不被云端副本误杀");
  ok(!out.docsToPush.some((d) => d.kind === "chat" && d.key === live.id), "活对话收尾前不写半截正文");
}
{
  const live = runningThread("mixed-chat");
  const stale = runningThread("mixed-chat");
  stale.msgs[0] = { ...stale.msgs[0], id: "remote-orphan" };
  const out = mod.merge(workspace(), remote([], [doc(stale)]), chatState([live]));
  const merged = out.chat.threads[0];
  ok(merged.msgs.find((msg) => msg.id === "a-1")?.state === "running", "只保留本页具有相同稳定消息号的真实运行态");
  ok(merged.msgs.find((msg) => msg.id === "remote-orphan")?.state === "interrupted", "另一设备不同消息号的无主运行态仍会收口");
  ok(!out.docsToPush.some((d) => d.kind === "chat" && d.key === live.id), "混合线程也不会在本页运行时上传半截正文");
}
{
  const stale = runningThread("deleted-chat");
  const removedAt = "2026-08-22T00:00:00.000Z";
  const out = mod.merge(workspace(), remote([], [doc(stale)]), chatState([], { [stale.id]: removedAt }));
  ok(!out.chat.threads.some((t) => t.id === stale.id), "删除记号比对话修复优先，线程不复活");
  ok(out.docsToDelete.some((d) => d.kind === "chat" && d.key === stale.id), "已删对话会从 gr_docs 清理");
}

console.log(
  fails.length
    ? `\n持久化运行态验收未通过：${fails.length} 条\n` + fails.map((f) => "  · " + f).join("\n")
    : "\n持久化运行态验收通过：本地读档、云端合并、传输边界和删除记号均已锁住。"
);
process.exit(fails.length ? 1 : 0);
