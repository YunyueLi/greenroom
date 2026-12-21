#!/usr/bin/env node
/* 两份独立简历的合并与邮件草稿。纸面布局由工作室浏览器回归覆盖。 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(ROOT, "app-v2");
const req = createRequire(join(APP, "package.json"));
const { createServer } = await import(pathToFileURL(req.resolve("vite")).href);
const vite = await createServer({ root: APP, configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
try {
  const { parseResume } = await vite.ssrLoadModule("/src/lib/resume-doc.ts");
  const { serializeResume } = await vite.ssrLoadModule("/src/lib/resume-serialize.ts");
  const { mergeBilingual, mergeBilingualText } = await vite.ssrLoadModule("/src/lib/resume-merge.ts");
  const send = await vite.ssrLoadModule("/src/lib/resume-send.ts");
  const zh = "# 林一帆\n产品经理｜yifan@example.test\n\n## 工作经历\n星澜科技｜产品经理｜2024 至今\n- 中文新增的工作成果。\n\n## 教育经历\n示例大学｜学士｜2020–2024\n";
  const en = "# Lin Yifan\nProduct Manager｜yifan@example.test\n\n## Skills\n- Independent English skills.\n\n## Experience\nStellar Tech｜Product Manager｜2024–Present\n- A manually edited English achievement.\n";
  const a = parseResume(zh);
  const b = parseResume(en);
  const before = JSON.stringify([a, b]);
  const merged = mergeBilingual(a, b);
  assert.deepEqual(merged.sections, [...a.sections, ...b.sections], "different section order and section counts must not cause positional pairing");
  assert.equal(merged.contacts.filter(value => value === "yifan@example.test").length, 1);
  assert.equal(JSON.stringify([a, b]), before, "neither independent document is mutated");
  const text = mergeBilingualText(zh, en);
  assert.ok(text.includes("中文新增的工作成果") && text.includes("A manually edited English achievement"));
  const once = serializeResume(parseResume(text));
  assert.equal(serializeResume(parseResume(once)), once, "combined content round-trips without losing either language");
  const extra = parseResume(en + "\n## Projects\n- Only in English.\n");
  assert.deepEqual(mergeBilingual(a, extra).sections, [...a.sections, ...extra.sections]);
  const draft = send.resumeMailDraft({ text, name: "林一帆", to: "hr@example.test" });
  assert.ok(text.split("\n").filter(line => line.trim()).every(line => draft.body.includes(line.trim())));
  assert.ok(send.mailtoUrl(draft).startsWith("mailto:hr%40example.test?"));
  const gmail = new URL(send.gmailComposeUrl(draft));
  assert.equal(gmail.hostname, "mail.google.com");
  assert.equal(gmail.searchParams.get("to"), "hr@example.test");
  const longDraft = send.resumeMailDraft({ text: text.repeat(500), name: "林一帆" });
  assert.equal(send.fitsMail(longDraft, "client"), false, "a long email must not be silently truncated");
  console.log("check-resume-merge: PASS — independent sections, round-trip and complete email draft");
} finally {
  await vite.close();
}
