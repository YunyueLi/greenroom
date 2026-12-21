#!/usr/bin/env node
/* ============================================================================
   对话工具浏览器回归
   ----------------------------------------------------------------------------
   本脚本在隔离浏览器中直接调用应用工具，验证持久化结果、撤销行为、界面呈现和
   工具注册契约。模型调用需要账号凭据，因此不属于本脚本的验证范围。

   运行方式：先启动开发服务器（localhost:5347），再执行 node scripts/check-tools.mjs
   ============================================================================ */

import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const BASE = process.env.GR_BASE || "http://localhost:5347";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 优先连接已有的无头浏览器；CI 等环境中不存在时启动独立实例。 */
let browser;
let ownBrowser = false;
if (process.env.GR_ISOLATED_BROWSER !== "1") {
  try {
    browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
  } catch {
    browser = null;
  }
}
if (!browser) {
  const shell = process.env.GR_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await puppeteer.launch({ executablePath: shell, headless: "new" });
  ownBrowser = true;
}

const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
/* Auth 配置也被自动同步使用：只拦会话端点会让同步请求悬挂在虚构域名上，
   页面已经渲染却永远等不到 networkidle2。此测试不提供云同步库，明确返回服务不可用，
   让生产同步模块处理真实失败语义，不能用成功空数据冒充一次云端同步。 */
const TEST_AUTH_ORIGIN = "https://auth.check-tools.test";
const workspaceManifestPath = "/api/workspace/manifest";
const workspaceOtherPaths = new Set(["/api/workspace/pull", "/api/workspace/save", "/api/workspace/delete"]);
let interceptedManifest = false;
const interceptedWorkspaceWrites = new Set();
const unexpectedAuthRequests = [];
const fixtureHeaders = {
  "Access-Control-Allow-Origin": BASE,
  "Access-Control-Allow-Credentials": "true",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
await page.setRequestInterception(true);
page.on("request", (request) => {
  const url = new URL(request.url());
  if (url.origin !== TEST_AUTH_ORIGIN) {
    // Only the isolated Vite server may use the network. API fixtures below
    // handle hosted calls; a missing fixture must never reach another service.
    if (url.origin === new URL(BASE).origin || url.protocol === "data:" || url.protocol === "blob:") void request.continue();
    else void request.abort("blockedbyclient");
    return;
  }
  const knownPath = url.pathname === "/api/auth/get-session" || url.pathname === "/api/auth/factors" || url.pathname === workspaceManifestPath || workspaceOtherPaths.has(url.pathname);
  if (knownPath && request.method() === "OPTIONS") {
    void request.respond({ status: 204, headers: fixtureHeaders });
    return;
  }
  if (url.pathname === "/api/auth/factors" && request.method() === "GET") {
    void request.respond({
      status: 200,
      contentType: "application/json",
      headers: fixtureHeaders,
      body: JSON.stringify({
        userId: "check-tools-user",
        factors: [],
        passwordRequired: true,
      }),
    });
    return;
  }
  if (url.pathname === "/api/auth/get-session" && request.method() === "GET") {
    void request.respond({
      status: 200,
      contentType: "application/json",
      headers: fixtureHeaders,
      body: JSON.stringify({
        user: {
          id: "check-tools-user",
          email: "check-tools@invalid.example",
          twoFactorEnabled: false,
        },
        session: {
          token: "check-tools",
          expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
        },
      }),
    });
    return;
  }
  if (url.pathname === workspaceManifestPath && request.method() === "GET") {
    interceptedManifest = true;
    void request.respond({
      status: 503,
      headers: fixtureHeaders,
      contentType: "application/json",
      body: JSON.stringify({ error: "workspace_unavailable", message: "The isolated tool fixture has no workspace storage" }),
    });
    return;
  }
  if (workspaceOtherPaths.has(url.pathname)) {
    interceptedWorkspaceWrites.add(url.pathname);
    void request.respond({
      status: 503,
      headers: fixtureHeaders,
      contentType: "application/json",
      body: JSON.stringify({ error: "workspace_unavailable" }),
    });
    return;
  }
  unexpectedAuthRequests.push(`${request.method()} ${url.pathname}`);
  void request.abort("blockedbyclient");
});
const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};

/* 通过开发服务器的模块图加载应用内部工具，确保测试与界面使用同一模块实例。
   回归同时覆盖工具和应用壳，必须先在隔离浏览器中建立一条测试会话，再经过真实
   RequireAuth 进入 /app；不能依靠旧版的匿名工作区，也不能给生产代码加测试绕过。 */
/* 脚本会修改浏览器本地存储中的工作区数据。执行前保存完整快照，结束时原样恢复，
   避免覆盖同一浏览器配置中已有的简历、机会或账号偏好。 */
await page.goto(BASE + "/login", { waitUntil: "networkidle2" });
const testCloud = await page.evaluate(async () => (await import("/src/lib/auth.ts")).getCloud());
ok(
  testCloud?.url === "https://auth.check-tools.test",
  "浏览器回归只使用隔离 Auth 项目",
  testCloud?.url || "未配置",
);
const BACKUP = await page.evaluate(() => ({
  ws: localStorage.getItem("gr_workspace"),
  backend: localStorage.getItem("gr_backend"),
  chat: localStorage.getItem("gr_chat"),
  session: localStorage.getItem("gr_session"),
  owner: localStorage.getItem("gr_owner"),
}));
const TEST_SESSION = {
  access_token: "check-tools",
  user_id: "check-tools-user",
  email: "check-tools@invalid.example",
  expires_at: Math.floor(Date.now() / 1000) + 3600,
};
await page.evaluate((session) => {
  localStorage.setItem("gr_session", JSON.stringify(session));
  localStorage.setItem("gr_owner", JSON.stringify({ uid: session.user_id, hydrated: true }));
}, TEST_SESSION);
await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
ok(
  interceptedManifest && interceptedWorkspaceWrites.size === 0,
  "同步请求在浏览器内隔离，缺少云端目录不阻塞页面，也不触发意外写入",
);
/* 恢复快照前先提交工作区尚未执行的延迟写入，避免 300 毫秒定时器在快照恢复后
   再次覆盖 localStorage。 */
const restore = async () => {
  await page.evaluate(() => window.__gr?.tools?.__flush?.());
  await sleep(400);
  await page.evaluate((b) => {
    for (const [k, v] of [["gr_workspace", b.ws], ["gr_backend", b.backend], ["gr_chat", b.chat], ["gr_session", b.session], ["gr_owner", b.owner]]) {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    }
  }, BACKUP);
};
await sleep(1200);
ok(new URL(page.url()).pathname === "/app", "测试会话进入受保护工作区", page.url());
/* 仅从工具模块访问工作区。开发服务器会为热更新模块附加时间戳；分别导入工具和
   store 可能得到不同模块实例，导致写入与读取相互不可见。 */
const wire = () =>
  page.evaluate(async () => {
    try {
      const [tools, i18n] = await Promise.all([
        import("/src/lib/agent-tools.ts"),
        import("/src/i18n.tsx"),
      ]);
      window.__gr = { tools, tr: i18n.tr };
      window.__grJobHits = new Map();
      return tools.toolset().map((x) => x.def.name);
    } catch (e) {
      return { error: String(e) };
    }
  });
const wired = await wire();
if (wired.error) {
  console.error("拿不到工具模块：" + wired.error);
  process.exit(1);
}
console.log(`工具清单（${wired.length} 件）：${wired.join("、")}\n`);
/* 清理上次异常终止后可能残留的测试机会，避免同名数据造成歧义。 */
await page.evaluate(() => window.__gr.tools.__dropOpp());

/* 第三个参数是对话 id。涉及简历数字的修改会据此核对用户原始表述；未提供时应
   按缺少依据处理。第四个参数用于双语结果回归。 */
let toolCallSequence = 0;
const call = (name, args, threadId = "", lang = "zh", msgId = "") =>
  page.evaluate(
    async (n, a, th, activeLang, executionId, assistantId) => {
      const t = window.__gr.tools.toolByName(n);
      if (!t) return { error: "没有这件工具：" + n };
      const ctl = new AbortController();
      const previousLang = localStorage.getItem("gr_lang");
      localStorage.setItem("gr_lang", activeLang);
      try {
        let prepared = false;
        const trace = window.__grToolTrace = [];
        const out = await t.run(a, {
          signal: ctl.signal,
          t: (k, vars) => window.__gr.tr(activeLang, k, vars),
          threadId: th,
          msgId: assistantId,
          executionId,
          attempt: 1,
          userOperationId: executionId,
          prepareWrite: async () => { prepared = true; trace.push("prepare"); },
          commit: (effect) => {
            if ((t.writes || t.effect === "write") && !prepared) throw new Error("unprepared write");
            trace.push("commit");
            return effect();
          },
          jobHit: (id, url) => window.__grJobHits.get(id) || (url ? window.__grJobHits.get(`url:${url}`) : undefined),
        });
        for (const hit of out.jobHits ?? []) {
          window.__grJobHits.set(hit.id, hit);
          if (hit.url) window.__grJobHits.set(`url:${hit.url}`, hit);
        }
        return {
          content: out.content,
          detail: out.detail,
          trace,
          undo: out.undo ?? null,
          link: out.link ?? null,
          ask: out.ask ?? null,
          plan: out.plan ?? null,
          missed: out.missed ?? false,
          diff: out.diff ?? null,
          why: out.why ?? null,
        };
      } catch (e) {
        return { error: String(e) };
      } finally {
        if (previousLang === null) localStorage.removeItem("gr_lang");
        else localStorage.setItem("gr_lang", previousLang);
      }
    },
    name,
    args,
    threadId,
    lang,
    `check-tools:${++toolCallSequence}`,
    msgId,
  );
const undo = (u) => page.evaluate((x) => window.__gr.tools.undoStep(x), u);
const resume = () => page.evaluate(() => window.__gr.tools.__resumeText());
const profile = () => page.evaluate(() => window.__gr.tools.__ws().profile ?? {});
const setResume = (text) => page.evaluate((x) => window.__gr.tools.__setResume(x), text);
/* 整页跳转前把攒着的那次落盘冲掉——不冲的话刚建的机会重载回来就没了，
   避免已删除的机会在重新加载后恢复。 */
const flush = () => page.evaluate(() => window.__gr.tools.__flush());

/* ---- 简历原文的读与改 ---------------------------------------------------------- */
console.log("简历原文的读与改");
const SAMPLE = ["林一帆", "产品经理｜星澜科技", "", "- 带过一条推荐策略线，把点击率做上去了", "- 负责过一次版本上线"].join("\n");
await setResume(SAMPLE);

let r = await call("read_resume", {});
ok(!r.error && r.content.includes("推荐策略线"), "read_resume 拿到原文", r.detail);

r = await call("read_resume", { find: "版本上线" });
ok(!r.error && r.content.includes("版本上线") && /匹配|找到/.test(r.content), "read_resume 按关键词只取相关段落", r.detail);

r = await call("read_resume", { find: "不存在的东西" });
ok(!r.error && r.content.includes("没有"), "read_resume 未命中时如实说明，不臆造内容", r.detail);

r = await call("read_resume", {});
ok(/完整简历|完整读取/.test(r.content), "完整读取时明确说明范围", r.detail);
ok(!/只读取前|未完整读取/.test(r.content), "短简历不误报截断");

/* 截断必须说出来。默默切掉后面的字，模型会拿手里这半份当成全份，
   于是「简历里没写实习经历」——那段其实在第一万三千字。 */
{
  const LONG = SAMPLE + "\n" + "这是一段用于达到截断阈值的简历正文。".repeat(1000);
  await setResume(LONG);
  r = await call("read_resume", {});
  ok(!r.error && /只读取前 12000 个字符/.test(r.content), "超长时明确说明本次读取范围", r.detail);
  ok(/剩余 [0-9]+ 个字符尚未查看/.test(r.content), "明确说明尚未读取的范围");
  ok(/请勿据此判断/.test(r.content), "明确禁止依据局部内容作完整性判断");
  ok(/关键词/.test(r.content), "提供继续定位后文的可行方法");
  ok(/未完整读取/.test(r.detail || ""), "步骤摘要明确标示为部分读取", r.detail);
  ok(r.content.length < LONG.length, "正文真的截住了，不是嘴上说截", `${r.content.length} / ${LONG.length}`);
  await setResume(SAMPLE);
}

/* 不带数字的改写照常走：一段话换一段话，不需要他的原话依据 */
r = await call("edit_resume", { old_text: "把点击率做上去了", new_text: "把点击率做起来了", why: "换个说法" });
let after = await resume();
ok(!r.error && after.includes("把点击率做起来了") && after.includes("林一帆"), "edit_resume 只替换那一处，别处不动", r.detail);
ok(!!r.undo, "edit_resume 带撤销数据");
ok(!!r.diff && r.diff.before === "把点击率做上去了" && r.diff.after === "把点击率做起来了", "改前改后两行都带回来了");
ok(r.why === "换个说法" && !(r.detail || "").includes("换个说法"), "理由跟事实分开走，不混进结果那一行", r.detail);
if (r.undo) {
  await undo(r.undo);
  ok((await resume()) === SAMPLE, "撤销把简历原样写回");
}

