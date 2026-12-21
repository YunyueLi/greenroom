#!/usr/bin/env node
/* 锁定 Issue #376 的执行顺序：读可并发，写必串行，展示仍按原调用顺序。 */
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "app-v2", "src");
const require_ = createRequire(join(ROOT, "app-v2", "package.json"));
const esbuild = require_("esbuild");
const built = esbuild.buildSync({
  stdin: { contents: `export * from "./lib/tool-scheduler";`, resolveDir: SRC, sourcefile: "tool-scheduler-check.ts", loader: "ts" },
  bundle: true,
  format: "esm",
  write: false,
  platform: "node",
  logLevel: "silent",
});
const { runToolEffectSchedule } = await import(
  "data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64")
);
const failures = [];
const ok = (condition, label) => {
  console.log(`  ${condition ? "✓" : "✗"} ${label}`);
  if (!condition) failures.push(label);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const trace = [];
let activeReads = 0;
let maxReads = 0;
const job = (id, effect, ms, success = true) => ({
  effect,
  conflictKey: id,
  async run() {
    trace.push(`start:${id}`);
    if (effect === "read") {
      activeReads++;
      maxReads = Math.max(maxReads, activeReads);
    }
    await wait(ms);
    if (effect === "read") activeReads--;
    trace.push(`end:${id}`);
    return { id, success };
  },
});

const results = await runToolEffectSchedule([
  job("read-slow", "read", 30),
  job("read-failed", "read", 5, false),
  job("read-mid", "read", 15),
  job("write-1", "write", 8),
  job("write-2", "write", 3),
  job("read-after", "read", 1),
], { readConcurrency: 3 });
ok(maxReads === 3, "相邻独立读取按上限 3 并行");
ok(results.map((result) => result?.id).join(",") === "read-slow,read-failed,read-mid,write-1,write-2,read-after", "完成先后不同也按原调用顺序投影结果");
ok(results[1]?.success === false && results[5]?.success === true, "单项读取失败不阻止后续独立操作");
ok(trace.indexOf("start:write-1") > trace.indexOf("end:read-slow"), "写入等待前一批读取全部结束");
ok(trace.indexOf("start:write-2") > trace.indexOf("end:write-1"), "冲突写入严格串行");
ok(trace.indexOf("start:read-after") > trace.indexOf("end:write-2"), "写入后的读取不越过依赖边界");

const barrierTrace = [];
const barrierResults = await runToolEffectSchedule([
  { effect: "write", conflictKey: "workspace", run: async () => { barrierTrace.push("before"); return { awaitingInput: false }; } },
  { effect: "write", conflictKey: "interaction", barrier: true, run: async () => { barrierTrace.push("ask"); return { awaitingInput: true }; } },
  { effect: "write", conflictKey: "workspace", run: async () => { barrierTrace.push("after"); return { awaitingInput: false }; } },
], { shouldStop: (result) => result.awaitingInput });
ok(barrierTrace.join(",") === "before,ask" && barrierResults[2] === undefined, "用户选择是硬边界，后续副作用留到下一轮");

let sameResourceActive = 0;
let sameResourceMax = 0;
await runToolEffectSchedule([
  ...["a", "b"].map((id) => ({
    effect: "read",
    conflictKey: "same-record",
    run: async () => {
      sameResourceActive++;
      sameResourceMax = Math.max(sameResourceMax, sameResourceActive);
      await wait(3);
      sameResourceActive--;
      return id;
    },
  })),
], { readConcurrency: 3 });
ok(sameResourceMax === 1, "相同资源键不会进入同一并发批次");

if (failures.length) {
  console.error(`\n工具调度回归失败：${failures.length} 条。`);
  process.exit(1);
}
console.log("\n工具调度回归通过：有限并行、串行写、部分失败、顺序投影与交互边界均有确定结果。");
