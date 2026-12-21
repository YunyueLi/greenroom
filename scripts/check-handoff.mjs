#!/usr/bin/env node
/* ============================================================================
   「交给 Greenroom」这一类按钮的验收
   ----------------------------------------------------------------------------
   真实现场：点作战室的下一步、经历库的「让 AI 补强」，右下角弹一句
   「已交给 Greenroom」，打开右侧对话——里面什么都没有，没有工具调用，
   也没有任何后续。因为那些按钮走的是另一条侧线（startJob 起一张任务卡自己调模型），
   而那条线上没有工具循环：不读工作台、不写回机会、不留痕、不能撤销。

   现在这些按钮一律变成「替他在对话里说一句话」，之后完全走同一条循环。
   这里验的就是这件事：点下去，那条对话里真的多了一问一答，而且真调了工具。

   要模型密钥（和 check-agent 同一处）。没有就只验前半段（点下去要出现用户轮）。
   跑法：先起开发服务器（localhost:5347），再 node scripts/check-handoff.mjs
   ============================================================================ */

import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const BASE = process.env.GR_BASE || "http://localhost:5347";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = (() => {
  if (process.env.GR_MODEL_KEY?.trim()) return process.env.GR_MODEL_KEY.trim();
  try {
    return readFileSync(join(homedir(), ".config", "greenroom", "model-key"), "utf8").trim();
  } catch {
    return "";
  }
})();

const browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000 });
const fails = [];
const ok = (c, m, x = "") => {
  console.log((c ? "  ✓ " : "  ✗ ") + m + (x ? `　${x}` : ""));
  if (!c) fails.push(m);
};

await page.goto(BASE + "/app", { waitUntil: "domcontentloaded" });
await page.evaluate((k) => {
  localStorage.setItem("gr_lang", "zh");
  localStorage.removeItem("gr_chat");
  if (k) {
    localStorage.setItem(
      "gr_backend",
      JSON.stringify({ base: "", key: "", model: "", provider: "deepseek", byProvider: { deepseek: { key: k, model: "deepseek-v4-flash" } } })
    );
  }
}, KEY);

console.log("这些按钮不再走侧线任务，一律走对话");
const wired = await page.evaluate(async () => {
  const grab = async (p) => (await fetch(p)).text();
  const room = await grab("/src/screens/OpportunityRoom.tsx");
  const story = await grab("/src/screens/StoryMemory.tsx");
  const pipe = await grab("/src/screens/Pipeline.tsx");
  return {
    roomJob: /startJob\(/.test(room),
    storyJob: /startJob\(/.test(story),
    pipeJob: /startJob\(/.test(pipe),
    roomChat: /runInChat\(/.test(room),
    storyChat: /runInChat\(/.test(story),
    pipeChat: /runInChat\(/.test(pipe),
  };
});
ok(!wired.roomJob && wired.roomChat, "作战室的下一步和起草逐字稿走对话");
ok(!wired.storyJob && wired.storyChat, "经历库的补强走对话");
ok(!wired.pipeJob && wired.pipeChat, "管线速览的交办走对话");

/* 真点一次：经历库的补强按钮 */
await page.goto(BASE + "/app/stories", { waitUntil: "networkidle2" });
await sleep(1800);
const opened = await page.evaluate(() => {
  const btn = [...document.querySelectorAll(".fsheet button")].find((b) => /补强|Sharpen/.test(b.textContent ?? ""));
  if (!btn) return "找不到补强按钮";
  btn.click();
  return "";
});
ok(!opened, "找得到「让 AI 补强」", opened);
await sleep(1500);

const started = await page.evaluate(() => {
  const me = [...document.querySelectorAll(".chat-turn.is-me")].pop();
  return {
    panel: !!document.querySelector(".aip"),
    said: me?.textContent?.trim().slice(0, 40) ?? "",
    turns: document.querySelectorAll(".chat-turn").length,
  };
});
ok(started.panel, "助手栏自己打开了");
ok(started.turns >= 1 && /补强|经历/.test(started.said), "对话里真的多了一句他的话", started.said);

if (!KEY) {
  console.log("\n没有模型密钥，跳过「真跑起来」那几条。");
} else {
  for (let i = 0; i < 60; i++) {
    await sleep(2000);
    const done = await page.evaluate(() => !document.querySelector(".chat-trace.is-live, .chat-gr-text.is-live, .chat-waiting"));
    if (done && (await page.evaluate(() => document.querySelectorAll(".chat-turn").length >= 2))) break;
  }
  /* 跑完之后留痕默认收起（只有改过工作台的那一轮不许收），所以不能数
     .chat-trace-step——要先把它点开，或者读表头那句「做了 N 件事」。 */
  await page.evaluate(() => {
    document.querySelector(".chat-trace-h")?.click();
  });
  await sleep(400);
  const ran = await page.evaluate(() => ({
    turns: document.querySelectorAll(".chat-turn").length,
    head: document.querySelector(".chat-trace-t")?.textContent?.trim() ?? "",
    steps: document.querySelectorAll(".chat-trace-step").length,
    tools: [...document.querySelectorAll(".chat-trace-label")].map((e) => e.textContent.trim()).slice(0, 3),
    answer: [...document.querySelectorAll(".chat-turn:not(.is-me)")].pop()?.textContent?.trim().length ?? 0,
    crashed: /这一屏出错了/.test(document.body.innerText),
  }));
  ok(!ran.crashed, "没崩");
  ok(ran.turns >= 2, "答上了", `${ran.turns} 轮`);
  ok(/做了\s*\d+\s*件事/.test(ran.head), "有工具留痕，不是一段凭空的文字", ran.head);
  ok(ran.steps >= 1, "真调了工具", ran.tools.join("、") || `${ran.steps} 步`);
  ok(ran.answer > 60, "答复有实质内容", `${ran.answer} 字`);
}

await page.close();
browser.disconnect();
console.log(fails.length ? `\n交办验收不通过，${fails.length} 条：\n` + fails.map((f) => "  - " + f).join("\n") : "\n交办验收通过。");
process.exit(fails.length ? 1 : 0);