/* 撤销必须认“哪份文档的哪一版”，不能认“此刻打开的文档”。 */
r = await call("edit_resume", { old_text: "把点击率做上去了", new_text: "把点击率做起来了" });
const crossDocumentUndo = r.undo;
const branch = await page.evaluate(() => {
  const tools = window.__gr.tools;
  const base = tools.__resumeIdentity();
  const copy = tools.__createResumeSet("撤销隔离副本", true);
  return { baseId: base?.id, copyId: copy?.id, currentId: tools.__resumeIdentity()?.id };
});
const crossDocumentUndone = crossDocumentUndo ? await undo(crossDocumentUndo) : false;
const crossDocumentState = await page.evaluate(({ baseId, copyId }) => {
  const tools = window.__gr.tools;
  const ws = tools.__ws();
  return {
    baseText: ws.resumeSets?.find((item) => item.id === baseId)?.text,
    copyText: ws.resumeSets?.find((item) => item.id === copyId)?.text,
    currentId: tools.__resumeIdentity()?.id,
  };
}, branch);
ok(
  !!crossDocumentUndo?.setId && Number.isInteger(crossDocumentUndo?.expectedRevision),
  "简历撤销记录保存稳定文档身份与完成版次"
);
ok(
  crossDocumentUndone
    && crossDocumentState.baseText === SAMPLE
    && crossDocumentState.copyText?.includes("把点击率做起来了")
    && crossDocumentState.currentId === branch.copyId,
  "编辑 A、切换 B 后撤销只恢复 A，且不切走正在看的 B"
);
await page.evaluate(({ baseId, copyId }) => {
  const tools = window.__gr.tools;
  if (copyId) tools.__deleteResumeSet(copyId);
  if (baseId) tools.__switchResumeSet(baseId);
}, branch);

r = await call("edit_resume", { old_text: "把点击率做上去了", new_text: "把点击率做起来了" });
const staleUndo = r.undo;
await page.evaluate(() => {
  const tools = window.__gr.tools;
  tools.__setResume(tools.__resumeText() + "\n- 后续人工修改");
});
const staleRefused = staleUndo ? !(await undo(staleUndo)) : false;
ok(staleRefused && (await resume()).includes("后续人工修改"), "目标后来又修改时拒绝旧撤销，不覆盖新内容");
await setResume(SAMPLE);

const deletedTarget = await page.evaluate(() => {
  const tools = window.__gr.tools;
  const copy = tools.__createResumeSet("待删除副本", true);
  return copy?.id;
});
r = await call("edit_resume", { old_text: "把点击率做上去了", new_text: "把点击率做起来了" });
const deletedUndo = r.undo;
await page.evaluate((id) => id && window.__gr.tools.__deleteResumeSet(id), deletedTarget);
const deletedRefused = deletedUndo ? !(await undo(deletedUndo)) : false;
ok(deletedRefused && (await resume()) === SAMPLE, "目标文档已删除时拒绝撤销，不写入当前基础版");

/* ---- 改数字必须有他说过的原话 --------------------------------------------------
   首位用户碰到的那一处：助手自行把简历里的 2026 改成 2024，理由写「与实际一致」，
   而他从没提过这件事。 */
const th = await page.evaluate(() => window.__gr.tools.__newThread());
await page.evaluate((x) => window.__gr.tools.__say(x, "帮我把这份简历润色一下，读起来顺一点"), th);
r = await call("edit_resume", { old_text: "把点击率做上去了", new_text: "把点击率做到 12%", why: "换成有数字的说法" }, th);
after = await resume();
ok(!r.error && after === SAMPLE, "他没提过的数字，一个字都改不进去", r.detail);
ok(/未做修改/.test(r.content) && /12/.test(r.content), "明确指出缺少依据的具体数字", r.detail);
ok(r.missed === true, "这一步记成没做成，界面上不打勾");
ok(!!r.diff && r.diff.after.includes("12%"), "把它想改成什么摆出来给他看");
ok(!r.undo, "没改成就没有可撤销的东西");
ok(/问|确认/.test(r.content), "退回去的话里让它先问他一句");

/* 同样的替换，他自己提过这个数就放行 */
await page.evaluate((x) => window.__gr.tools.__say(x, "点击率那条写上做到 12% 吧，数是准的"), th);
r = await call("edit_resume", { old_text: "把点击率做上去了", new_text: "把点击率做到 12%", why: "他自己给的数" }, th);
after = await resume();
ok(!r.error && after.includes("12%"), "他提过之后就改得进去", r.detail);
if (r.undo) await undo(r.undo);
await setResume(SAMPLE);

/* 只改格式不动数值的，不该被拦：2023.05 和 2023 年 5 月是同一个日期 */
await setResume("在职时间 2023.05 至 2025.09");
r = await call("edit_resume", { old_text: "2023.05 至 2025.09", new_text: "2023 年 5 月至 2025 年 9 月" }, th);
ok(!r.error && (await resume()).includes("2023 年 5 月"), "只换日期写法、不动数值的，照常改", r.detail);
await setResume(SAMPLE);

/* 凭空多出一个数也要拦：这是「编数字」最常见的形状 */
r = await call("edit_resume", { old_text: "- 负责过一次版本上线", new_text: "- 负责过 3 次版本上线" }, th);
ok(!r.error && r.missed === true && (await resume()) === SAMPLE, "凭空多出来的数也拦住", r.detail);

r = await call("edit_resume", { old_text: "简历里根本没有这句", new_text: "x" });
ok(!r.error && /没有找到|未找到/.test(r.content), "原文未命中时不修改简历", r.detail);

r = await call("edit_resume", { old_text: "- 负责过", new_text: "x" });
ok(!r.error && !/失败/.test(r.content), "原句唯一时正常改", r.detail);
await setResume(SAMPLE);

/* 重复出现时必须拒绝，否则会改错地方 */
await setResume("同一句话\n同一句话");
r = await call("edit_resume", { old_text: "同一句话", new_text: "改过的" });
ok(!r.error && /出现了 2 次|重复/.test(r.content), "原句出现多次时拒绝，要求写长一点", r.detail);
await setResume(SAMPLE);

/* ---- 经历库：改与删 ------------------------------------------------------------
   经历库原来只有加，没有改和删。他说「那条经历的教训写得不对」，助手只能答一段文字，
   或者退一步重新抽一条——库里于是两条同名的经历。
   删这件事上「只有一条就是它」尤其不能干：认错了就是把他写好的经历删掉。 */
console.log("\n经历库：改与删");
const storyIds = () => page.evaluate(() => window.__gr.tools.__ws().stories.map((x) => x.id));
const storyOf = (id) => page.evaluate((x) => window.__gr.tools.__ws().stories.find((s) => s.id === x) ?? null, id);
const removedKeys = () => page.evaluate(() => Object.keys(window.__gr.tools.__ws().removed ?? {}));

const before0 = await storyIds();
r = await call("add_story", { title: "验收用经历", org: "星澜科技", period: "2024", facts: ["带过一条线", "复盘过两次"], tell_as: "从取舍讲" });
const mineIds = (await storyIds()).filter((x) => !before0.includes(x));
ok(mineIds.length === 1, "先添加一条测试经历", mineIds.join("、"));
const sid = mineIds[0];

r = await call("update_story", { name: "根本不存在的那条经历" });
ok(!r.error && r.missed === true && /无法确定|还没有|尚无/.test(r.content), "update_story 未能唯一匹配时不修改数据", r.detail);

const stamp0 = (await storyOf(sid))?.updatedAt ?? "";
/* 时间戳要能看出「这次改动动过它」，不能只看有没有：加进来那一刻就写了一个，
   光判非空的话，把改动里那句时间戳去掉也照样绿。隔一下再改，两个值才比得出先后。 */
await sleep(1100);
r = await call("update_story", { name: "验收用经历", tell_as: "从数字讲", period: "2024.03 - 2025.01" });
let cur = await storyOf(sid);
ok(!r.error && cur?.tellAs === "从数字讲" && cur?.period === "2024.03 - 2025.01", "update_story 只改给了的那几项", r.detail);
ok(cur?.title === "验收用经历" && cur?.facts?.length === 2, "没给的字段一个都没动");
ok(!!cur?.updatedAt && cur.updatedAt > stamp0, "改动把时间戳往后推了，同步时才判得出谁新", `${stamp0} → ${cur?.updatedAt}`);
ok(!!r.undo && r.undo.kind === "story-patch", "update_story 带撤销数据", r.undo?.kind ?? "无");
if (r.undo) {
  await undo(r.undo);
  cur = await storyOf(sid);
  ok(cur?.tellAs === "从取舍讲" && cur?.period === "2024", "撤销把改前那几个字段写回去", `${cur?.tellAs} / ${cur?.period}`);
}

r = await call("update_story", { name: "验收用经历" });
ok(!r.error && r.missed === true && /没有收到需要修改的字段/.test(r.content), "未提供字段时不修改经历", r.detail);

/* 示例经历改不了、删不了：他一有自己的经历，示例就整批让位，改动跟着消失 */
const sample = await page.evaluate(() => window.__gr.tools.__ws().stories.find((x) => x.sample)?.title ?? "");
if (sample) {
  r = await call("update_story", { name: sample, tell_as: "不该改得动" });
  ok(!r.error && r.missed === true && /示例/.test(r.content), "示例经历拒绝修改", r.detail);
  r = await call("remove_story", { name: sample });
  ok(!r.error && r.missed === true && /示例/.test(r.content), "示例经历拒绝删除", r.detail);
} else {
  console.log("  （这台上没有示例经历，跳过示例那两条）");
}

r = await call("remove_story", { name: "根本不存在的那条经历" });
ok(!r.error && r.missed === true, "remove_story 认不准就不删", r.detail);

r = await call("remove_story", { name: "验收用经历" });
ok(!r.error && !(await storyIds()).includes(sid), "remove_story 真的删掉了", r.detail);
/* 这一条是关键：经历在同步层按 id 取并集，光从列表里拿掉，下次同步另一台那份就带回来了 */
ok((await removedKeys()).includes("story:" + sid), "删除记号写进去了，同步不会把它带回来", (await removedKeys()).join("、"));
ok(!!r.undo && r.undo.kind === "story-del", "remove_story 带撤销数据", r.undo?.kind ?? "无");
if (r.undo) {
  await undo(r.undo);
  cur = await storyOf(sid);
  ok(!!cur && cur.title === "验收用经历" && cur.facts?.length === 2, "撤销把整条原样加回来", cur?.title ?? "没回来");
  ok(!(await removedKeys()).includes("story:" + sid), "加回来时那个删除记号撤掉了，不会被同步再删一次");
}
/* 清理测试数据：这条记录由脚本创建，不留在用户的经历库中。 */
await page.evaluate((x) => window.__gr.tools.__ws().stories.some((s) => s.id === x) && window.__gr.tools.toolByName("remove_story"), sid);
r = await call("remove_story", { name: "验收用经历" });
await flush();

/* ---- 读图 ----------------------------------------------------------------------
   真读一张图要联网、要花额度，所以这里只验「没有图时的行为」和「参数与注册表对得上」。
   真读那一路要登录，验收浏览器没有登录态，跑不了——同 check-agent。 */
console.log("\n读图");
r = await call("read_image", {});
ok(!r.error && r.missed === true, "这条对话里没有图时不硬跑", r.detail);
ok(/粘|回形针/.test(r.content), "并且说清了图怎么贴进来", r.detail);
const imgDef = wired.includes("read_image");
ok(imgDef, "读图这件工具在清单里");
/* 把关的那几条在服务端，从源码里读——开发服务器交出来的是编译后的模块，注释与
   类型都没了，在浏览器那侧查不到这些约束。 */
