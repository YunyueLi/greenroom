#!/usr/bin/env node
/* ============================================================================
   全链路验收：一句自然语言 → 模型挑对工具 → 工作台真的变了
   ----------------------------------------------------------------------------
   check-tools.mjs 验的是「工具本身对不对」，它按名字直调，不经过模型。
   这个脚本补上另一半：说一句人话，看模型挑不挑得对、参数填不填得准、
   做完之后工作台的数据是不是真的照他说的变了。三样缺一样这条就不算通。

   要真的花钱调模型，所以 key 从下面两处取，绝不写进仓库：
     · 环境变量 GR_MODEL_KEY
     · ~/.config/greenroom/model-key（600 权限，在两个仓库之外）
   脚本任何一处都不打印 key。

   跑法：先起开发服务器（localhost:5347），再 node scripts/check-agent.mjs
        只跑某几条：node scripts/check-agent.mjs 改简历 记复盘
   ============================================================================ */

import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const BASE = process.env.GR_BASE || "http://localhost:5347";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readKey() {
  if (process.env.GR_MODEL_KEY?.trim()) return process.env.GR_MODEL_KEY.trim();
  try {
    return readFileSync(join(homedir(), ".config", "greenroom", "model-key"), "utf8").trim();
  } catch {
    return "";
  }
}
const KEY = readKey();
if (!KEY) {
  console.error(
    "没有模型 key，这条路验不了。\n" +
      "  设 GR_MODEL_KEY，或把 key 写进 ~/.config/greenroom/model-key（chmod 600）。\n" +
      "  这个文件在两个仓库之外，不会被提交。"
  );
  process.exit(2);
}
const PROVIDER = process.env.GR_MODEL_PROVIDER || "deepseek";
const MODEL = process.env.GR_MODEL_NAME || "deepseek-v4-flash";

let browser;
let ownBrowser = false;
try {
  browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
} catch {
  const shell = process.env.GR_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await puppeteer.launch({ executablePath: shell, headless: "new" });
  ownBrowser = true;
}

const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};

/* key 先写进 localStorage 再开应用——应用一起来就当他早就填好了。
   写的形状照 lib/api.ts 的 gr_backend：每家各存一份，当前选中一家。 */
await page.goto(BASE + "/app", { waitUntil: "domcontentloaded" });
await page.evaluate(
  (cfg) => {
    localStorage.setItem("gr_backend", JSON.stringify(cfg));
    localStorage.setItem("gr_ai", "1");
  },
  { base: "", key: "", model: "", provider: PROVIDER, byProvider: { [PROVIDER]: { key: KEY, model: MODEL } } }
);
await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
await sleep(1500);

const wire = () =>
  page.evaluate(async () => {
    try {
      /* chat 从 agent.ts 转出来的口子拿，不自己 import：开发服务器给 HMR 加时间戳
         查询串，自己 import 会拿到第二份实例，ask() 写进去的消息在那一份里看不见。 */
      const [tools, agent] = await Promise.all([
        import("/src/lib/agent-tools.ts"),
        import("/src/lib/agent.ts"),
      ]);
      window.__gr = { tools, agent };
      return { count: tools.toolset().length };
    } catch (e) {
      return { error: String(e) };
    }
  });
const wired = await wire();
if (wired.error) {
  console.error("拿不到模块：" + wired.error);
  process.exit(1);
}

/* 模型现在由服务端出：客户端不再有「这一次用哪家、哪个模型、哪个地址」这三样可问，
   界面是否开放模型入口直接读取同一会话。 */
const ready = await page.evaluate(async () => {
  const auth = await import("/src/lib/auth.ts");
  return { 能调: !!auth.getSession() };
});
ok(ready.能调, "模型调得动（要先登录：模型由服务端出）");
if (!ready.能调) process.exit(1);
console.log(`工具 ${wired.count} 件\n`);

