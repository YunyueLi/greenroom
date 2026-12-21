#!/usr/bin/env node
/*
 * 用户可见错误的最小披露卡口。
 *
 * 外部服务、Worker、浏览器扩展和异常对象的原始正文只允许进入内部日志；界面、
 * 对话存档、长任务记录和 HTML 属性只能接收稳定错误类型，再由 i18n 翻译成人话。
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(ROOT, path), "utf8");
let failed = 0;

function check(ok, label) {
  console.log(`${ok ? "✓" : "✗"} ${label}`);
  if (!ok) failed++;
}

const runs = read("app-v2/src/lib/runs.ts");
const agent = read("app-v2/src/lib/agent.ts");
const primitives = read("app-v2/src/components/primitives.tsx");
const conversation = read("app-v2/src/components/Conversation.tsx");
const crash = read("app-v2/src/components/CrashScreen.tsx");
const activate = read("app-v2/src/screens/Activate.tsx");
const adminCommerce = read("app-v2/src/screens/AdminCommercialization.tsx");
const errorText = read("app-v2/src/lib/err-text.ts");
const worker = [
  read("worker/src/index.js"),
  read("worker/src/http.js"),
  read("worker/src/ai/index.js"),
  read("worker/src/transcribe/ws-relay.js"),
  read("worker/src/operations/index.js"),
  read("worker/src/billing/gate.js"),
  read("worker/src/payments/index.js"),
  read("worker/src/share/index.js"),
].join("\n");

console.log("一、错误在进入持久化与界面之前先去除实现细节");
check(runs.includes("error: errTag(e)"), "长任务只保存稳定错误标签");
check(agent.includes("errTag(e)"), "对话失败只保存稳定错误标签");
check(conversation.includes("errText(msg.error, t)"), "对话显示统一走产品文案映射");
check(!primitives.includes("title={o.genError}"), "机会状态不把原始错误塞进 title");
check(!crash.includes("<pre") && !crash.includes("navigator.clipboard.writeText"), "崩溃页不显示或复制堆栈");
check(!activate.includes(": out.error"), "支付与开通页不回显未知服务端错误");
check(!adminCommerce.includes("error instanceof Error ? error.message"), "管理端审核不回显异常对象原文");
check(
  errorText.includes("无法证明它是产品文案时") && /return t\("err_server"\);\s*\n}/.test(errorText),
  "旧存档与未知字符串统一收敛为产品文案"
);

console.log("二、Worker 响应不转发上游正文或异常对象");
check(!/JSON\.stringify\(\{\s*error:\s*"upstream"\s*,\s*(?:detail|message|body)/.test(worker), "上游正文不进入 JSON 响应");
check(!/fail\([^\n]*String\(\(e\s*&&\s*e\.message\)/.test(worker), "流式失败帧不携带异常原文");
check(!/send\(\{\s*type:\s*"error"[^\n]*\bcode\s*:/.test(worker), "实时错误帧不携带上游错误码或正文");
check(!/new Response\([^\n]*(?:e\.message|String\(e\))/.test(worker), "普通响应不携带异常原文");

if (failed) {
  console.error(`\n错误披露卡口失败：${failed} 项。`);
  process.exit(1);
}
console.log("\n错误披露卡口通过。\n");