const wsrc = [
  readFileSync(join(ROOT, "worker", "src", "index.js"), "utf8"),
  readFileSync(join(ROOT, "worker", "src", "ai", "config.js"), "utf8"),
  readFileSync(join(ROOT, "worker", "src", "billing", "credits.js"), "utf8"),
].join("\n");
ok(/\/api\/vision/.test(wsrc), "服务端有读图那个端点");
ok(/data:image\\\//.test(wsrc), "服务端只收 data URL，不去取任意网址（那会给出访问内网的口子）");
ok(/read_image/.test(wsrc) && /CREDIT_COST/.test(wsrc), "读图在服务端的价目表里，扣费只发生在服务端");
ok(/DEFAULT_MODEL_VISION_INTL/.test(wsrc), "境外走另一个模型（境内那个只有阿里一家端点，守不住境外那条规矩）");
const vsrc = await page.evaluate(async () => (await fetch("/src/lib/vision.ts")).text());
ok(/IMAGE_MAX_BYTES/.test(vsrc), "客户端也有体积上限，不把两兆的图发出去再被拒");
const wkr = await page.evaluate(async () => (await fetch("/src/lib/agent-tools.ts")).text());
ok(!/writes:\s*true[\s\S]{0,200}read_image/.test(wkr), "读图不算改工作台的工具（它只读，不写）");

/* ---- 抽经历不许把库里已有的再存一遍 --------------------------------------------
   id 是从标题派生的，同一段经历再抽一次会拿到带后缀的新 id（xxx-2），照存就是把经历库
   翻倍，而他很难逐条比对出哪几条是重的。判据按标题加机构，不看 id。 */
console.log("\n抽经历的去重判据");
const dupCheck = await page.evaluate(async () => {
  const m = await import("/src/lib/stories.ts");
  const one = (title, org) => ({ id: "x", title, org, period: "", bestFor: [], facts: [], metrics: [], tellAs: "", avoid: "", traps: [] });
  const lib = [one("带过一条推荐策略线", "星澜科技"), one("组织质量复核", "")];
  return {
    same: m.knownStory(one("带过一条推荐策略线", "星澜科技"), lib),
    contained: m.knownStory(one("推荐策略线", "星澜科技"), lib),
    otherOrg: m.knownStory(one("带过一条推荐策略线", "远屿资本"), lib),
    noOrgExact: m.knownStory(one("组织质量复核", ""), lib),
    noOrgLoose: m.knownStory(one("质量复核", ""), lib),
    brandNew: m.knownStory(one("完全新的一段", "星澜科技"), lib),
    emptyTitle: m.knownStory(one("", "星澜科技"), lib),
  };
});
ok(dupCheck.same === true, "同标题同机构算已存在");
ok(dupCheck.contained === false, "标题包含关系不能自动合并不同项目，交回核对");
ok(dupCheck.otherOrg === false, "同名但换了机构是两段经历，不算重");
ok(dupCheck.noOrgExact === true, "都没写机构时标题全等算重");
ok(dupCheck.noOrgLoose === false, "都没写机构时不做模糊匹配，宽了会把两段并成一段");
ok(dupCheck.brandNew === false, "真是新的就不拦");
ok(dupCheck.emptyTitle === false, "没有标题的不参与判断");

/* ---- add_story：只强制标题 ------------------------------------------------------
   他讲了一段经历但一时说不出具体事实（「细节回头补」），原来整段会被丢掉，等于他说了
   产品没记；而经历库本来就允许信息不全，详情页上有补强入口。 */
console.log("\nadd_story 的必填与落盘字段");
const idsBefore = await page.evaluate(() => window.__gr.tools.__ws().stories.map((x) => x.id));
r = await call("add_story", { title: "只有标题的一段" });
const addedThin = (await page.evaluate(() => window.__gr.tools.__ws().stories.map((x) => x.id))).filter((x) => !idsBefore.includes(x));
ok(!r.error && addedThin.length === 1, "只给标题也记得进去", r.detail);
ok(/补/.test(r.content), "并且说清了还缺事实、去哪补", r.detail);
r = await call("add_story", {});
ok(!r.error && r.missed === true && /提供一个标题/.test(r.content), "缺少标题时不保存经历", r.detail);

r = await call("add_story", {
  title: "字段齐全的一段",
  org: "星澜科技",
  facts: ["一条事实"],
  best_for: ["跨部门协作", "复盘"],
  avoid: "别说成一个人做完的",
  risk: "数字拿不出来",
});
const full = await page.evaluate(() => window.__gr.tools.__ws().stories.find((x) => x.title === "字段齐全的一段") ?? null);
ok(!!full && full.bestFor?.length === 2, "best_for 真的落盘了", String(full?.bestFor));
ok(full?.avoid === "别说成一个人做完的", "avoid 真的落盘了", full?.avoid);
ok(full?.risk === "数字拿不出来", "risk 真的落盘了，详情页那一栏不再永远空着", full?.risk);
/* 清理测试数据。 */
for (const name of ["只有标题的一段", "字段齐全的一段"]) await call("remove_story", { name });
await flush();

/* ---- 个人资料 ------------------------------------------------------------------ */
console.log("\n个人资料");
const p0 = await profile();
r = await call("set_profile", { name: "林一帆", title: "AI 产品经理" });
const p1 = await profile();
ok(!r.error && p1.name === "林一帆" && p1.title === "AI 产品经理", "set_profile 真的改了", r.detail);
if (r.undo) {
  await undo(r.undo);
  const p2 = await profile();
  ok((p2.name ?? "") === (p0.name ?? "") && (p2.title ?? "") === (p0.title ?? ""), "撤销写回改前的资料");
}
r = await call("set_profile", {});
ok(!r.error && /至少提供/.test(r.content), "未提供字段时不修改个人资料", r.detail);

/* ---- 机会的创建、编辑、归档、删除与导出 ---------------------------------------- */
console.log("\n机会的完整工作流");
const FULL_POSTING = [
  "岗位职责：负责 AI 产品策略、路线规划和跨团队落地，持续跟踪用户反馈并推动版本迭代。",
  "任职要求：三年以上产品经验，能够与研发、设计和数据团队协作，并对业务结果负责。",
  "工作地点：北京。学历要求：本科及以上，能够独立完成用户研究、需求分析与产品方案设计。",
  "团队协作：与工程师和设计师共同推进功能上线，整理实验结果并持续改进用户体验。",
].join("\n");

/* 机会导入现在要等“抽取 + 匹配判断”完整结束后才返回成功。浏览器回归给这两步
   可核验的本地响应，不联系模型服务，也不再把“后台稍后可能失败”当成成功。 */
await page.evaluate(() => {
  window.__grNetworkFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
    if (url.includes("/api/gen")) {
      const request = JSON.parse(String(init?.body || "{}"));
      const result = request.task === "jd.extract"
        ? {
            company: "测试公司",
            role: "AI 产品经理",
            location: "上海",
            remote: "",
            comp: "",
            team: "",
            tags: ["AI 产品"],
            requirements: [{ requirement: "三年以上产品经验", weight: "must" }],
          }
        : {
            fit: 78,
            fitFactors: [{ label: "产品经验", score: 78, note: "材料中有相关经历" }],
            requirements: [{ requirement: "三年以上产品经验", weight: "must", status: "partial", evidence: "有相关产品经历" }],
            risk: { level: "medium", label: "需要补充业务结果" },
            nextAction: { label: "补充量化结果", verb: "完善材料" },
          };
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return window.__grNetworkFetch(input, init);
  };
});

/* 搜索结果只需传编号；工具必须使用保存的全文，不能用列表摘要代替。 */
await page.evaluate((posting) => {
  const hit = {
    id: "test-search-role-1",
    source: "board",
    sourceLabel: "测试招聘源",
    company: "云岫科技",
    role: "AI 产品负责人",
    location: "上海",
    comp: "45-60 万元",
    url: "https://jobs.example.test/ai-product",
    tags: [],
    snippet: "列表摘要，不得作为职位描述保存。",
    jd: posting,
    lang: "zh",
  };
  window.__grJobHits.set(hit.id, hit);
  window.__grJobHits.set(`url:${hit.url}`, hit);
}, FULL_POSTING);
r = await call("create_opportunity", { search_result_id: "test-search-role-1" });
let searchCreated = await page.evaluate(() =>
  window.__gr.tools.__ws().opportunities.find((o) => o.company === "云岫科技") ?? null
);
ok(!r.error && !!searchCreated, "按搜索结果编号直接保存机会", r.error || r.detail);
ok(searchCreated?.jd === FULL_POSTING && !searchCreated?.jd.includes("列表摘要"), "保存完整职位描述，不使用搜索摘要");
ok(searchCreated?.url === "https://jobs.example.test/ai-product", "岗位链接随搜索结果一并保存");
ok(!!r.undo, "按搜索结果创建的机会支持撤销");
if (r.undo) await undo(r.undo);

/* 动态岗位链接先读取公开招聘接口，再抽取身份。分别模拟这两个边界，验证
   链接、公司、标题、地点和正文一起落盘，并且工具结果给出可核验的读取字数。 */
const MOKA_URL = "https://app.mokahr.com/apply/moonshot/148506#/job/86ff8c7f-6ce7-4580-b014-4267cafb20da";
const MOKA_INPUT_WITHOUT_SCHEME = MOKA_URL.replace(/^https:\/\//, "");
const MOKA_OTHER_URL = "https://app.mokahr.com/apply/moonshot/148506#/job/5a9f34bc-7bad-4166-b256-b9b78cd3239e";
const OTHER_POSTING = `${FULL_POSTING}\n岗位方向：Kimi Web 产品体验与 AI Agent 工作流。`;
await page.evaluate(({ posting, otherPosting }) => {
  window.__grOriginalFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
    const request = JSON.parse(String(init?.body || "{}"));
    if (new URL(url).pathname === "/api/job-link") {
      window.__grToolTrace?.push("read");
      const source = new URL(url).searchParams.get("url");
      if (!source) throw new Error("Missing complete source URL");
      const other = source.includes("5a9f34bc-7bad-4166-b256-b9b78cd3239e");
      return Promise.resolve(new Response(JSON.stringify({
        jd: other ? otherPosting : posting,
        company: "月之暗面",
        role: other ? "AI 产品经理（Kimi Web 体验方向）" : "AI Operations Builder",
        location: other ? "北京市 · 海淀区" : "北京",
        url: source,
      }), { status: 200, headers: { "content-type": "application/json" } }));
    }
    if (new URL(url).pathname === "/api/gen" && request.task === "jd.extract" && request.input?.head?.includes("app.mokahr.com")) {
      const other = request.input.jd === otherPosting;
      return Promise.resolve(new Response(JSON.stringify({
        company: "月之暗面",
        role: other ? "AI 产品经理（Kimi Web 体验方向）" : "AI Operations Builder",
        location: other ? "北京市 · 海淀区" : "北京",
        requirements: [{ requirement: "三年以上产品经验", weight: "must" }],
      }), { status: 200, headers: { "content-type": "application/json" } }));
    }
    return window.__grOriginalFetch(input, init);
  };
}, { posting: FULL_POSTING, otherPosting: OTHER_POSTING });
r = await call("create_opportunity", { url: MOKA_INPUT_WITHOUT_SCHEME });
ok(r.trace?.indexOf("read") >= 0 && r.trace.indexOf("prepare") > r.trace.indexOf("read")
  && r.trace.indexOf("commit") > r.trace.indexOf("prepare"), "完整正文读取成功后才准备并提交写入", JSON.stringify(r.trace));
const mokaCreated = await page.evaluate(() =>
  window.__gr.tools.__ws().opportunities.find((o) => o.role === "AI Operations Builder") ?? null
);
ok(!r.error && !!mokaCreated, "Moka 动态岗位链接可直接创建完整机会", r.error || r.detail);
ok(mokaCreated?.company === "月之暗面" && mokaCreated?.location === "北京", "链接读取结果补齐公司、标题和地点");
ok(mokaCreated?.jd === FULL_POSTING && mokaCreated?.url === MOKA_URL, "缺 https:// 也能读取，保存时补成完整链接");
ok(
  r.content?.includes(`${FULL_POSTING.length} 字`) && r.detail?.includes(`${FULL_POSTING.length} 字`),
  "步骤结果给出真实读取字数",
  r.error || "",
);
const mokaCreateUndo = r.undo;

/* 同一 URL 再导入必须命中已有机会；另一个完整 URL 即使前一行写着旧岗位名，也必须
   先按页面返回的真实身份新建/更新，绝不能覆盖 AI Operations Builder。 */
const countBeforeSameImport = await page.evaluate(() => window.__gr.tools.__ws().opportunities.length);
r = await call("create_opportunity", { url: MOKA_URL });
const countAfterSameImport = await page.evaluate(() => window.__gr.tools.__ws().opportunities.length);
ok(countAfterSameImport === countBeforeSameImport && r.link?.id === mokaCreated?.id, "同一完整 URL 再导入时原位命中，不创建重复机会", r.detail);

const countBeforeOtherImport = countAfterSameImport;
r = await call("create_opportunity", {
  url: MOKA_OTHER_URL,
  company: "Moonshot（月之暗面）",
  role: "AI Operations Builder",
});
const otherCreateUndo = r.undo;
const importedPair = await page.evaluate(() => ({
  all: window.__gr.tools.__ws().opportunities.length,
  operations: window.__gr.tools.__ws().opportunities.find((o) => o.role === "AI Operations Builder") ?? null,
  web: window.__gr.tools.__ws().opportunities.find((o) => o.role === "AI 产品经理（Kimi Web 体验方向）") ?? null,
}));
ok(importedPair.all === countBeforeOtherImport + 1 && !!importedPair.web, "另一个完整 URL 覆盖随链接传入的旧标题，按页面真实岗位身份导入");
ok(importedPair.operations?.url === MOKA_URL && importedPair.operations?.jd === FULL_POSTING, "不同 URL 不会覆盖相邻旧标题对应的机会");
ok(importedPair.web?.url === MOKA_OTHER_URL && importedPair.web?.jd === OTHER_POSTING, "新岗位保留自己的完整 hash URL 与正文");

const countBeforeOtherRepeat = importedPair.all;
r = await call("create_opportunity", { url: MOKA_OTHER_URL });
const countAfterOtherRepeat = await page.evaluate(() => window.__gr.tools.__ws().opportunities.length);
ok(countAfterOtherRepeat === countBeforeOtherRepeat && r.link?.id === importedPair.web?.id, "新岗位重复导入同样原位命中");

const labels = await page.evaluate(({ id, url }) => {
  const tr = (k, vars) => window.__gr.tr("zh", k, vars);
  return {
    update: window.__gr.tools.toolByName("update_opportunity").label({ name: id }, tr),
    imported: window.__gr.tools.toolByName("create_opportunity").label({ url }, tr),
  };
}, { id: importedPair.web?.id, url: MOKA_OTHER_URL });
ok(!labels.update.includes(importedPair.web?.id || "opp-") && labels.update.includes("Kimi Web"), "更新步骤显示公司岗位，不暴露内部机会 ID", labels.update);
ok(labels.imported === "导入了岗位链接", "URL 工作流使用稳定的用户语言动作名", labels.imported);

if (otherCreateUndo) await undo(otherCreateUndo);
if (mokaCreateUndo) await undo(mokaCreateUndo);

/* 截图中的真实状态是「机会已存在、只有链接、缺 JD」。更新工具应原位补全，不能
   新建一条重复机会。先造出旧记录并单独补链接，再只用名称触发自动刷新。 */
const legacyCreate = await call("create_opportunity", { company: "Moonshot 旧记录", role: "AI Operations Builder" });
const legacyId = legacyCreate.link?.id;
const legacyLink = await call("update_opportunity", { name: legacyId, url: MOKA_URL });
const beforeRefreshCount = await page.evaluate(() => window.__gr.tools.__ws().opportunities.length);
r = await call("update_opportunity", { name: legacyId });
const refreshedLegacy = await page.evaluate((id) =>
  window.__gr.tools.__ws().opportunities.find((o) => o.id === id) ?? null
, legacyId);
const afterRefreshCount = await page.evaluate(() => window.__gr.tools.__ws().opportunities.length);
ok(!r.error && refreshedLegacy?.jd === FULL_POSTING, "已存在的缺失 JD 机会可从保存链接原位补全", r.detail);
ok(afterRefreshCount === beforeRefreshCount && refreshedLegacy?.id === legacyId, "补全不会新建重复机会");
ok(
  r.content?.includes(`${FULL_POSTING.length} 字`) && r.detail?.includes(`${FULL_POSTING.length} 字`),
  "原位补全结果给出真实读取字数",
);
if (r.undo) await undo(r.undo);
if (legacyLink.undo) await undo(legacyLink.undo);
if (legacyCreate.undo) await undo(legacyCreate.undo);

/* 抓取失败时不再把只有名称和链接的半成品写进管线，也不提供虚假的撤销操作。 */
await page.evaluate(() => {
  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
    if (new URL(url).pathname === "/api/job-link") {
      return Promise.resolve(new Response(JSON.stringify({ jd: "", role: "职位暂不可用" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }));
    }
    return window.__grOriginalFetch(input, init);
  };
});
const beforeUnreadable = await page.evaluate(() => window.__gr.tools.__ws().opportunities.length);
r = await call("create_opportunity", { company: "月之暗面", role: "读取失败测试", url: MOKA_URL });
const afterUnreadable = await page.evaluate(() => window.__gr.tools.__ws().opportunities.length);
ok(r.missed === true && afterUnreadable === beforeUnreadable, "岗位链接未读到完整原文时不保存半成品", r.detail);
ok(!r.undo && /没有保存半成品|没有保存或修改岗位/.test(r.content), "失败结果明确说明未保存且不显示撤销", r.content);
const failedLegacyCreate = await call("create_opportunity", { company: "Moonshot 失败旧记录", role: "KIMI产品设计师" });
const failedLegacyLink = await call("update_opportunity", { name: failedLegacyCreate.link?.id, url: MOKA_URL });
r = await call("update_opportunity", { name: failedLegacyCreate.link?.id });
const failedLegacy = await page.evaluate((id) =>
  window.__gr.tools.__ws().opportunities.find((o) => o.id === id) ?? null
, failedLegacyCreate.link?.id);
ok(r.missed === true && failedLegacy?.jd === "", "旧机会补全失败时保留原记录且不覆盖内容", r.detail);
ok(!r.undo && /保持不变|没有保存或修改岗位/.test(r.content), "旧机会抓取失败明确报告没有修改", r.content);
if (failedLegacyLink.undo) await undo(failedLegacyLink.undo);
if (failedLegacyCreate.undo) await undo(failedLegacyCreate.undo);
await page.evaluate(() => {
  window.fetch = window.__grOriginalFetch;
  delete window.__grOriginalFetch;
});

/* 分析失败只记录错误，不删除刚保存的公司、职位和原文。 */
await page.evaluate(() => {
  const originalFetch = window.fetch.bind(window);
  window.__grOriginalFetch = originalFetch;
  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
    if (url.includes("/api/gen")) {
      return Promise.resolve(new Response(JSON.stringify({ error: "controlled-test-failure" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      }));
    }
    return originalFetch(input, init);
  };
});
r = await call("create_opportunity", { company: "澄川科技", role: "产品经理", jd: FULL_POSTING });
const failedCreateUndo = r.undo;
let failedDraft = null;
for (let attempt = 0; attempt < 40; attempt++) {
  failedDraft = await page.evaluate(() =>
    window.__gr.tools.__ws().opportunities.find((o) => o.company === "澄川科技") ?? null
  );
  if (failedDraft && !failedDraft.generating) break;
  await sleep(100);
}
await page.evaluate(() => {
  if (window.__grOriginalFetch) window.fetch = window.__grOriginalFetch;
  delete window.__grOriginalFetch;
});
ok(!!failedDraft && failedDraft.jd === FULL_POSTING, "后台分析失败后仍保留用户输入");
ok(failedDraft?.generating === false && !!failedDraft?.genError, "失败状态可见，并可从原记录重试", failedDraft?.genError ?? "");
if (failedCreateUndo) await undo(failedCreateUndo);

/* 只有公司和职位名称时也应先保存，不强迫用户填写一段自由文本。 */
r = await call("create_opportunity", { company: "远岚科技", role: "产品策略经理" });
const createUndo = r.undo;
let coreOpp = await page.evaluate(() =>
  window.__gr.tools.__ws().opportunities.find((o) => o.company === "远岚科技") ?? null
);
ok(!r.error && !!coreOpp && coreOpp.jd === "", "仅凭公司名称和职位名称即可创建机会", r.detail);
ok(/职位描述/.test(r.content), "创建后说明如何补充职位描述");
ok(!!createUndo, "手动创建的机会支持撤销");

/* 一次更新多个字段；阶段变更必须同时写入时间线。 */
r = await call("update_opportunity", {
  name: "远岚科技",
  company: "远岚智能",
  role: "高级产品策略经理",
  location: "上海",
  compensation: "40-55 万元",
  note: "由校友内推",
  due_at: "2026-09-30",
  url: "https://jobs.example.test/strategy",
  portal_url: "https://jobs.example.test/application/123",
  next_action: "联系内推人确认团队信息",
  starred: true,
  stage: "screening",
});
coreOpp = await page.evaluate(() =>
  window.__gr.tools.__ws().opportunities.find((o) => o.company === "远岚智能") ?? null
);
ok(!r.error && coreOpp?.role === "高级产品策略经理" && coreOpp?.location === "上海", "公司、职位和地点一次更新成功", r.detail);
ok(coreOpp?.comp === "40-55 万元" && coreOpp?.note === "由校友内推" && coreOpp?.starred === true, "薪资、备注和重点状态写入正确");
ok(coreOpp?.dueAt?.startsWith("2026-09-30") && coreOpp?.nextAction?.due, "截止日期同时保留机器时间与展示文本");
ok(coreOpp?.stage === "screening" && coreOpp?.timeline?.length === 1, "阶段更新同步写入时间线");
ok(coreOpp?.url && coreOpp?.portalUrl, "岗位链接与申请进度链接分别保存");
ok(!!r.undo, "批量更新支持撤销");

await page.evaluate((oppId) => {
  window.__gr.tools.__ws().opportunities.find((o) => o.id === oppId).requirements = [
    { requirement: "Lead product strategy", weight: "must", status: "gap", evidence: "No direct example on the resume" },
  ];
}, coreOpp.id);
const englishOpportunity = await call("read_opportunity", { name: coreOpp.id }, "", "en");
ok(
  /Required \/ Evidence gap/.test(englishOpportunity.content) && !/\[(must|strong|nice)\s*\//.test(englishOpportunity.content),
  "英文详情使用面向用户的专业表述，不显示内部枚举值",
  englishOpportunity.content
);

if (r.undo) await undo(r.undo);
coreOpp = await page.evaluate(() =>
  window.__gr.tools.__ws().opportunities.find((o) => o.company === "远岚科技") ?? null
);
ok(coreOpp?.stage === "sourced" && coreOpp?.timeline?.length === 0 && coreOpp?.note === undefined, "撤销恢复全部字段和原时间线");

r = await call("update_opportunity", { name: "远岚科技", jd: "内容太短" });
coreOpp = await page.evaluate(() => window.__gr.tools.__ws().opportunities.find((o) => o.company === "远岚科技") ?? null);
ok(r.missed === true && coreOpp?.jd === "", "过短职位描述不会覆盖已保存内容", r.detail);

/* 分析失败时必须撤回本次修改，不能留下新 JD 配旧匹配结果的半成品。 */
await page.evaluate(() => {
  window.__grUpdateSuccessFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
    if (url.includes("/api/gen")) {
      return Promise.resolve(new Response(JSON.stringify({ error: "controlled-update-failure" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      }));
    }
    return window.__grUpdateSuccessFetch(input, init);
  };
});
r = await call("update_opportunity", { name: "远岚科技", jd: FULL_POSTING });
coreOpp = await page.evaluate(() => window.__gr.tools.__ws().opportunities.find((o) => o.company === "远岚科技") ?? null);
ok(r.missed === true && coreOpp?.jd === "", "职位分析失败时撤回本次职位描述修改", r.detail);
ok(coreOpp?.fit === 0 && coreOpp?.requirements?.[0]?.requirement === "Lead product strategy", "失败回滚同时恢复原匹配结果");
ok(!r.undo && /原有内容保持不变/.test(r.content), "失败结果不提供无效撤销，并明确说明原内容未变");
await page.evaluate(() => {
  window.fetch = window.__grUpdateSuccessFetch;
  delete window.__grUpdateSuccessFetch;
});

r = await call("update_opportunity", { name: "远岚科技", jd: FULL_POSTING });
coreOpp = await page.evaluate(() => window.__gr.tools.__ws().opportunities.find((o) => o.company === "远岚科技") ?? null);
ok(!r.error && coreOpp?.jd === FULL_POSTING && coreOpp?.matchedAt && coreOpp?.generating === false, "补充完整职位描述后等待分析完成再确认成功", r.detail);
ok(/完成.*分析/.test(r.content), "结果明确说明职位分析已经完成");
const beforeRematch = structuredClone(coreOpp);
await page.evaluate(() => {
  window.__grBeforeRematchFetch = window.fetch;
  window.fetch = async (input, init) => {
    const response = await window.__grBeforeRematchFetch(input, init);
    const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
    if (!url.includes("/api/gen") || JSON.parse(String(init?.body || "{}")).task === "jd.extract") return response;
    const body = await response.json();
    return new Response(JSON.stringify({ ...body, fit: 91, fitFactors: [{ label: "新匹配", score: 91, note: "新评估依据" }] }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
});
const rematched = await call("rematch_opportunity", { name: "远岚科技" });
const newMatch = await page.evaluate(() => window.__gr.tools.__ws().opportunities.find((o) => o.company === "远岚科技"));
ok(!rematched.error && newMatch?.jobMatch?.score === 91, "重判使用生产解析入口生成新的匹配事实");
if (rematched.undo) await undo(rematched.undo);
const undoneMatch = await page.evaluate(() => window.__gr.tools.__ws().opportunities.find((o) => o.company === "远岚科技"));
ok(JSON.stringify(undoneMatch?.jobMatch) === JSON.stringify(beforeRematch.jobMatch)
  && JSON.stringify(undoneMatch?.fitFactors) === JSON.stringify(beforeRematch.fitFactors)
  && undoneMatch?.fit === beforeRematch.fit && undoneMatch?.matchedAt === beforeRematch.matchedAt,
  "撤销重判同时还原分数、解释、简历成品身份和评估时间");
await page.evaluate(() => { window.fetch = window.__grBeforeRematchFetch; delete window.__grBeforeRematchFetch; });
if (r.undo) await undo(r.undo);
coreOpp = await page.evaluate(() => window.__gr.tools.__ws().opportunities.find((o) => o.company === "远岚科技") ?? null);
ok(coreOpp?.jd === "" && coreOpp?.fit === 0 && coreOpp?.requirements?.[0]?.requirement === "Lead product strategy", "撤销同时恢复职位描述与分析结果");

await page.evaluate(() => {
  window.fetch = window.__grNetworkFetch;
  delete window.__grNetworkFetch;
});

r = await call("archive_opportunity", { name: "远岚科技" });
coreOpp = await page.evaluate(() => window.__gr.tools.__ws().opportunities.find((o) => o.company === "远岚科技") ?? null);
ok(!r.error && coreOpp?.stage === "closed" && coreOpp?.prevStage === "sourced", "归档保留归档前阶段", r.detail);
ok(!!r.undo, "归档支持撤销");
if (r.undo) await undo(r.undo);

/* 导出的是完整简历，只应用已采纳的改写。 */
const EXPORT_RESUME = [
  "林一帆",
  "lin@example.com　上海",
  "",
  "工作经历",
  "星澜科技｜产品经理｜2023.01 - 2026.08",
  "- 负责产品路线规划",
  "- 协调研发与设计团队",
  "- 推动版本上线",
].join("\n");
await setResume(EXPORT_RESUME);
const exportOppId = coreOpp.id;
await page.evaluate((oppId) => {
  const sourceSetId = window.__gr.tools.__resumeIdentity()?.id;
  window.__gr.tools.__restoreTailored(oppId, {
    summary: "面向 AI 产品方向的产品经理",
    summaryWhy: "匹配目标职位",
    bullets: [
      { from: "负责产品路线规划", to: "主导 AI 产品路线规划", why: "强化方向", requirement: "路线规划" },
      { from: "协调研发与设计团队", to: "统筹跨职能团队", why: "强调协作", requirement: "协作" },
      { from: "推动版本上线", to: "推动多个关键版本上线", why: "补充表达", requirement: "交付" },
    ],
    cannotCover: [],
    decisions: { 0: true, 1: false, "-1": false },
    at: new Date().toISOString(),
  }, sourceSetId);
  const originalCreate = URL.createObjectURL.bind(URL);
  const originalClick = HTMLAnchorElement.prototype.click;
  window.__grDownload = { originalCreate, originalClick, blob: null, name: "" };
  URL.createObjectURL = (blob) => {
    window.__grDownload.blob = blob;
    return originalCreate(blob);
  };
  HTMLAnchorElement.prototype.click = function () {
    window.__grDownload.name = this.download;
  };
}, exportOppId);
r = await call("export_document", { which: "tailored", name: "远岚科技", format: "txt" });
const downloaded = await page.evaluate(async () => ({
  name: window.__grDownload?.name ?? "",
  text: window.__grDownload?.blob ? await window.__grDownload.blob.text() : "",
}));
await page.evaluate(() => {
  if (!window.__grDownload) return;
  URL.createObjectURL = window.__grDownload.originalCreate;
  HTMLAnchorElement.prototype.click = window.__grDownload.originalClick;
  delete window.__grDownload;
});
ok(!r.error && downloaded.name.endsWith(".txt"), "定制简历可以导出为文本文件", r.detail);
ok(downloaded.text.includes("林一帆") && downloaded.text.includes("工作经历"), "导出文件包含完整简历结构");
ok(downloaded.text.includes("主导 AI 产品路线规划") && !downloaded.text.includes("负责产品路线规划"), "已采纳的改写进入导出文件");
ok(downloaded.text.includes("协调研发与设计团队") && !downloaded.text.includes("统筹跨职能团队"), "已否决的改写保留原文");
ok(downloaded.text.includes("推动版本上线") && !downloaded.text.includes("推动多个关键版本上线"), "待定改写不进入导出文件");

r = await call("delete_opportunity", { name: "远岚科技" });
coreOpp = await page.evaluate(() => window.__gr.tools.__ws().opportunities.find((o) => o.company === "远岚科技") ?? null);
ok(!r.error && coreOpp === null, "明确删除后机会从工作台移除", r.detail);
ok(!!r.undo, "删除支持撤销");
if (r.undo) await undo(r.undo);
coreOpp = await page.evaluate(() => window.__gr.tools.__ws().opportunities.find((o) => o.company === "远岚科技") ?? null);
ok(!!coreOpp, "撤销删除后完整机会恢复");
if (createUndo) await undo(createUndo);
await setResume(SAMPLE);

/* ---- 面试准备、复盘、重算匹配 --------------------------------------------------
   这几件要么调模型（没密钥就调不了），要么依赖工作台里有真机会。所以这里只验
   「对不准机会时的表现」和「参数不全时的表现」——这两条恰恰是最容易写错的：
   认错一条机会，改动就落在错的那条上。真正跑通模型那一路留给他本人配好密钥后试。 */
console.log("\n面试准备、复盘、重算匹配（不需要模型的那部分）");

for (const name of ["draft_script", "strengthen_story", "log_round", "rematch_opportunity"]) {
  const out = await call(name, { name: "这家公司根本不存在", round: "二面", title: "问了系统设计" });
  ok(!out.error && /无法确定|还没有|尚无|是空的/.test(out.content), `${name} 未能唯一匹配时不擅自选择，并返回候选项`, out.detail);
}

const noArg = await call("log_round", { name: "不存在", round: "", title: "" });
ok(!noArg.error, "log_round 参数不全时不抛异常", noArg.detail);

/* 有真机会时，记一场面试要真的落进去并且能撤销 */
const made = await page.evaluate(async () => {
  const T = window.__gr.tools;
  const w = T.__ws();
  const before = w.opportunities.filter((o) => !o.sample).length;
  T.__addOpp();
  return { before, after: T.__ws().opportunities.filter((o) => !o.sample).length };
});
ok(made.after === made.before + 1, "测试用机会建好了", `${made.before} → ${made.after}`);

let lg = await call("log_round", { name: "星澜科技", round: "二面", title: "问了推荐系统的取舍", points: ["问了冷启动", "问了指标怎么定"] });
const rounds = () =>
  page.evaluate(() => {
    const o = window.__gr.tools.__ws().opportunities.find((x) => x.company === "星澜科技");
    return o ? { count: o.rounds.length, stage: o.stage, timeline: o.timeline.length } : null;
  });
let roundState = await rounds();
ok(!lg.error && roundState?.count === 1, "log_round 真的记进了那条机会", lg.detail);
ok(roundState?.stage === "interviewing" && roundState?.timeline === 1, "记录面试复盘后阶段推进到面试中，并写入时间线");
ok(!!lg.undo, "log_round 带撤销数据");
ok(lg.link?.kind === "opp" && lg.link?.tab === "debrief", "复盘产物直达作战室的复盘分区");
if (lg.undo) {
  await undo(lg.undo);
  roundState = await rounds();
  ok(roundState?.count === 0, "撤销把这一场删掉");
  ok(roundState?.stage === "sourced" && roundState?.timeline === 0, "撤销同时恢复原阶段和时间线");
}
await page.evaluate(() => window.__gr.tools.__dropOpp());

/* ---- 反问、计划、跳转 ----------------------------------------------------------
   这三件不改工作台，但要真的落到消息上并渲染出来，所以既验返回值也验界面。 */
console.log("\n反问、计划、跳转");

let a = await call("ask_user", {
  question: "你主攻哪个方向？",
  options: [
    { label: "AI 产品", hint: "简历里最强的那条主菜" },
    { label: "游戏运营", hint: "履历更厚但往下兼容" },
  ],
});
ok(!a.error && !!a.ask && a.ask.options.length === 2, "ask_user 带出问题和选项", a.detail);
ok(!a.error && /作出选择前|不会继续/.test(a.content), "ask_user 明确等待用户选择", "");

const AGENT_SOURCE = readFileSync(join(ROOT, "app-v2", "src", "lib", "agent.ts"), "utf8");
ok(
  /awaitingInput:\s*!!(?:out|replayed|committed)\.ask/.test(AGENT_SOURCE),
  "反问工具的结果明确标记为等待用户输入",
);
// Exit the model loop, then settle through the shared parent completion path.
// check-agent-recovery-boundaries executes this path and checks no later calls run.
ok(/if\s*\(out\.awaitingInput\)\s*break turnLoop/.test(AGENT_SOURCE), "一旦需要用户选择，当前工具批次和后续模型轮次立即停止");

a = await call("ask_user", { question: "只有一个选项", options: [{ label: "唯一" }] });
ok(!a.error && /至少两个|参数不全/.test(a.content), "选项不足两个时拒绝", a.detail);

let pl = await call("plan", { steps: ["读简历", "对着岗位判一遍", "出一版定制稿"], done: [0] });
ok(!pl.error && pl.plan && pl.plan.steps.length === 3 && pl.plan.done.length === 1, "plan 带出步骤和进度", pl.detail);
pl = await call("plan", { steps: ["就一步"] });
ok(!pl.error && /至少需要两个/.test(pl.content), "单步操作不生成多步计划", pl.detail);

let os = await call("open_screen", { screen: "studio", why: "在这儿逐条采纳改写" });
ok(!os.error && os.link && os.link.kind === "screen" && os.link.id === "/app/studio", "open_screen 给出正确的路由", os.detail);
os = await call("open_screen", { screen: "updates", why: "粘贴邮件内容并更新进度" });
ok(
  !os.error && os.link?.id === "/app/pipeline?update=mail",
  "未安装浏览器助手时，仍可直达更新进度界面",
  os.link?.id ?? ""
);
os = await call("open_screen", { screen: "根本没这一屏" });
ok(!os.error && /无法打开|可用页面/.test(os.content), "页面名称无效时列出可用页面", os.detail);

const roleLookup = await call("read_role", { title: "产品经理" });
ok(
  !roleLookup.error && roleLookup.link?.kind === "screen" && String(roleLookup.link.id).startsWith("/app/atlas?q="),
  "岗位查询结果带有定位到岗位地图的入口",
  roleLookup.link?.id ?? ""
);

/* 下一轮上下文必须保留用户已经看得见的关键状态。 */
const history = await page.evaluate(async () => {
  const agent = await import("/src/lib/agent.ts");
  const at = "2026-08-24T10:00:00.000Z";
  const msgs = Array.from({ length: 32 }, (_, index) => ({
    id: `h${index}`,
    role: index % 2 === 0 ? "user" : "assistant",
    text: index === 0 ? "这是较早但仍应保留的目标" : `第 ${index + 1} 条消息`,
    at,
    ...(index === 2 ? { files: ["候选人简历.pdf", "岗位说明.txt"] } : {}),
    ...(index === 3
      ? {
          ask: {
            question: "你希望优先准备哪个方向？",
            options: [{ label: "AI 产品" }, { label: "增长产品" }],
            picked: "AI 产品",
          },
          plan: { steps: ["核对简历", "对照岗位", "整理面试要点"], done: [0, 1] },
        }
      : {}),
  }));
  return agent.__history(msgs, "none");
});
const historyText = history.map((m) => m.content).join("\n");
const historyState = history.filter(m => m.role === "user" && m.content.startsWith('{"conversation_checkpoint":'));
const authoredHistory = history.filter(m => !historyState.includes(m));
ok(authoredHistory.length === 32 && authoredHistory.every((m, index) =>
  m.role === (index % 2 === 0 ? "user" : "assistant") && m.content.startsWith(index === 0 ? "这是较早但仍应保留的目标" : `第 ${index + 1} 条消息`)),
  "32 条原始消息完整保留，独立应用上下文不算作新增聊天", String(authoredHistory.length));
ok(historyState.length === 1 && authoredHistory[3].content === "第 4 条消息",
  "问题选择与计划单独进入应用上下文，不混进助手原话");
ok(historyText.includes("较早但仍应保留的目标"), "较早的对话目标仍在上下文中");
ok(historyText.includes("候选人简历.pdf") && historyText.includes("岗位说明.txt"), "附件名称进入下一轮上下文");
ok(historyText.includes("你希望优先准备哪个方向") && historyText.includes("用户选择：AI 产品"), "问过的问题和已选答案进入上下文");
ok(historyText.includes("[已完成] 对照岗位") && historyText.includes("[待处理] 整理面试要点"), "计划内容与进度进入下一轮上下文");

/* ---- 练一场 / 上场 ------------------------------------------------------------
   这两件的最后一步只能他本人做，工具只排到进场为止。所以验两层：一是配置有没有
   照他说的收进地址栏（含乱给参数时的兜底、最多两项重点），二是那个地址进去之后
   界面认不认——地址栏带不动就等于没排。

   用的是自己建的那条机会，不是示例数据：工具只动他本人的机会，示例那几条按设计
   就找不到。测试必须使用用户数据，不能用只读示例内容代替。 */
console.log("\n模拟面试与实战助手的调度");

/* 创建测试数据，并取得一份确实包含该机会的工作台快照。
   为什么要快照：常驻那个无头浏览器是几个验收脚本共用的（走查时开着四十多个标签页），
   别人会往同一个 localStorage 的 gr_workspace 上写。下面几条断言要整页跳转去看界面
   认不认这个地址，而整页跳转会重新从 localStorage 读——测试数据因此可能在两次跳转之间被
   邻居盖掉。盖掉之后 store 回落到示例，断言报出来是「界面不认这个地址」「那条机会没
   选中」，而界面根本没拿到这条机会：一条假线索，照着它能查很久（这次就查了一轮）。
   所以每次整页跳转前把这份快照按回去，让断言只量产品，不量邻居。

   落盘是攒 300 毫秒写一次的，所以建完要先冲一次；冲完的快照还要验一眼——正好在那一刻
   被盖掉时，取到的是一份没有测试数据的工作台，恢复多少次都无效；这种情况应重新运行整套检查。 */
let mockOpp = null;
let WS_SNAPSHOT = null;
for (let attempt = 0; attempt < 3 && !WS_SNAPSHOT; attempt++) {
  await page.evaluate(() => window.__gr.tools.__dropOpp());
  mockOpp = await page.evaluate(() => {
    window.__gr.tools.__addOpp(true); // 带预测题
    const o = window.__gr.tools.__ws().opportunities.find((x) => x.company === "星澜科技");
    return { name: o.company, id: o.id, n: o.questions.length };
  });
  await flush();
  await sleep(400);
  const snap = await page.evaluate(() => localStorage.getItem("gr_workspace"));
  /* 用 id 认，不用条数认：条数对不上说明是别人的工作台，id 在才说明是我这份 */
  if (snap && snap.includes(mockOpp.id)) WS_SNAPSHOT = snap;
}
ok(!!mockOpp && mockOpp.n >= 5, "测试用机会带上了预测题", mockOpp ? `${mockOpp.n} 道` : "没建起来");
ok(!!WS_SNAPSHOT, "测试数据已写入，并取得可恢复的工作台快照");

/** 整页跳转，并确保载入后仍为刚才创建的测试数据。 */
const gotoWithFixture = async (path) => {
  /* 整页跳转会把 window.__gr 冲掉，每次都得重新接一次才用得上 __flush / __ws。 */
  await wire();
  /* 先冲掉当前页攒着的写入，否则它的定时器会在我写完之后又盖回来
     （和 restore() 那里同一个坑，见上面那段注释）。 */
  await page.evaluate(() => window.__gr?.tools?.__flush?.());
  if (WS_SNAPSHOT) await page.evaluate((snap) => localStorage.setItem("gr_workspace", snap), WS_SNAPSHOT);
  /* 语言也要按住。下面几条量的是中文界面上的字（「压力面」「语音模拟」「具体 / 表达」），
     而 i18n 认 gr_lang，没设的时候默认中文——本来没问题，问题在它还挂着一个 storage
     监听：别的标签页把 gr_lang 写成 en，这一页会当场跟着切成英文。共用这个浏览器的
     脚本里就有会切英文的（截图要英文版），于是那几条时红时绿，看着像界面回归。
     每次跳转前按成 zh，落地后再验一眼。 */
  await page.evaluate(() => localStorage.setItem("gr_lang", "zh"));
  await page.goto(BASE + path, { waitUntil: "networkidle2" });
  await sleep(900);
  /* 载入后再次确认测试数据仍在；若已丢失，应明确报告测试环境问题。 */
  await wire();
  return page.evaluate(
    (id) => (window.__gr?.tools?.__ws?.().opportunities ?? []).some((o) => o.id === id),
    mockOpp.id
  );
};

let mk = await call("start_mock", {
  name: mockOpp.name,
  persona: "stress",
  length: "quick",
  mode: "voice",
  focus: ["pressure", "specifics", "delivery"],
});
ok(
  !mk.error && mk.link?.kind === "screen" && String(mk.link.id).startsWith("/app/mock/room?"),
  "start_mock 给出进模拟面试间的地址",
  mk.detail
);
const mq = new URLSearchParams(String(mk.link?.id ?? "").split("?")[1] ?? "");
ok(mq.get("opp") === mockOpp.id, "排的是他说的那条机会", mq.get("opp") ?? "");
ok(mq.get("persona") === "stress" && mq.get("mode") === "voice", "风格和答题方式照他说的收进地址栏");
ok(mq.get("count") === "3", "quick 就是三道", mq.get("count") ?? "");
ok(mq.get("focus") === "specifics,delivery", "重点最多留两项，多给的截掉", mq.get("focus") ?? "");

mk = await call("start_mock", { name: mockOpp.name, persona: "invalid-persona", length: "" });
const mq2 = new URLSearchParams(String(mk.link?.id ?? "").split("?")[1] ?? "");
ok(
  mq2.get("persona") === "behavioral" && mq2.get("count") === String(Math.min(5, mockOpp.n)),
  "参数无效时使用文档约定的默认值",
  mk.detail
);

mk = await call("start_mock", { name: mockOpp.name, length: "full" });
ok(new URLSearchParams(String(mk.link?.id ?? "").split("?")[1] ?? "").get("count") === String(mockOpp.n), "full 就是全部题");

await page.evaluate((oppId) => window.__gr.tools.__addMockRound(oppId), mockOpp.id);
const mockResult = await call("read_mock_result", { name: mockOpp.name });
ok(!mockResult.error && /82/.test(mockResult.content), "read_mock_result 读取最近一场模拟面试的评分", mockResult.detail);
ok(/统计口径/.test(mockResult.content), "read_mock_result 返回完整复盘正文，而不只是标题");
ok(/2026年8月24日/.test(mockResult.content) && !/T10:00:00/.test(mockResult.content), "模拟复盘日期使用面向用户的本地化格式");
ok(String(mockResult.link?.id ?? "").includes(`opportunity/${mockOpp.id}?tab=debrief`), "模拟复盘入口直达对应机会的复盘页");

let lv = await call("arm_live", { name: mockOpp.name, round: "r2", source: "tab" });
const lq = new URLSearchParams(String(lv.link?.id ?? "").split("?")[1] ?? "");
/* 实战助手有自己的地址，不再是面试间里的一档。带不带 mode=live 都不算数了——
   落到 /app/live 才算，落到 /app/mock 就是把要上场的人送去了练习场。 */
ok(!lv.error && String(lv.link?.id ?? "").startsWith("/app/live?"), "arm_live 给出实战助手那一屏的地址", lv.detail);
ok(!lq.has("mode") && lq.get("round") === "r2" && lq.get("source") === "tab", "轮次和收音方式都带上；旧 mode 参数不再使用");
ok(/确认设置|所需权限|启动实时助手/.test(lv.content), "说清进入页面后仍需本人确认设置并启动实时助手");

lv = await call("arm_live", { name: mockOpp.name, round: "第八轮" });
ok(!!lv.missed && !lv.link && /无法识别|可选轮次/.test(lv.content), "轮次无效时明确拒绝，不静默使用默认轮次");

lv = await call("arm_live", { name: mockOpp.name, source: "耳机" });
ok(!!lv.missed && !lv.link && /无法识别|可选方式/.test(lv.content), "收音方式无效时明确拒绝，不静默忽略");

lv = await call("arm_live", { name: "这家公司根本不存在" });
ok(!lv.error && /无法确定|还没有|尚无/.test(lv.content) && !lv.link, "arm_live 未能唯一匹配时不擅自选择");

/* 地址栏真能把人带到配好的那一场 */
const roomFixture = await gotoWithFixture(
  `/app/mock/room?opp=${mockOpp.id}&persona=stress&mode=voice&count=3&focus=specifics,delivery`
);
ok(roomFixture, "进入模拟面试前，工作台中的测试数据仍然完整");
const ready = await page.evaluate(() => {
  const setup = document.querySelector(".mock-warm");
  if (!setup) return { 到了: false };
  const settings = [...setup.querySelectorAll(".mw-set")];
  const selected = (index) => settings[index]?.querySelector('[role="radio"][aria-checked="true"]')?.textContent?.trim() ?? "";
  return {
    到了: true,
    公司: setup.querySelector(".ls-opp.is-on strong")?.textContent?.trim() ?? "",
    风格: selected(0),
    小结: `${setup.querySelector(".mw-go-len")?.textContent ?? ""} / ${selected(1)}`,
    重点: [...setup.querySelectorAll(".mw-chip.is-on")].map((node) => node.textContent.trim()).join(" / "),
  };
});
ok(ready.到了, "地址栏预填统一设置页，等待一次明确开始操作");
ok(ready.公司 === mockOpp.name, "进去就是那家公司", ready.公司 ?? "");
ok(/压力/.test(ready.风格), "面试官风格照地址栏来", ready.风格 ?? "");
ok(/\b3\b/.test(ready.小结) && /语音|开口/.test(ready.小结), "题数和答题方式照地址栏来", ready.小结 ?? "");
ok(/具体|细节/.test(ready.重点) && /表达/.test(ready.重点), "这场盯哪两项也带过来了", ready.重点 ?? "");

/* 上场那一屏：这条机会阶段还停在「刚收进」，平时不在这张单子里；
   助手带过来时必须列出来并且选中，不然点进去等于什么都没配。 */
const liveFixture = await gotoWithFixture(`/app/live?opp=${mockOpp.id}&round=panel&source=tab`);
ok(liveFixture, "进入实战助手前，工作台中的测试数据仍然完整");
const armed = await page.evaluate(() => {
  const segs = [...document.querySelectorAll(".ls-round-options .seg-item")];
  return {
    实战模式: !!document.querySelector(".live-onair"),
    选中的: document.querySelector(".ls-opp.is-on .ls-opp-title > strong")?.textContent?.trim() ?? "",
    轮次序号: segs.findIndex((b) => b.getAttribute("aria-checked") === "true"),
    轮次名: segs.find((b) => b.getAttribute("aria-checked") === "true")?.textContent?.trim() ?? "",
    收音方式: document.querySelector(".ls-audio-opt.is-on .ls-audio-t")?.textContent?.trim() ?? "",
  };
});
ok(armed.实战模式, "这条地址进的是实战助手那一屏，不是练习场");
ok(armed.选中的 === mockOpp.name, "阶段还没推进的那条也列出来并选中了", armed.选中的 ?? "");
ok(armed.轮次序号 === 3, "轮次照地址栏选到第四挡", armed.轮次名 ?? "");
ok(/浏览器|标签页/.test(armed.收音方式), "收音方式照地址栏选中浏览器标签页", armed.收音方式 ?? "");

/* 换成没有预测题的那条。
   预测题 2026-08-21 起不在解析里一起出（点开那一栏时才跑），所以这里验的不再是
   「打回去让他自己判一遍」——那等于把活推回给用户。现在它自己先去出题：没密钥的
   环境里那一步会失败，所以断言落在「它真的去试了、失败了也说清楚，而不是给一个
   进不去的按钮」。 */
await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
await sleep(800);
await wire();
await page.evaluate(() => {
  window.__gr.tools.__dropOpp();
  window.__gr.tools.__addOpp(); // 这条只有招聘信息，没有预测题
});
mk = await call("start_mock", { name: "星澜科技" });
ok(!mk.error && !mk.link, "没有预测题时不给一个进不去的按钮", mk.detail);
ok(!mk.error && /面试题|预测题/.test(mk.content), "说明当前没有可用面试题", mk.detail);
ok(!mk.error && !/rematch/.test(mk.content), "不再把用户打回去调另一件工具", mk.detail);

/* 连职位描述都没有的记录：明确说明缺少原文，不发起无效模型请求。 */
await page.evaluate(() => {
  window.__gr.tools.__dropOpp();
  window.__gr.tools.__addOpp(false, ""); // 没有招聘信息原文
});
mk = await call("start_mock", { name: "星澜科技" });
ok(!mk.error && /职位描述/.test(mk.content) && !mk.link, "没有职位描述时明确说明前置条件", mk.detail);
await page.evaluate(() => window.__gr.tools.__dropOpp());

/* 按需出题成功时，start_mock 会先修改机会再给进场入口。这一路不能依赖真实账号或
   模型才能验：用本地响应替身返回一份合法题目，核对工具确实交出修改前快照，撤销后
   题目与调研都恢复为空。响应替身只活在这个页面，结束后立即还原。 */
await page.evaluate(() => {
  window.__gr.tools.__addOpp(false);
  window.__grOriginalFetch = window.fetch;
  localStorage.setItem("gr_session", JSON.stringify({ access_token: "check-tools", expires_at: Math.floor(Date.now() / 1000) + 3600 }));
  window.fetch = async (input) => {
    const url = String(input);
    if (url.includes("/api/gen")) {
      return new Response(JSON.stringify({
        questions: [{ q: "请介绍一个你推动落地的 AI 产品项目", why: "核对端到端推动能力", depth: "core", ready: false }],
        research: [{ title: "团队关注点", body: "关注从需求判断到上线复盘的完整过程。" }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({ balance: 100 }), { status: 200, headers: { "content-type": "application/json" } });
  };
});
mk = await call("start_mock", { name: "星澜科技", length: "quick" });
const prepared = await page.evaluate(() => {
  const opp = window.__gr.tools.__ws().opportunities.find((o) => o.company === "星澜科技");
  return { questions: opp?.questions.length ?? 0, research: opp?.research.length ?? 0 };
});
ok(!mk.error && prepared.questions === 1 && prepared.research === 1, "进入模拟面试前可按需生成题目与调研", `${prepared.questions} / ${prepared.research}`);
ok(mk.undo?.kind === "opp-patch", "按需生成的题目与调研支持撤销");
if (mk.undo) await undo(mk.undo);
const restoredPrep = await page.evaluate(() => {
  const opp = window.__gr.tools.__ws().opportunities.find((o) => o.company === "星澜科技");
  return { questions: opp?.questions.length ?? -1, research: opp?.research.length ?? -1 };
});
ok(restoredPrep.questions === 0 && restoredPrep.research === 0, "撤销后恢复生成前的机会数据", `${restoredPrep.questions} / ${restoredPrep.research}`);
await page.evaluate((session) => {
  window.fetch = window.__grOriginalFetch;
  delete window.__grOriginalFetch;
  localStorage.setItem("gr_session", JSON.stringify(session));
  window.__gr.tools.__dropOpp();
}, TEST_SESSION);
await flush();

/* 界面：把一条带 ask 和 plan 的消息放进线程，看渲染和点击 */
await page.evaluate(() => {
  localStorage.setItem("gr_ai", "1");
  localStorage.setItem(
    "gr_chat",
    JSON.stringify({
      v: 1,
      cur: "tk",
      threads: [
        {
          id: "tk",
          title: "验收",
          at: "2026-08-07T10:00:00.000Z",
          msgs: [
            { id: "u1", role: "user", text: "帮我看看简历", at: "2026-08-07T10:00:00.000Z" },
            {
              id: "a1",
              role: "assistant",
              text: "先把能做的做了。",
              at: "2026-08-07T10:00:01.000Z",
              plan: { steps: ["读简历", "判一遍", "出定制稿"], done: [0] },
              ask: { question: "你主攻哪个方向？", options: [{ label: "AI 产品", hint: "最强那条" }, { label: "游戏运营" }] },
              links: [{ kind: "screen", id: "/app/studio", label: "材料工作室", sub: "在这儿逐条采纳" }],
            },
          ],
        },
      ],
    })
  );
});
await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
await sleep(1500);
await wire(); // 刷新会把挂在 window 上的口子清掉
/* 持久化读取会主动清除上次未完成的 running 状态，所以要在页面模块已经载入后，
   通过对话存储的公开更新入口还原真实的“当前正在生成”状态。 */
await page.evaluate(async () => {
  const chat = await import("/src/data/chat.ts");
  chat.patchMsg("tk", "a1", { state: "running" });
});
await sleep(100);
const ui = await page.evaluate(() => ({
  计划步数: document.querySelectorAll(".chat-plan-step").length,
  打勾的: document.querySelectorAll(".chat-plan-step.is-done").length,
  问题: document.querySelector(".chat-ask-q")?.textContent ?? null,
  选项数: document.querySelectorAll(".chat-ask-opt").length,
  提示语: document.querySelector(".chat-ask-opt-h")?.textContent ?? null,
  跳转按钮: document.querySelector(".chat-link .chat-link-main")?.textContent ?? null,
  选项均禁用: [...document.querySelectorAll(".chat-ask-opt")].every((b) => b.disabled),
}));
ok(ui.计划步数 === 3 && ui.打勾的 === 1, "计划渲染出三步、一步打勾", `${ui.打勾的}/${ui.计划步数}`);
ok(ui.问题 === "你主攻哪个方向？" && ui.选项数 === 2, "反问渲染出问题和两个可点选项", ui.问题 ?? "");
ok(ui.提示语 === "最强那条", "选项的说明也显示出来", ui.提示语 ?? "");
ok(ui.跳转按钮 === "材料工作室", "跳转按钮显示出来", ui.跳转按钮 ?? "");
ok(ui.选项均禁用, "助手仍在生成时，反问选项不会提前接受点击");

/* 生成结束后才允许选择。走真实的消息收尾入口，确保组件收到同一份状态更新。 */
await page.evaluate(async () => {
  const chat = await import("/src/data/chat.ts");
  chat.endMsg("tk", "a1");
});
await sleep(100);
const enabled = await page.evaluate(() =>
  [...document.querySelectorAll(".chat-ask-opt")].every((b) => !b.disabled)
);
ok(enabled, "助手生成结束后，反问选项恢复为可选择状态");

/* 点一个选项：选择要固定住，并且把这句话当成他的回答发出去 */
await page.evaluate(() => document.querySelectorAll(".chat-ask-opt")[0].click());
await sleep(1200);
const picked = await page.evaluate(() => ({
  固定住了: !!document.querySelector(".chat-ask-opt.is-picked"),
  都禁用了: [...document.querySelectorAll(".chat-ask-opt")].every((b) => b.disabled),
  我方消息: [...document.querySelectorAll(".chat-turn.is-me .chat-me-text")].map((e) => e.textContent.trim()),
}));
ok(picked.固定住了 && picked.都禁用了, "点过之后选项固定住、不能再点");
ok(picked.我方消息.some((x) => x.includes("AI 产品")), "点的那句当成他的回答发了出去", picked.我方消息.join(" / "));

/* ---- 工具声明本身 --------------------------------------------------------------
   说明和参数表住在 prompts/tasks.json（那是话术，不能随公开的前端包发出去），
   客户端只留名字和执行。所以这一节把两边对起来看：注册表里缺一条，模型就根本
   不知道有这件工具——工具在，却永远不会被调用，而界面上一点异常都看不出来。 */
console.log("\n工具声明");
const REG = JSON.parse(readFileSync(join(ROOT, "prompts", "tasks.json"), "utf8"));
const names = await page.evaluate(() =>
  window.__gr.tools.toolset().map((x) => ({ name: x.def.name, writes: !!x.writes, effect: x.effect }))
);
const defs = names.map((x) => ({
  ...x,
  desc: REG.tools?.[x.name]?.description ?? "",
  params: REG.tools?.[x.name]?.parameters,
}));
/* 反过来那一半（注册表里有、前端已经删了的）不在这里查：toolset() 是按可用性筛过的，
   没连邮箱时读邮件那件工具本来就不在里面。源码级的双向对照在 check-prompts.mjs。 */
const unregistered = defs.filter((d) => !REG.tools?.[d.name]).map((d) => d.name);
ok(unregistered.length === 0, "每件工具在注册表里都有说明", unregistered.join("、"));
const noDesc = defs.filter((d) => d.desc.length < 30).map((d) => d.name);
ok(noDesc.length === 0, "每件工具都有说得清的描述", noDesc.join("、"));
const badParams = defs.filter((d) => !d.params || d.params.type !== "object" || !d.params.properties).map((d) => d.name);
ok(badParams.length === 0, "参数都是合法的 object 结构", badParams.join("、"));
const dupes = defs.map((d) => d.name).filter((n, i, a) => a.indexOf(n) !== i);
ok(dupes.length === 0, "没有重名的工具", dupes.join("、"));
ok(names.find((x) => x.name === "export_document")?.effect === "write", "文件下载按副作用串行并进入 at-most-once 栅栏");
ok(names.filter((x) => x.writes).every((x) => x.effect === "write"), "所有工作区写工具均声明为 write effect");

/* 搜索只维护系统搜索快照，不修改简历或机会。它仍是需要执行权保护的写工具，
   但不能给恢复检查点伪造业务撤销。直接调用生产工具证明其保存与拒写边界。 */
console.log("\n搜索检查点的写入边界");
const searchCheckpointCheck = await page.evaluate(async () => {
  const [store, search, sources] = await Promise.all([
    import("/src/data/store.ts"),
    import("/src/lib/job-search.ts"),
    import("/src/lib/job-sources.ts"),
  ]);
  const original = store.getWorkspace();
  const nativeFetch = window.fetch;
  let networkCalls = 0;
  window.fetch = async () => { networkCalls += 1; throw new Error("completed checkpoint must not call network"); };
  try {
    const artifactId = store.currentResumeArtifact(original)?.artifactId ?? null;
    const plan = search.compileJobSearchPlan(["Product Manager"], sources.INTL_SOURCE_IDS, { remoteOnly: false }, {}, true, artifactId);
    const execution = { ...search.createSearchExecution(plan, 1, []), status: "exhausted" };
    const prepare = () => {
      store.replaceWorkspace(original);
      store.saveJobSearchDraft(plan.queries, [], { plan, execution, receipts: [], sources: [], resumeArtifactId: artifactId });
      return JSON.stringify(store.getWorkspace().jobSearch);
    };
    const business = () => {
      const w = store.getWorkspace();
      return JSON.stringify([w.resumeSets, w.opportunities, w.profile, w.stories]);
    };
    const tool = window.__gr.tools.toolByName("search_jobs");
    let commits = 0;
    const invoke = (commit) => tool.run({ query: "Product Manager", lang: "all", region: "intl" }, {
      signal: new AbortController().signal,
      t: (k, vars) => window.__gr.tr("zh", k, vars),
      prepareWrite: async () => {},
      commit,
    });
    prepare();
    const beforeBusiness = business();
    const completed = await invoke((effect) => { commits += 1; return effect(); });
    const saved = store.getWorkspace().jobSearch;
    const successful = commits > 0 && saved?.plan?.id === plan.id && !saved?.draft
      && saved.resumeArtifactId === artifactId && business() === beforeBusiness && !completed.undo;
    const beforeRejected = prepare();
    let rejected = false;
    try { await invoke(() => { throw new DOMException("lost execution ownership", "AbortError"); }); }
    catch (error) { rejected = error.name === "AbortError"; }
    const rejectedUnchanged = rejected && JSON.stringify(store.getWorkspace().jobSearch) === beforeRejected;
    const beforeStale = prepare();
    let staleRejected = false;
    try {
      await invoke((effect) => {
        store.setResumeText("搜索过程中用户更新了简历正文，旧任务不得覆盖当前快照。", "replace", "zh");
        return effect();
      });
    } catch (error) { staleRejected = error.name === "AbortError"; }
    const staleUnchanged = staleRejected && JSON.stringify(store.getWorkspace().jobSearch) === beforeStale;
    return { successful, rejectedUnchanged, staleUnchanged, networkCalls, commits };
  } finally {
    window.fetch = nativeFetch;
    store.replaceWorkspace(original);
  }
});
ok(searchCheckpointCheck.successful && searchCheckpointCheck.networkCalls === 0,
  "搜索恢复经统一提交闸门更新系统快照，不修改业务材料或伪造撤销", JSON.stringify(searchCheckpointCheck));
ok(searchCheckpointCheck.rejectedUnchanged, "搜索失去执行权后保留原快照与草稿");
ok(searchCheckpointCheck.staleUnchanged, "搜索在提交前切换简历时拒绝旧身份写入，原快照与草稿不变");

/* 2026-09-08 真实搜索中已成功来源被另一来源失败阻断交付。调用生产工具与共享
   完成管线，固定部分成功的正式提交，以及资料不足不能伪造确定空结果的边界。 */
const partialSearchCheck = await page.evaluate(async () => {
  const [store, search, sources, tools] = await Promise.all([
    import("/src/data/store.ts"), import("/src/lib/job-search.ts"),
    import("/src/lib/job-sources.ts"), import("/src/lib/agent-tools.ts"),
  ]);
  const original = store.getWorkspace();
  const nativeFetch = window.fetch;
  const requestedChannels = [];
  try {
    const artifactId = store.currentResumeArtifact(original)?.artifactId ?? null;
    const plan = search.compileJobSearchPlan(["Product Manager"], sources.INTL_SOURCE_IDS,
      { remoteOnly: false }, {}, true, artifactId);
    const at = new Date().toISOString();
    const report = (channelId, status) => {
      const identity = sources.SOURCE_AUDIT_IDENTITIES.find((row) => row.channelId === channelId);
      return { id: identity.id, groupId: identity.groupId, channelId, label: identity.label,
        status, page: 1, hasMore: false, requestCount: 1, fetchedAt: at, observedAt: at,
        fetchedCount: status === "success" ? 1 : 0, keptCount: status === "success" ? 1 : 0 };
    };
    const hit = { id: "partial-delivery-a", stableIdentity: "ashby:openai:partial-delivery-a",
      company: "OpenAI", role: "Product Manager", location: "Remote", source: "ats", sourceLabel: "Ashby",
      channelId: "openai-ashby", url: "https://jobs.ashbyhq.com/openai/partial-delivery-a",
      applyUrl: "https://jobs.ashbyhq.com/openai/partial-delivery-a/application", lang: "en",
      jd: "Responsibilities: lead product strategy, user research, prioritization and delivery with engineering and design. Requirements: clear communication, analytical thinking and experience shipping customer-facing software products. " + "Own product discovery and measure customer outcomes. ".repeat(8),
      score: 88, why: "Fixture verified match", gap: "", resumeArtifactId: artifactId };
    const exhausted = { ...search.createSearchExecution(plan, 1, []), status: "exhausted" };
    const seed = (rows, execution, sourceRows) => {
      store.replaceWorkspace(original);
      store.saveJobSearch(plan.queries, [{ ...hit, id: "previous-formal" }],
        { plan, execution: exhausted, sources: [], receipts: [], resumeArtifactId: artifactId });
      store.saveJobSearchDraft(plan.queries, rows,
        { plan, execution, sources: sourceRows, receipts: [], resumeArtifactId: artifactId });
    };
    const baseUnit = search.createSearchExecution(plan).queue.find((unit) => unit.sourceId === "ats");
    const unit = { ...baseUnit, id: "partial-cursor-only", channelId: "cursor-ashby", channelIds: ["cursor-ashby"] };
    // 已有正文/评分 usage 与接下来真实来源回执分别计数，不能用回执和代替累计值。
    const priorUsage = { hydrationRequests: 2, scoringRequests: 3, unprocessedHydration: 0, unprocessedScoring: 0 };
    const execution = search.recordPostProcessingUsage(search.createSearchExecution(plan, 1, [unit]), priorUsage);
    seed([hit], execution, [report("openai-ashby", "success")]);
    window.fetch = async (input, init = {}) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.endsWith("/api/job-search")) throw new Error("Unexpected partial-result fixture request: " + url);
      const request = JSON.parse(String(init.body || "{}"));
      requestedChannels.push(...request.channelIds);
      return Response.json({ jobs: [], sources: [{ id: "ats:cursor:cursor-ashby", platformId: "ashby",
        companyId: "cursor", channelId: "cursor-ashby", label: "Cursor · Ashby", status: "network-error",
        rawCount: 0, matchedCount: 0, returnedCount: 0, requestCount: 1, fetchedAt: at,
        coverage: "unknown", hasMore: false }], resultStatus: "partial", page: request.page, hasMore: false,
        coverage: { state: "partial", totalChannels: 1, startedChannels: 1, pendingChannels: 0, remainingChannels: 0 },
        contractVersion: "official-job-v7", searchedAt: at, requestCount: 1 });
    };
    const invoke = () => tools.toolByName("search_jobs").run({ query: "Product Manager", lang: "all", region: "intl" }, {
      signal: new AbortController().signal, t: (key, vars) => window.__gr.tr("zh", key, vars), prepareWrite: async () => {}, commit: (effect) => effect(),
    });
    const firstResult = await invoke();
    const saved = store.getWorkspace().jobSearch;
    const partialCommitted = saved.hits.some((row) => row.id === hit.id) && !saved.draft
      && saved.sources.some((row) => row.channelId === "cursor-ashby" && sources.sourceIncomplete(row.status));
    const retry = search.createFailedSearchExecution(saved.plan, saved.receipts, saved.execution);
    const retryChannels = retry?.queue.flatMap((row) => row.channelIds || []) ?? [];
    const costPreserved = saved.execution.requestCost === 1 && saved.execution.totalRequestCost === 6
      && retry.requestCost === 0 && retry.totalRequestCost === 6;
    const wrongPlanRetry = search.createFailedSearchExecution(saved.plan, saved.receipts,
      { ...saved.execution, planId: "unrelated-plan", totalRequestCost: 999 });
    const otherPlanCostExcluded = wrongPlanRetry.totalRequestCost === 0;
    const loginIntent = search.createSearchLoginContinuation(plan, retry, "retry", artifactId);
    const restoredRetry = search.createFailedSearchExecution(saved.plan, saved.receipts, structuredClone(saved.execution));
    const loginIdentityPreserved = restoredRetry.id === retry.id
      && !!search.resolveSearchLoginContinuation(loginIntent, plan, restoredRetry, artifactId);
    const secondResult = await invoke();
    const secondSaved = store.getWorkspace().jobSearch;
    const receiptCost = secondSaved.receipts.reduce((sum, receipt) => sum + receipt.requests, 0);
    const secondRetryPreserved = secondSaved.execution.requestCost === 1
      && secondSaved.execution.totalRequestCost === saved.execution.totalRequestCost + 1
      && secondSaved.execution.totalRequestCost === receiptCost + priorUsage.hydrationRequests + priorUsage.scoringRequests
      && secondSaved.receipts.length === 2 && secondSaved.receipts.at(-1).attemptNumber === 2
      && secondSaved.hits.filter((row) => row.id === hit.id).length === 1 && !secondSaved.draft;
    const canContinue = window.__gr.tr("zh", "tool_search_can_continue");
    const noContinuation = window.__gr.tr("zh", "tool_search_no_continuation");
    const continuationReported = [firstResult, secondResult].every((result) => result.content.includes(canContinue)
      && !result.content.includes(noContinuation));
    const pending = search.pendingJobSearchUnits({ ...saved.execution, status: "limit-reached",
      queue: [{ ...unit, id: "pending-page" }, { ...unit, id: "completed-page" }],
      completedUnitIds: { "completed-page": true }, deferredUnits: [{ ...unit, id: "deferred-page" }],
    }, retry);
    const completePendingScope = pending.map((unit) => unit.id).join("|")
      === ["pending-page", "deferred-page", ...retry.queue.map((unit) => unit.id)].join("|");

    const insufficient = report("cursor-ashby", "source-insufficient");
    // A completed receipt with inadequate source evidence cannot enter the retry queue.
    const receipt = { attemptId: "insufficient-a1", attemptNumber: 1, unitId: unit.id,
      executionId: exhausted.id, planId: plan.id, queryId: plan.queryEntries[0].id,
      query: plan.queries[0], queryIds: plan.queryEntries.map((row) => row.id), targetIds: [],
      sourceId: "ats", channelIds: ["cursor-ashby"], page: 1, status: "partial", count: 0,
      requests: 1, startedAt: at, finishedAt: at, sources: [insufficient] };
    seed([], exhausted, [insufficient]);
    store.saveJobSearchDraft(plan.queries, [], { plan, execution: exhausted, sources: [insufficient],
      receipts: [receipt], resumeArtifactId: artifactId });
    await invoke();
    const protectedEmpty = store.getWorkspace().jobSearch;
    const incompleteZeroProtected = protectedEmpty.hits[0]?.id === "previous-formal" && !!protectedEmpty.draft;

    seed([], exhausted, []);
    await invoke();
    const definiteZero = store.getWorkspace().jobSearch;
    return { partialCommitted, requestedChannels, retryChannels, costPreserved, otherPlanCostExcluded,
      loginIdentityPreserved, secondRetryPreserved, continuationReported, completePendingScope, incompleteZeroProtected,
      definiteZeroCommitted: definiteZero.hits.length === 0 && !definiteZero.draft };
  } finally {
    window.fetch = nativeFetch;
    store.replaceWorkspace(original);
  }
});
ok(partialSearchCheck.partialCommitted && partialSearchCheck.costPreserved,
  "助手在部分来源失败后仍交付完成处理的岗位，保留来源状态和本轮真实成本", JSON.stringify(partialSearchCheck));
ok(partialSearchCheck.requestedChannels.every((id) => id === "cursor-ashby")
  && partialSearchCheck.retryChannels.every((id) => id === "cursor-ashby"),
  "部分结果续查只恢复失败企业，不重读已成功企业");
ok(partialSearchCheck.secondRetryPreserved && partialSearchCheck.otherPlanCostExcluded,
  "真正第二次精确重试继承同计划来源与正文/评分累计成本，本轮预算归零且不混入其他计划");
ok(partialSearchCheck.loginIdentityPreserved, "继承累计成本不改变精确重试身份，登录返回仍恢复同一任务");
ok(partialSearchCheck.continuationReported && partialSearchCheck.completePendingScope,
  "助手与页面共享待执行范围；失败重试、安全上限与暂存页均可继续，已完成单元不回流");
ok(partialSearchCheck.incompleteZeroProtected && partialSearchCheck.definiteZeroCommitted,
  "资料不足的零结果保留旧正式快照，确实完成的零结果才能提交空集");

/* 凡是会改工作台的工具，成功那一路必须带撤销数据。这条靠人工核不住——
   加一件工具很容易忘，忘了用户就没法把它改的东西收回来。所以写成断言：
   逐个跑一遍「参数齐全、能成功」的调用，看返回里有没有 undo。
   跑不通的（要模型、要外部数据）在这里列成豁免，并写清为什么。 */
console.log("\n改数据的工具必须带撤销");
const EXEMPT = {
  search_jobs: "系统搜索快照不提供业务撤销；上方直接验证生产工具提交闸门、材料不变及旧简历拒写",
  create_opportunity: "已在完整机会工作流中验证创建与撤销",
  archive_opportunity: "已在完整机会工作流中验证归档与撤销",
  delete_opportunity: "已在完整机会工作流中验证删除与撤销",
  tailor_resume: "要模型改写，没密钥跑不通",
  extract_stories: "要模型抽取，没密钥跑不通",
  draft_script: "要模型起草，没密钥跑不通",
  draft_for: "要模型起草，没密钥跑不通",
  rematch_opportunity: "要模型重判，没密钥跑不通",
  update_opportunity: "已在别处验过（改阶段带 opp-patch 撤销）",
  add_story: "已在别处验过（story-add 撤销）",
  prep_interview: "要模型出题，没密钥跑不通；撤销分支和 rematch 同一条（opp-patch）",
  start_mock: "按需出题与撤销已在模拟面试调度用例中使用本地响应替身验证",
};
const writers = defs.filter((d) => d.writes).map((d) => d.name);
const missing = [];
const untested = [];
await page.evaluate(() => window.__gr.tools.__setResume("一段可以改的原文\n第二行"));
for (const name of writers) {
  if (EXEMPT[name]) continue;
  let out;
  if (name === "edit_resume") out = await call(name, { old_text: "第二行", new_text: "改过的第二行" });
  else if (name === "set_profile") out = await call(name, { name: "验收用名字" });
  else if (name === "edit_memory") {
    const fixture = await page.evaluate(async () => {
      const chat = await import("/src/data/chat.ts");
      const threadId = chat.newThread();
      const turn = chat.beginTurn({threadId, text:"请记住：只考虑上海岗位"});
      return {threadId, msgId:turn.msgId};
    });
    const prior = await call("read_memory", {});
    out = await call(name, {before: JSON.parse(prior.content).memory, after:"只考虑上海岗位", request:"请记住：只考虑上海岗位"}, fixture.threadId, "zh", fixture.msgId);
  }
  else if (name === "log_round") {
    await page.evaluate(() => {
      window.__gr.tools.__dropOpp();
      window.__gr.tools.__addOpp();
    });
    out = await call(name, { name: "星澜科技", round: "一面", title: "验收" });
  } else if (name === "save_to_opportunity") {
    await page.evaluate(() => {
      window.__gr.tools.__dropOpp();
      window.__gr.tools.__addOpp();
    });
    out = await call(name, { name: "星澜科技", title: "跟进邮件", body: "感谢您的时间，期待下一步沟通。", kind: "note" });
    if (out.link?.tab !== "debrief") missing.push("save_to_opportunity（产物入口未直达复盘分区）");
  } else if (name === "save_resume") {
    out = await call(name, { text: "林一帆\n产品经理\n" + "带过一条推荐策略线，把点击率做上去了。".repeat(4) });
  } else if (name === "update_story" || name === "remove_story") {
    const seed = await call("add_story", { title: "撤销覆盖用", facts: ["一条事实"] });
    out = name === "update_story"
      ? await call(name, { name: "撤销覆盖用", tell_as: "改一句" })
      : await call(name, { name: "撤销覆盖用" });
    if (seed.undo && name === "update_story") await undo(out.undo ?? seed.undo);
    if (name === "update_story" && seed.undo) await undo(seed.undo);
  } else {
    /* 既没列豁免、也没有跑法，就是漏了。这里不能静默跳过：会改数据的工具漏了跑法，
       这道卡口就一声不响地放行，等于没有卡口。 */
    untested.push(name);
    continue;
  }
  if (!out.undo) missing.push(`${name}（返回里没有 undo）`);
  if (out.undo) await undo(out.undo);
}
await page.evaluate(() => window.__gr.tools.__dropOpp());
ok(missing.length === 0, `改数据的工具都带撤销（跑通 ${writers.length - Object.keys(EXEMPT).filter((k) => writers.includes(k)).length} 件，其余列了豁免理由）`, missing.join("；"));
const staleExempt = Object.keys(EXEMPT).filter((k) => !writers.includes(k));
ok(staleExempt.length === 0, "豁免名单里没有已经不存在的工具", staleExempt.join("、"));
ok(untested.length === 0, "没有既不豁免、也没跑法的写入工具", untested.join("、"));

ok(unexpectedAuthRequests.length === 0, "假 Auth 服务没有未声明的请求", unexpectedAuthRequests.join("；"));

/* 把他原来的工作台原样放回去 */
await restore();
await page.close();
if (ownBrowser) await browser.close();
else browser.disconnect();

console.log(fails.length ? `\n工具验收不通过，${fails.length} 条：\n` + fails.map((f) => "  - " + f).join("\n") : "\n工具验收通过。");
process.exit(fails.length ? 1 : 0);