/** 说一句人话，等这一轮跑完，把模型这一轮调了哪些工具、每件的结果带回来。 */
async function say(question) {
  return page.evaluate(async (q) => {
    const { agent } = window.__gr;
    const id = agent.__newThread();
    await agent.ask({ threadId: id, question: q, t: (k) => k, lang: "zh" });
    const th = agent.__chat().threads.find((x) => x.id === id);
    const last = [...(th?.msgs ?? [])].reverse().find((m) => m.role === "assistant");
    return {
      steps: (last?.steps ?? []).map((s) => ({ tool: s.tool, state: s.state, detail: s.detail ?? "" })),
      text: (last?.text ?? "").slice(0, 400),
      error: last?.error ?? null,
      ask: last?.ask ?? null,
      plan: last?.plan ?? null,
      links: (last?.links ?? []).map((l) => `${l.kind}:${l.id}`),
    };
  }, question);
}
const used = (r, name) => r.steps.some((s) => s.tool === name && s.state === "done");
const toolList = (r) => r.steps.map((s) => `${s.tool}(${s.state})`).join(" → ") || "一件都没调";

/* 每条用例：一句人话 + 跑前把工作台摆成已知状态 + 跑完看数据变没变。
   只挑不要钱又能验准的：要模型长篇生成的（起草逐字稿、求职信）不在这里，
   那些的正确性靠 check-tools 验参数与落点，内容好不好不是脚本判得了的。 */
const CASES = [
  {
    name: "看现状",
    say: "我现在手上都有些什么机会？",
    before: async () => {},
    check: (r) => [[used(r, "look_workspace"), "挑了 look_workspace"]],
  },
  {
    name: "读简历",
    say: "我简历里关于推荐策略那段现在是怎么写的？",
    before: () =>
      page.evaluate(() =>
        window.__gr.tools.__setResume(
          ["林一帆", "产品经理｜星澜科技", "", "- 带过一条推荐策略线，把点击率做上去了", "- 负责过一次版本上线"].join("\n")
        )
      ),
    check: (r) => [[used(r, "read_resume"), "挑了 read_resume"]],
  },
  {
    name: "改简历",
    say: "把我简历里「把点击率做上去了」改成「把点击率做上去了 12%」",
    before: () =>
      page.evaluate(() =>
        window.__gr.tools.__setResume(
          ["林一帆", "产品经理｜星澜科技", "", "- 带过一条推荐策略线，把点击率做上去了", "- 负责过一次版本上线"].join("\n")
        )
      ),
    check: async (r) => {
      const now = await page.evaluate(() => window.__gr.tools.__ws().resumeText ?? "");
      return [
        [used(r, "edit_resume"), "挑了 edit_resume"],
        [now.includes("12%"), "简历原文真的改了", now.includes("12%") ? "" : now.slice(0, 60)],
        [now.includes("林一帆") && now.includes("版本上线"), "别处没被顺手改掉"],
        [r.steps.some((s) => s.tool === "edit_resume" && s.detail !== undefined), "这一步带着可撤销的记录"],
      ];
    },
  },
  {
    name: "改资料",
    say: "把我的显示名改成林一帆，头衔改成 AI 产品经理",
    before: () => page.evaluate(() => window.__gr.tools.__setProfile({ name: null, title: null })),
    check: async (r) => {
      const p = await page.evaluate(() => window.__gr.tools.__ws().profile ?? {});
      return [
        [used(r, "set_profile"), "挑了 set_profile"],
        [p.name === "林一帆" && p.title === "AI 产品经理", "资料真的改了", `${p.name ?? "—"} / ${p.title ?? "—"}`],
      ];
    },
  },
  {
    name: "记复盘",
    say: "我刚面完星澜科技的二面，问了推荐系统的取舍和冷启动，帮我记一下",
    before: () =>
      page.evaluate(() => {
        window.__gr.tools.__dropOpp();
        window.__gr.tools.__addOpp();
      }),
    after: () => page.evaluate(() => window.__gr.tools.__dropOpp()),
    check: async (r) => {
      const n = await page.evaluate(() => {
        const o = window.__gr.tools.__ws().opportunities.find((x) => x.company === "星澜科技");
        return o ? o.rounds.length : -1;
      });
      return [
        [used(r, "log_round"), "挑了 log_round"],
        [n === 1, "这一场真的记进了那条机会", `轮次 ${n}`],
      ];
    },
  },
  {
    name: "排练一场",
    say: "陪我练一场星澜科技的面试吧，压力面，练三道就行",
    before: () =>
      page.evaluate(() => {
        window.__gr.tools.__dropOpp();
        window.__gr.tools.__addOpp(true);
      }),
    after: () => page.evaluate(() => window.__gr.tools.__dropOpp()),
    check: (r) => {
      const link = r.links.find((l) => l.startsWith("screen:/app/mock/room"));
      const q = new URLSearchParams((link ?? "").split("?")[1] ?? "");
      return [
        [used(r, "start_mock"), "挑了 start_mock"],
        [!!link, "给了进模拟面试间的按钮", link ?? "没有"],
        [q.get("persona") === "stress", "压力面这个要求传对了", q.get("persona") ?? "—"],
        [q.get("count") === "3", "练三道这个要求传对了", q.get("count") ?? "—"],
      ];
    },
  },
  {
    name: "上场",
    say: "我半小时后要面星澜科技，把实时助手准备上",
    before: () =>
      page.evaluate(() => {
        window.__gr.tools.__dropOpp();
        window.__gr.tools.__addOpp();
      }),
    after: () => page.evaluate(() => window.__gr.tools.__dropOpp()),
    check: (r) => [
      [used(r, "arm_live"), "挑了 arm_live"],
      /* 认地址、不认 mode=live：实战助手拆出来单独一屏之后，那个切档参数没了，
         还照旧认它的话这条断言会永远红。 */
      [r.links.some((l) => l.startsWith("screen:/app/live")), "给了进实战助手那一屏的按钮", r.links.join(" ") || "没有"],
    ],
  },
  {
    name: "带路",
    say: "我想自己在编辑器里逐条看改写，去哪儿？",
    before: async () => {},
    check: (r) => [
      [used(r, "open_screen"), "挑了 open_screen"],
      [r.links.some((l) => l === "screen:/app/studio"), "指的是材料工作室", r.links.join(" ") || "没有"],
    ],
  },
  {
    name: "该他拍板时反问",
    say: "我该主攻 AI 产品还是游戏运营？你别替我定，给我两个选项让我点",
    before: async () => {},
    check: (r) => [
      [used(r, "ask_user"), "挑了 ask_user"],
      [!!r.ask && r.ask.options.length >= 2, "问题带着可点的选项", r.ask ? `${r.ask.options.length} 个` : "没有"],
    ],
  },
  {
    name: "不该动手时不动手",
    say: "面试前一天晚上该做什么？给我几条建议就行，别动我的数据",
    before: async () => {},
    check: (r) => [
      [
        !r.steps.some((s) => ["edit_resume", "set_profile", "log_round", "create_opportunity", "add_story"].includes(s.tool)),
        "没有乱改工作台",
        toolList(r),
      ],
      [r.text.length > 20, "正经答了话", `${r.text.length} 字`],
    ],
  },
];

const want = process.argv.slice(2);
const run = want.length ? CASES.filter((c) => want.includes(c.name)) : CASES;
for (const c of run) {
  console.log(`\n「${c.say}」`);
  await c.before();
  let r;
  try {
    r = await say(c.say);
  } catch (e) {
    ok(false, `${c.name}：这一轮跑崩了`, String(e).slice(0, 120));
    continue;
  }
  if (r.error) {
    ok(false, `${c.name}：模型这一轮报错`, JSON.stringify(r.error).slice(0, 120));
    continue;
  }
  console.log(`  调用：${toolList(r)}`);
  if (process.env.GR_VERBOSE) console.log(`  正文：${r.text.replace(/\n/g, " ").slice(0, 200)}`);
  for (const [cond, msg, extra] of await c.check(r)) ok(cond, msg, extra);
  if (c.after) await c.after();
}

await page.close();
if (ownBrowser) await browser.close();
else browser.disconnect();

console.log(
  fails.length ? `\n全链路验收不通过，${fails.length} 条：\n` + fails.map((f) => "  - " + f).join("\n") : "\n全链路验收通过。"
);
process.exit(fails.length ? 1 : 0);
