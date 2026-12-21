#!/usr/bin/env node
/* ============================================================================
   跨设备同步验收
   ----------------------------------------------------------------------------
   「在这台填的东西，换台设备登录还在」是账号存在的全部理由。这一层出问题的
   代价是最大的：人已经把简历贴进来、把密钥填好了，换台电脑一看全空——他不会
   再回来第二次。

   这里不真去登录（登录要密码，只有本人能输），验的是合并那一步的行为：
   给一份本地状态和一份云端状态，合出来该是什么样。真正的读写只是 REST 调用，
   合并规则才是会出错的地方。

   跑法：node scripts/check-sync.mjs 会在临时端口启动当前工作树。
   如需复用已经启动的当前工作树，可显式传 GR_BASE=http://127.0.0.1:5462。
   ============================================================================ */

import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, readFileSync } from "node:fs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(ROOT, "app-v2");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
let base = process.env.GR_BASE?.replace(/\/$/, "") ?? "";
let devServer = null;
if (!base) {
  const { createServer } = await import(pathToFileURL(req.resolve("vite")).href);
  devServer = await createServer({
    root: APP,
    logLevel: "silent",
    clearScreen: false,
    server: { host: "127.0.0.1", port: 0, strictPort: false },
  });
  await devServer.listen();
  const address = devServer.httpServer?.address();
  if (!address || typeof address === "string") throw new Error("无法启动当前工作树的同步验收服务");
  base = `http://127.0.0.1:${address.port}`;
}
const BASE = base;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function chromePath() {
  const candidates = [
    process.env.GR_CHROME,
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
  ].filter(Boolean);
  const executable = candidates.find((candidate) => existsSync(candidate));
  if (!executable) throw new Error("找不到可用的 Chrome；请通过 GR_CHROME 指定浏览器路径。");
  return executable;
}

let browser;
let own = false;
try {
  browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
} catch {
  browser = await puppeteer.launch({
    executablePath: chromePath(),
    headless: "new",
    args: process.env.CI ? ["--no-sandbox", "--disable-dev-shm-usage"] : [],
  });
  own = true;
}
// Even when reusing a debug browser, fixtures must never read its signed-in storage.
const context = await browser.createBrowserContext();
const page = await context.newPage();
const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};

await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
await sleep(1200);
const wired = await page.evaluate(async () => {
  try {
    /* 路径必须和 sync.ts 里写的那个字面量一样（它写的是 "./account-prefs"、
       "../data/chat"，都不带扩展名）。开发服务器把带不带 .ts 当成两个模块，
       各有一份自己的状态——用错一个，这里改的对话状态 merge 那边根本看不见，
       测试会「过」得莫名其妙或挂得莫名其妙。 */
    const [sync, api, prefs, chat, store, cloudJson] = await Promise.all([
      import("/src/lib/sync.ts"),
      import("/src/lib/api.ts"),
      import("/src/lib/account-prefs"),
      import("/src/data/chat"),
      import("/src/data/store"),
      import("/src/lib/cloud-json.ts"),
    ]);
    window.__s = { sync, api, prefs, chat, store, cloudJson };
    return { ok: typeof sync.merge === "function" && typeof prefs.mergeAccountPrefs === "function" };
  } catch (e) {
    return { error: String(e) };
  }
});
if (!wired.ok) {
  console.error("拿不到同步模块：" + (wired.error ?? "merge 不在"));
  await page.close();
  await context.close();
  if (own) await browser.close();
  else browser.disconnect();
  if (devServer) await devServer.close();
  process.exit(1);
}

console.log("\n跨设备删除：旧云端墓碑不能覆盖本机的新删除");
const deletionOrder = await page.evaluate(() => {
  const { sync, store } = window.__s;
  const older = "2026-09-01T00:00:00Z", edited = "2026-09-02T00:00:00Z", deleted = "2026-09-03T00:00:00Z";
  const thread = { id: "deleted-thread", title: "Fixture", at: edited, msgs: [{ id: "m1", role: "user", text: "fixture", at: edited }] };
  const local = { ...store.getWorkspace(), opportunities: [], stories: [], bullets: {}, removed: { "removed-job": deleted } };
  const remote = { profile: { removed: { "removed-job": older }, chatRemoved: { "deleted-thread": older } }, jobs: [{ slug: "removed-job", data: { id: "removed-job", company: "Fixture", role: "Role", stage: "found", updatedAt: edited } }], docs: [{ kind: "chat", key: thread.id, data: thread }] };
  const chat = { v: 1, cur: null, threads: [], removed: { "deleted-thread": deleted } };
  const result = sync.merge(local, remote, chat);
  // Both stale copies still exist but contain different messages. Merging them
  // must not manufacture a post-deletion edit time and resurrect the thread.
  const divergent = sync.merge(local, remote, { ...chat, threads: [{ ...thread, msgs: [{ id: "m2", role: "user", text: "another fixture", at: edited }] }] });
  const newer = { ...thread, at: "2026-09-04T00:00:00Z" };
  const restored = sync.merge(local, { ...remote, docs: [{ kind: "chat", key: thread.id, data: newer }] }, chat);
  return { jobs: result.merged.opportunities.length, deletedJob: result.toDelete.includes("removed-job"), threads: result.chat.threads.length, mark: result.chat.removed[thread.id], divergent: divergent.chat.threads.length, restored: restored.chat.threads.length };
});
ok(deletionOrder.jobs === 0 && deletionOrder.deletedJob, "机会按两端最新的删除时间处理");
ok(deletionOrder.threads === 0 && deletionOrder.mark === "2026-09-03T00:00:00Z", "较旧的云端删除标记不能复活对话");
ok(deletionOrder.divergent === 0, "合并两个旧快照不能制造新时间戳复活已删对话");
ok(deletionOrder.restored === 1, "删除后真正发生的新编辑仍被保留");

const jsonbEquality = await page.evaluate(() => {
  const { sameCloudJson } = window.__s.cloudJson;
  return {
    reordered: sameCloudJson(
      { resume: { name: "林一帆", contact: { city: "上海", phone: "13800000000" } }, styles: ["compact", "ats"] },
      { styles: ["compact", "ats"], resume: { contact: { phone: "13800000000", city: "上海" }, name: "林一帆" } }
    ),
    changed: sameCloudJson({ styles: ["compact", "ats"] }, { styles: ["ats", "compact"] }),
  };
});
ok(jsonbEquality.reordered, "jsonb 回执只改变对象键顺序时仍视为同一份数据");
ok(!jsonbEquality.changed, "jsonb 回执真正改变数组顺序时不会被误判为相同");

/** 跑一次合并。本地和云端都由调用方给全，localStorage 里的模型设置单独给。 */
const run = (local, remote, backendLocal) =>
  page.evaluate(
    (l, r, b) => {
      if (b === null) localStorage.removeItem("gr_backend");
      else localStorage.setItem("gr_backend", JSON.stringify(b));
      const out = window.__s.sync.merge(l, r);
      let after = null;
      try {
        after = JSON.parse(localStorage.getItem("gr_backend") ?? "null");
      } catch {
        /* 读不出来就当没有 */
      }
      return { merged: out.merged, backendAfter: after };
    },
    local,
    remote,
    backendLocal ?? null
  );

const currentResume = (workspace) => {
  const sets = workspace.resumeSets ?? [];
  return sets.find((item) => item.id === workspace.activeSetId && !item.archivedAt)
    ?? sets.find((item) => item.kind === "base")
    ?? sets.find((item) => !item.archivedAt);
};

const 空本地 = { v: 5, savedAt: "", opportunities: [], stories: [], bullets: {} };
const 云端 = {
  jobs: [],
  profile: {
    v: 5,
    stories: [{ id: "s1", title: "推荐策略线", org: "星澜科技" }],
    bullets: {},
    removed: {},
    resumeText: "林一帆\n产品经理｜星澜科技\n- 带过一条推荐策略线",
    resumeUpdatedAt: "2026-08-01T00:00:00.000Z",
    resumeVersions: [{ at: "2026-08-01T00:00:00.000Z", text: "旧版", kind: "import" }],
    resumeTranslations: { en: { text: "Lin Yifan", at: "2026-08-01T00:00:00.000Z", of: "abc" } },
    profile: { name: "林一帆", title: "AI 产品经理" },
    backend: { provider: "deepseek", byProvider: { deepseek: { key: "sk-cloudside-placeholder-0000", model: "deepseek-v4-flash" } } },
  },
};

console.log("\n云端 JSON 边界：文件里的不可见坏字符不能掐断整个账号");
const cloudSafe = await page.evaluate(() => {
  const { sanitizeCloudText, stringifyCloudJson } = window.__s.cloudJson;
  const { profileWriteConfirmed } = window.__s.sync;
  const nul = String.fromCharCode(0);
  const literal = "用户真的写了\\u0000";
  const emoji = "正常 emoji：😀";
  const unusualKey = JSON.parse('{"__proto__":"普通字段"}');
  const body = stringifyCloudJson([
    { data: { resume: `甲${nul}乙`, nested: [`丙${nul}丁`, literal, emoji], [`坏${nul}键`]: "也能写", unusualKey } },
  ]);
  const nulOnlyBody = stringifyCloudJson({ value: `甲${nul}乙` });
  return {
    parsed: JSON.parse(body),
    wireHasNulEscape: nulOnlyBody.includes("\\u0000"),
    literal,
    emoji,
    lone: sanitizeCloudText(`前${String.fromCharCode(0xd800)}后`),
    receiptAccepted: profileWriteConfirmed(
      { v: 5, stories: [], bullets: {}, removed: {}, resumeText: "甲乙", profile: { name: "前�后" } },
      { v: 5, stories: [], bullets: {}, removed: {}, resumeText: `甲${nul}乙`, profile: { name: `前${String.fromCharCode(0xd800)}后` } }
    ),
    changedReceiptRejected: profileWriteConfirmed(
      { v: 5, stories: [], bullets: {}, removed: {}, resumeText: "另一份正文" },
      { v: 5, stories: [], bullets: {}, removed: {}, resumeText: "原正文" }
    ),
  };
});
ok(cloudSafe.parsed[0].data.resume === "甲乙", "现有存档正文里的 NUL 在上传前清掉");
ok(cloudSafe.parsed[0].data.nested[0] === "丙丁", "数组和对象深处同样清理");
ok(cloudSafe.parsed[0].data["坏键"] === "也能写", "对象字段名里的 NUL 也不会漏进 jsonb");
ok(cloudSafe.parsed[0].data.unusualKey.__proto__ === "普通字段", "外部 JSON 的 __proto__ 仍是普通数据字段");
ok(!cloudSafe.wireHasNulEscape, "发给 PostgreSQL 的 JSON 不再含被拒绝的 NUL 转义");
ok(cloudSafe.parsed[0].data.nested[1] === cloudSafe.literal, "普通的 \\u0000 字面文本不误删");
ok(cloudSafe.parsed[0].data.nested[2] === cloudSafe.emoji, "合法 Unicode 和 emoji 原样保留");
ok(cloudSafe.lone === "前�后", "不成对的 UTF-16 代理项换成合法字符");
ok(cloudSafe.receiptAccepted, "云端已净化的成功回执不会被前端误判为保存失败");
ok(!cloudSafe.changedReceiptRejected, "云端回执真正缺失用户改动时仍拒绝宣称保存成功");

console.log("新设备第一次登录：云端有什么，这台就该有什么");
let r = await run(空本地, 云端, null);
ok(currentResume(r.merged)?.text.includes("推荐策略线"), "旧云端正文迁移进唯一基础版", currentResume(r.merged)?.text.slice(0, 16) ?? "空的");
ok(r.merged.resumeSets?.filter((item) => item.kind === "base").length === 1, "新设备只有一个基础版");
ok(!("resumeText" in r.merged) && !("resumeUpdatedAt" in r.merged), "迁移后不再保留第二份顶层正文");
ok(r.merged.resumeVersions?.length === 1, "版本历史拉下来了", String(r.merged.resumeVersions?.length ?? 0));
ok(
  !!r.merged.resumeSets?.find((item) => item.kind === "translation" && item.translationLanguage === "en" && item.text === "Lin Yifan"),
  "旧译文迁移进统一文档集合"
);
ok(r.merged.profile?.name === "林一帆" && r.merged.profile?.title === "AI 产品经理", "显示名和头衔拉下来了");
ok(r.merged.stories?.length === 1, "经历拉下来了");
ok(r.backendAfter === null, "老版本云端遗留的模型密钥没有落到新设备", r.backendAfter ? "落下来了" : "没有");

console.log("\n这台正在编辑：本地的不许被云端旧版盖掉");
const 有本地 = {
  ...空本地,
  resumeText: "林一帆\n这一版是我刚在这台改的",
  resumeUpdatedAt: "2026-08-09T00:00:00.000Z",
  resumeVersions: [{ at: "2026-08-09T00:00:00.000Z", text: "新版", kind: "edit" }],
  profile: { name: "林一帆" },
};
r = await run(有本地, 云端, {
  provider: "deepseek",
  byProvider: { deepseek: { key: "sk-thisdevice-placeholder-111", model: "deepseek-v4-flash" } },
});
ok(currentResume(r.merged)?.text.includes("刚在这台改的"), "本地简历没被盖", currentResume(r.merged)?.text.slice(0, 16) ?? "");
ok(currentResume(r.merged)?.at === "2026-08-09T00:00:00.000Z", "正文保存时间跟着新版保留");
ok(r.merged.profile?.name === "林一帆", "本地显示名没被盖", r.merged.profile?.name ?? "");
ok(
  r.backendAfter?.byProvider?.deepseek?.key === "sk-thisdevice-placeholder-111",
  "本地密钥没被云端那份盖掉"
);
ok(
  r.merged.resumeVersions?.some((version) => version.text === "新版")
    && r.merged.resumeVersions?.some((version) => version.text === "旧版")
    && r.merged.resumeVersions[0].at >= r.merged.resumeVersions[1].at,
  "两边原有版本都保留，新的在前",
  JSON.stringify(r.merged.resumeVersions?.map((version) => [version.at, version.text]))
);

console.log("\n简历版本：同一毫秒不互相吞，删除后不被另一台复活");
const sameAt = "2026-08-15T08:00:00.000Z";
r = await run(
  { ...有本地, resumeVersions: [{ at: sameAt, text: "同一毫秒的本地版本", kind: "replace" }] },
  { jobs: [], profile: { ...云端.profile, resumeVersions: [{ at: sameAt, text: "同一毫秒的云端版本", kind: "replace" }] } },
  null
);
ok(
  r.merged.resumeVersions?.some((version) => version.text === "同一毫秒的本地版本")
    && r.merged.resumeVersions?.some((version) => version.text === "同一毫秒的云端版本"),
  "同一毫秒的两份不同正文都保留",
  String(r.merged.resumeVersions?.length ?? 0)
);
ok(r.merged.resumeVersions?.every((version) => !!version.id), "旧快照补上稳定 id，后续可以比较、删除和恢复");
const deletedVersion = { id: "rv-delete-me", at: "2026-08-15T09:00:00.000Z", text: "已删除旧版", kind: "replace" };
r = await run(
  { ...有本地, resumeVersions: [], removed: { "resume-version:rv-delete-me": "2026-08-15T10:00:00.000Z" } },
  { jobs: [], profile: { ...云端.profile, resumeVersions: [deletedVersion] } },
  null
);
ok(!r.merged.resumeVersions?.some((version) => version.id === deletedVersion.id), "删除过的历史快照不会从另一台设备复活");
ok(!!r.merged.removed?.["resume-version:rv-delete-me"], "历史快照删除记号继续随账号同步");

console.log("\n基础版与自定义副本：删除墓碑与归档状态都按每份自己的时间合并");
const deletedSet = { id: "rs-deleted", name: "旧方向", text: "不会复活", at: "2026-08-15T09:00:00.000Z" };
r = await run(
  { ...有本地, resumeSets: [], removed: { "resume-set:rs-deleted": "2026-08-15T10:00:00.000Z" } },
  { jobs: [], profile: { ...云端.profile, resumeSets: [deletedSet] } },
  null
);
ok(!r.merged.resumeSets?.some((resumeSet) => resumeSet.id === deletedSet.id), "删除过的自定义副本不会从另一台设备复活");
const baseSet = { id: "rs-base", name: "基础简历", text: "基础正文", at: "2026-08-15T10:00:00.000Z", kind: "base", revision: 1 };
const archivedSet = { id: "rs-archive", name: "研究方向", text: "完整正文", at: "2026-08-15T12:00:00.000Z", kind: "custom", revision: 2, archivedAt: "2026-08-15T12:00:00.000Z" };
r = await run(
  { ...有本地, resumeSets: [baseSet, { ...archivedSet, at: "2026-08-15T11:00:00.000Z", revision: 1, archivedAt: undefined }], activeSetId: baseSet.id },
  { jobs: [], profile: { ...云端.profile, resumeSets: [baseSet, archivedSet] } },
  null
);
ok(!!r.merged.resumeSets?.find((resumeSet) => resumeSet.id === archivedSet.id)?.archivedAt, "另一台较新的归档状态同步到当前设备");

console.log("\n同一版在两台设备分叉：不覆盖，保留一个基础版和一个冲突副本");
r = await run(
  {
    ...空本地,
    touched: true,
    resumeSets: [{ id: "rs-base", name: "基础简历", text: "本机同时编辑的正文", at: "2026-08-16T11:00:00.000Z", kind: "base", revision: 2 }],
    activeSetId: "rs-base",
  },
  {
    jobs: [],
    profile: {
      v: 3,
      stories: [],
      bullets: {},
      removed: {},
      resumeSets: [{ id: "rs-base", name: "基础简历", text: "另一台同时编辑的正文", at: "2026-08-16T12:00:00.000Z", kind: "base", revision: 2 }],
    },
  },
  null
);
ok(r.merged.resumeSets?.filter((item) => item.kind === "base").length === 1, "分叉合并后仍只有一个基础版");
ok(r.merged.resumeSets?.some((item) => item.kind === "custom" && item.conflictOf === "rs-base" && item.text === "本机同时编辑的正文"), "没有赢的正文成为可见冲突副本");

console.log("\n不同编辑次数的两台设备分叉：revision 大小不能冒充祖先关系");
r = await run({
  ...有本地,
  resumeSets: [{ id: "rs-revision-fork", name: "基础简历", text: "本机连续修改两次", at: "2026-08-16T12:30:00.000Z", kind: "base", revision: 3 }],
  activeSetId: "rs-revision-fork",
  resumeVersions: [
    { id: "rv-a1", setId: "rs-revision-fork", text: "本机第一次修改", at: "2026-08-16T12:10:00.000Z", kind: "replace" },
    { id: "rv-common-a", setId: "rs-revision-fork", text: "共同底稿", at: "2026-08-16T12:00:00.000Z", kind: "replace" },
  ],
}, {
  jobs: [],
  profile: {
    resumeSets: [{ id: "rs-revision-fork", name: "基础简历", text: "另一台独立修改一次", at: "2026-08-16T12:20:00.000Z", kind: "base", revision: 2 }],
    activeSetId: "rs-revision-fork",
    resumeVersions: [
      { id: "rv-common-b", setId: "rs-revision-fork", text: "共同底稿", at: "2026-08-16T12:00:00.000Z", kind: "replace" },
    ],
  },
  docs: [],
});
ok(r.merged.resumeSets?.some((item) => item.id === "rs-revision-fork" && item.text === "本机连续修改两次"), "较高 revision 可作为当前稿但不能删除另一边");
ok(r.merged.resumeSets?.some((item) => item.kind === "custom" && item.conflictOf === "rs-revision-fork" && item.text === "另一台独立修改一次"), "不同 revision 且无祖先证据时保留可见冲突副本", JSON.stringify(r.merged.resumeSets));

console.log("\n异步生成并发：晚到结果不能覆盖更新后的基础版、语言版或岗位版");
const guardedWrites = await page.evaluate(() => {
  const store = window.__s.store;
  const base = {
    v: 3,
    savedAt: "2026-08-16T12:00:00.000Z",
    touched: true,
    opportunities: [],
    stories: [],
    bullets: {},
    removed: {},
    resumeSets: [{
      id: "rs-guard",
      name: "基础简历",
      text: "基础版原文",
      at: "2026-08-16T12:00:00.000Z",
      kind: "base",
      revision: 1,
      language: "zh",
    }],
    activeSetId: "rs-guard",
  };
  store.replaceWorkspace(base);
  const staleSource = store.currentResumeIdentity();
  store.setResumeText("用户刚保存的新原文", "edit", "zh");
  const staleBaseSaved = store.setResumeTextIfCurrent(staleSource, "晚到的导入结果", "import", "zh").ok;
  const baseTextAfterStale = store.currentResumeText();

  store.replaceWorkspace(base);
  const translationSource = store.currentResumeIdentity();
  const firstTranslation = store.setResumeTranslation("en", {
    id: "tr-first",
    text: "First translation",
    at: "2026-08-16T12:01:00.000Z",
    src: "base-hash",
  }, translationSource.id, { source: translationSource, existingAt: null });
  const staleTranslation = store.setResumeTranslation("en", {
    id: "tr-late",
    text: "Late translation",
    at: "2026-08-16T12:02:00.000Z",
    src: "base-hash",
  }, translationSource.id, { source: translationSource, existingAt: null });

  const tailoredSource = store.currentResumeIdentity();
  const firstTailored = store.setTailored("opp-guard", {
    summary: "First job version",
    summaryWhy: "",
    bullets: [],
    cannotCover: [],
    src: "base-hash",
  }, tailoredSource, "基础版原文", null);
  const staleTailored = store.setTailored("opp-guard", {
    summary: "Late job version",
    summaryWhy: "",
    bullets: [],
    cannotCover: [],
    src: "base-hash",
  }, tailoredSource, "基础版原文", null);
  const beforeDerivedEdit = store.currentResumeText();
  const currentJobRevision = store.getTailored?.("opp-guard")?.revision
    ?? store.getWorkspace().tailored?.["opp-guard"]?.revision;
  const jobEdited = store.setTailoredText("opp-guard", "岗位版独立编辑", currentJobRevision);
  const after = store.getWorkspace();
  return {
    staleBaseSaved,
    baseTextAfterStale,
    firstTranslation,
    staleTranslation,
    translationText: store.getResumeTranslation("en", "rs-guard")?.text,
    firstTailored,
    staleTailored,
    tailoredSummary: store.getTailored?.("opp-guard")?.summary ?? after.tailored?.["opp-guard"]?.summary,
    tailoredText: store.getTailored?.("opp-guard")?.text ?? after.tailored?.["opp-guard"]?.text,
    beforeDerivedEdit,
    baseTextAfterDerivedEdit: store.currentResumeText(),
    jobEdited,
  };
});
ok(!guardedWrites.staleBaseSaved && guardedWrites.baseTextAfterStale === "用户刚保存的新原文", "晚到导入不能覆盖用户刚保存的基础版");
ok(guardedWrites.firstTranslation && !guardedWrites.staleTranslation && guardedWrites.translationText === "First translation", "同时生成语言版时，晚到结果不能覆盖先完成的版本");
ok(guardedWrites.firstTailored && !guardedWrites.staleTailored && guardedWrites.tailoredSummary === "First job version", "同时生成岗位版时，晚到结果不能覆盖先完成的版本");
ok(guardedWrites.jobEdited && guardedWrites.tailoredText === "岗位版独立编辑" && guardedWrites.baseTextAfterDerivedEdit === guardedWrites.beforeDerivedEdit, "编辑岗位版不会污染基础版");

console.log("\n统一文档身份：语言版、岗位版切换后，所有消费者读到同一当前版本");
const unifiedDocuments = await page.evaluate(() => {
  const store = window.__s.store;
  const base = {
    v: 3,
    savedAt: "2026-08-16T13:00:00.000Z",
    touched: true,
    opportunities: [], stories: [], bullets: {}, removed: {},
    resumeSets: [{
      id: "rs-unified", name: "基础简历", text: "统一模型基础正文",
      at: "2026-08-16T13:00:00.000Z", kind: "base", revision: 1, language: "zh",
    }],
    activeSetId: "rs-unified",
  };
  store.replaceWorkspace(base);
  const source = store.currentResumeIdentity();
  store.setResumeTranslation("en", {
    id: "doc-language-en", text: "Unified English document", at: "2026-08-16T13:01:00.000Z", src: "source-hash",
  }, source.id, { source, existingAt: null });
  const translation = store.getResumeTranslation("en", source.id);
  store.switchResumeSet(translation?.id ?? "missing-language-document");
  const translationCurrent = {
    id: store.currentResumeIdentity()?.id,
    text: store.currentResumeText(),
  };

  store.switchResumeSet("rs-unified");
  const jobSource = store.currentResumeIdentity();
  store.setTailored("opp-unified", {
    summary: "岗位摘要", summaryWhy: "", bullets: [], cannotCover: [], src: "source-hash",
  }, jobSource, "统一模型基础正文", null);
  const job = store.useTailored ? store.getWorkspace().resumeSets?.find((item) => item.opportunityId === "opp-unified") : null;
  store.switchResumeSet(job?.id ?? "missing-job-document");
  const jobCurrent = {
    id: store.currentResumeIdentity()?.id,
    text: store.currentResumeText(),
  };
  const workspace = store.getWorkspace();
  return {
    translationId: translation?.id,
    translationCurrent,
    jobId: job?.id,
    jobCurrent,
    kinds: (workspace.resumeSets ?? []).map((item) => item.kind),
    hasLegacyTracks: Object.prototype.hasOwnProperty.call(workspace, "resumeTranslations")
      || Object.prototype.hasOwnProperty.call(workspace, "tailored"),
  };
});
ok(unifiedDocuments.translationCurrent.id === unifiedDocuments.translationId
  && unifiedDocuments.translationCurrent.text === "Unified English document", "切到语言版后统一 current-version API 读到语言版");
ok(unifiedDocuments.jobId && unifiedDocuments.jobCurrent.id === unifiedDocuments.jobId
  && unifiedDocuments.jobCurrent.text === "统一模型基础正文", "切到岗位版后统一 current-version API 读到岗位版");
ok(unifiedDocuments.kinds.includes("translation") && unifiedDocuments.kinds.includes("job")
  && !unifiedDocuments.hasLegacyTracks, "派生版本进入同一文档集合，不再保留双轨正文");

console.log("\n多简历档案：每档案一个基础版，语言版与岗位版绝不跨档案串写");
const fileIsolation = await page.evaluate(() => {
  const store = window.__s.store;
  store.replaceWorkspace({
    v: 4, savedAt: "2026-08-16T14:30:00.000Z", touched: true,
    opportunities: [], stories: [], bullets: {}, removed: {}, resumeSets: [], resumeVersions: [],
  });
  const first = store.initializeBaseResume("候选人 A\n产品经理｜上海", { name: "产品档案", kind: "create", language: "zh" });
  const firstId = first.identity.id;
  const firstSource = store.currentResumeIdentity();
  store.setTailored("same-opportunity", {
    summary: "A 岗位摘要", summaryWhy: "", bullets: [], cannotCover: [], src: "a",
  }, firstSource, "候选人 A\n产品经理｜上海", null);
  store.setResumeTranslation("en", {
    text: "Candidate A\nProduct Manager | Shanghai", at: "2026-08-16T14:31:00.000Z", src: "a",
    generatedAt: "2026-08-16T14:31:00.000Z", pendingReview: [],
  }, firstId, { source: firstSource, existingAt: null, generatedText: "Candidate A\nProduct Manager | Shanghai" });
  const firstTranslation = store.getResumeTranslation("en", firstId);

  const second = store.createResumeFile("候选人 B\n研究员｜北京", { name: "研究档案", kind: "import", language: "zh" });
  const secondId = second.identity.id;
  const secondSource = store.currentResumeIdentity();
  store.setTailored("same-opportunity", {
    summary: "B 岗位摘要", summaryWhy: "", bullets: [], cannotCover: [], src: "b",
  }, secondSource, "候选人 B\n研究员｜北京", null);
  const firstJob = store.getTailored("same-opportunity", store.getWorkspace(), firstId);
  const secondJob = store.getTailored("same-opportunity", store.getWorkspace(), secondId);
  const copied = store.createResumeFile("", { name: "英文独立副本", kind: "create", copyFromId: firstTranslation.id });
  const beforeDelete = store.getWorkspace();
  store.switchResumeSet(firstJob.id);
  const archived = store.archiveResumeSet(firstId);
  const afterArchive = store.getWorkspace();
  const currentAfterArchive = store.currentResumeSet();
  store.deleteResumeSet(firstId);
  const afterDelete = store.getWorkspace();
  return {
    firstId,
    baseFiles: beforeDelete.resumeSets.filter((item) => item.kind === "base").map((item) => [item.id, item.resumeFileId]),
    firstSummary: firstJob?.summary,
    secondSummary: secondJob?.summary,
    firstJobId: firstJob?.id,
    secondJobId: secondJob?.id,
    copiedText: beforeDelete.resumeSets.find((item) => item.id === copied.identity.id)?.text,
    archived,
    firstFamilyArchived: afterArchive.resumeSets
      .filter((item) => item.resumeFileId === firstId)
      .every((item) => !!item.archivedAt),
    currentAfterArchiveFileId: currentAfterArchive?.resumeFileId,
    deletedFirstFamily: afterDelete.resumeSets.some((item) => item.resumeFileId === firstId),
    keptSecondFamily: afterDelete.resumeSets.some((item) => item.resumeFileId === secondId),
  };
});
ok(fileIsolation.baseFiles.length === 3 && fileIsolation.baseFiles.every(([id, fileId]) => id === fileId), "每份独立档案恰有自己的基础版身份");
ok(fileIsolation.firstSummary === "A 岗位摘要" && fileIsolation.secondSummary === "B 岗位摘要"
  && fileIsolation.firstJobId !== fileIsolation.secondJobId, "同一岗位在不同档案中有独立正文与审核状态");
ok(fileIsolation.copiedText.includes("Candidate A"), "复制语言版会生成新的独立档案，而不是挂回原档案");
ok(fileIsolation.archived && fileIsolation.firstFamilyArchived
  && fileIsolation.currentAfterArchiveFileId !== fileIsolation.firstId, "归档档案会收起全部派生版，并把当前视图切到未归档档案");
ok(!fileIsolation.deletedFirstFamily && fileIsolation.keptSecondFamily, "删除一份档案只清理本档案派生版，不影响其他档案");

console.log("\n岗位建议身份：重排不丢决定，真正无法匹配的建议明确待审阅");
const stableTailorDecisions = await page.evaluate(() => {
  const store = window.__s.store;
  const base = {
    v: 3, savedAt: "2026-08-16T14:00:00.000Z", touched: true,
    opportunities: [], stories: [], bullets: {}, removed: {},
    resumeSets: [{ id: "rs-decisions", name: "基础简历", text: "岗位决定基础正文", at: "2026-08-16T14:00:00.000Z", kind: "base", revision: 1 }],
    activeSetId: "rs-decisions",
  };
  store.replaceWorkspace(base);
  const source = store.currentResumeIdentity();
  const first = [
    { from: "负责增长", to: "主导增长", why: "更主动", requirement: "增长" },
    { from: "建设平台", to: "搭建平台", why: "更具体", requirement: "平台" },
  ];
  store.setTailored("opp-decisions", { summary: "摘要", summaryWhy: "", bullets: first, cannotCover: [], src: "h1" }, source, "岗位决定基础正文", null);
  const readJob = () => typeof store.getTailored === "function"
    ? store.getTailored("opp-decisions")
    : store.getWorkspace().tailored?.["opp-decisions"];
  let current = readJob();
  store.setTailoredDecision("opp-decisions", current.bullets[0].id, true);
  current = readJob();
  const regenerated = [
    { ...first[1] },
    { ...first[0], to: "主导增长并形成闭环" },
    { from: "新增经历", to: "补充新增经历", why: "新建议", requirement: "协作" },
  ];
  store.setTailored("opp-decisions", { summary: "新摘要", summaryWhy: "", bullets: regenerated, cannotCover: [], src: "h2" }, source, "岗位决定基础正文", current.revision);
  const after = readJob();
  const growth = after.bullets.find((item) => item.from === "负责增长");
  return {
    growthDecision: growth ? after.decisions[growth.id] : undefined,
    pending: after.pendingReviewSuggestionIds ?? [],
    newId: after.bullets.find((item) => item.from === "新增经历")?.id,
  };
});
ok(stableTailorDecisions.growthDecision === true, "同一来源建议即使重排或改写措辞，已有采纳决定仍迁移");
ok(stableTailorDecisions.newId && stableTailorDecisions.pending.includes(stableTailorDecisions.newId), "无法匹配的新增建议明确标为待审阅");

const collisionSafeSuggestionIds = await page.evaluate(() => {
  const store = window.__s.store;
  const requirement = "same requirement";
  return [
    store.tailorSuggestionId({ from: "bullet-cbf6t0-1wwg1s3", to: "one", why: "one", requirement }),
    store.tailorSuggestionId({ from: "bullet-ehzj1u-13kpnt", to: "two", why: "two", requirement }),
  ];
});
ok(collisionSafeSuggestionIds[0] !== collisionSafeSuggestionIds[1], "不同证据即使发生旧 32 位碰撞也不会共用建议身份", JSON.stringify(collisionSafeSuggestionIds));

console.log("\n旧双轨迁移：resumeText 与已有文档分叉时两份正文都必须保留");
const losslessMigration = await page.evaluate(() => {
  const store = window.__s.store;
  store.replaceWorkspace({
    v: 3, savedAt: "2026-08-16T15:00:00.000Z", touched: true,
    opportunities: [], stories: [], bullets: {}, removed: {},
    resumeText: "旧顶层独有正文，绝不能丢",
    resumeUpdatedAt: "2026-08-16T15:02:00.000Z",
    resumeSets: [{ id: "rs-existing", name: "已有基础版", text: "集合中的另一份正文", at: "2026-08-16T15:01:00.000Z", kind: "base", revision: 3 }],
    activeSetId: "rs-existing",
  });
  const first = store.getWorkspace();
  store.replaceWorkspace(first);
  const second = store.getWorkspace();
  return {
    texts: (first.resumeSets ?? []).map((item) => item.text),
    conflicts: (first.resumeSets ?? []).filter((item) => item.conflictOf).map((item) => item.id),
    firstCount: first.resumeSets?.length,
    secondCount: second.resumeSets?.length,
    idsStable: JSON.stringify(first.resumeSets?.map((item) => item.id).sort()) === JSON.stringify(second.resumeSets?.map((item) => item.id).sort()),
  };
});
ok(losslessMigration.texts.includes("集合中的另一份正文") && losslessMigration.texts.includes("旧顶层独有正文，绝不能丢"), "分叉的两份旧正文都迁移成明确文档");
ok(losslessMigration.firstCount === losslessMigration.secondCount && losslessMigration.idsStable, "迁移结果可核对且重复运行不会继续制造副本");

const legacyPortfolioMigration = await page.evaluate(() => {
  const store = window.__s.store;
  const text = "林一帆\n产品经理｜星澜科技\n- 负责产品规划与交付。";
  store.replaceWorkspace({
    v: 2, savedAt: "2026-08-20T08:00:00.000Z", touched: true,
    opportunities: [], stories: [], bullets: {}, removed: {},
    resumeText: text,
    resumeUpdatedAt: "2026-08-20T08:00:00.000Z",
    resumeSets: [
      { id: "rs-base", name: "基础简历", text, at: "2026-08-20T08:00:00.000Z" },
      { id: "rs-product", name: "产品方向", text: text.replace("产品经理", "AI 产品经理"), at: "2026-08-21T08:00:00.000Z" },
      { id: "rs-archive", name: "研究方向", text: text.replace("产品经理", "研究员"), at: "2026-08-19T08:00:00.000Z", archivedAt: "2026-08-19T08:00:00.000Z" },
    ],
    activeSetId: "rs-base",
    sheetStyles: {
      "master:rs-base": { font: "sans", size: 10, lh: 1.45, pad: 16, accent: "forest", justify: true },
    },
  });
  const migrated = store.getWorkspace();
  return {
    ids: migrated.resumeSets?.map((item) => item.id),
    kinds: migrated.resumeSets?.map((item) => [item.id, item.kind]),
    archivedAt: migrated.resumeSets?.find((item) => item.id === "rs-archive")?.archivedAt,
    style: migrated.sheetStyles?.["master:rs-base"],
  };
});
ok(
  legacyPortfolioMigration.ids?.length === 3
    && legacyPortfolioMigration.ids.includes("rs-base")
    && legacyPortfolioMigration.ids.includes("rs-product")
    && legacyPortfolioMigration.ids.includes("rs-archive"),
  "v2 多份简历迁移时保留基础版、自定义副本和归档副本"
);
ok(
  legacyPortfolioMigration.kinds?.find(([id]) => id === "rs-base")?.[1] === "base"
    && legacyPortfolioMigration.kinds?.filter(([, kind]) => kind === "base").length === 3
    && !!legacyPortfolioMigration.archivedAt
    && legacyPortfolioMigration.style?.lh === 1.45,
  "v2 多份简历迁移为三个独立档案，并保留归档状态和独立版式"
);

const legacyPresentationMigration = await page.evaluate(() => {
  const store = window.__s.store;
  store.replaceWorkspace({
    v: 3, savedAt: "2026-08-22T08:00:00.000Z", touched: true,
    opportunities: [], stories: [], bullets: {}, removed: {},
    resumeSets: [
      { id: "rs-real-base", name: "已有基础版", text: "真实旧账号正文", at: "2026-08-22T08:00:00.000Z", kind: "base", revision: 4 },
      { id: "rs-real-copy", name: "已有副本", text: "真实旧账号副本", at: "2026-08-22T08:01:00.000Z", kind: "custom", revision: 2 },
    ],
    activeSetId: "rs-real-copy",
    /* 真实旧账号只有 master 键；不能靠测试预先摆好 master:<id>。 */
    sheetStyles: { master: { font: "serif", size: 9.5, lh: 1.42, pad: 15, fitRhythm: 1.08 } },
    hiddenEntries: { master: ["entry-old"] },
    hiddenSchoolTags: { master: ["school-old"] },
  });
  const first = structuredClone(store.getWorkspace());
  store.replaceWorkspace(first);
  const second = store.getWorkspace();
  return {
    firstStyle: first.sheetStyles?.["master:rs-real-base"],
    firstHidden: first.hiddenEntries?.["master:rs-real-base"],
    firstSchools: first.hiddenSchoolTags?.["master:rs-real-base"],
    oldKeysGone: !first.sheetStyles?.master && !first.hiddenEntries?.master && !first.hiddenSchoolTags?.master,
    idempotent: JSON.stringify(first.sheetStyles) === JSON.stringify(second.sheetStyles)
      && JSON.stringify(first.hiddenEntries) === JSON.stringify(second.hiddenEntries)
      && JSON.stringify(first.hiddenSchoolTags) === JSON.stringify(second.hiddenSchoolTags),
  };
});
ok(
  legacyPresentationMigration.firstStyle?.fitRhythm === 1.08
    && legacyPresentationMigration.firstHidden?.includes("entry-old")
    && legacyPresentationMigration.firstSchools?.includes("school-old")
    && legacyPresentationMigration.oldKeysGone,
  "已有 resumeSets 的真实旧 master 版式与隐藏项迁到最终基础文档键"
);
ok(legacyPresentationMigration.idempotent, "旧展示状态重复规整幂等，不再制造或保留双镜像");

const presentationConflictMigration = await page.evaluate(() => {
  const store = window.__s.store;
  store.replaceWorkspace({
    v: 3, savedAt: "2026-08-22T09:00:00.000Z", touched: true,
    opportunities: [], stories: [], bullets: {}, removed: {},
    resumeSets: [{ id: "rs-conflict-base", name: "基础简历", text: "冲突迁移正文", at: "2026-08-22T09:00:00.000Z", kind: "base", revision: 2 }],
    activeSetId: "rs-conflict-base",
    sheetStyles: {
      master: { font: "serif", size: 9.5, lh: 1.42, pad: 15, fitRhythm: 1.08 },
      "master:rs-conflict-base": { font: "sans", size: 10, lh: 1.5, pad: 16 },
    },
    hiddenEntries: { master: ["entry-old"], "master:rs-conflict-base": ["entry-new"] },
    hiddenSchoolTags: { master: ["school-old"], "master:rs-conflict-base": ["school-new"] },
  });
  const ws = store.getWorkspace();
  return {
    style: ws.sheetStyles?.["master:rs-conflict-base"],
    hidden: ws.hiddenEntries?.["master:rs-conflict-base"],
    schools: ws.hiddenSchoolTags?.["master:rs-conflict-base"],
  };
});
ok(
  presentationConflictMigration.style?.font === "sans"
    && presentationConflictMigration.style?.fitRhythm === 1.08
    && presentationConflictMigration.hidden?.includes("entry-old")
    && presentationConflictMigration.hidden?.includes("entry-new")
    && presentationConflictMigration.schools?.includes("school-old")
    && presentationConflictMigration.schools?.includes("school-new"),
  "旧键与新键冲突时，新设置优先且旧独有字段与隐藏项不丢"
);
const legacyPortfolioMerge = await page.evaluate(() => {
  const { sync } = window.__s;
  const text = "林一帆\n产品经理｜星澜科技\n- 负责产品规划与交付。";
  const local = {
    v: 2, savedAt: "2026-08-20T08:00:00.000Z", touched: true,
    opportunities: [], stories: [], bullets: {}, removed: {},
    resumeText: text,
    resumeUpdatedAt: "2026-08-20T08:00:00.000Z",
    resumeSets: [
      { id: "rs-base", name: "基础简历", text, at: "2026-08-20T08:00:00.000Z" },
      { id: "rs-product", name: "产品方向", text: text.replace("产品经理", "AI 产品经理"), at: "2026-08-21T08:00:00.000Z" },
      { id: "rs-archive", name: "研究方向", text: text.replace("产品经理", "研究员"), at: "2026-08-19T08:00:00.000Z", archivedAt: "2026-08-19T08:00:00.000Z" },
    ],
    activeSetId: "rs-base",
    sheetStyles: {
      "master:rs-base": { font: "sans", size: 10, lh: 1.45, pad: 16, accent: "forest", justify: true },
    },
  };
  const remote = {
    jobs: [], docs: [],
    profile: {
      v: 2, stories: [], bullets: {}, removed: {}, resumeText: text,
      resumeUpdatedAt: "2026-08-20T08:00:00.000Z",
    },
  };
  const merged = sync.merge(local, remote).merged;
  return {
    ids: merged.resumeSets?.map((item) => item.id),
    style: merged.sheetStyles?.["master:rs-base"],
  };
});
ok(
  legacyPortfolioMerge.ids?.length === 3 && legacyPortfolioMerge.style?.lh === 1.45,
  "v2 多份简历与旧云端基础版合并后仍保留全部副本和本地版式"
);

console.log("\n生成后的文档独立保存，基础版修改不改变语言版或岗位版");
const independentDocuments = await page.evaluate(() => {
  const store = window.__s.store;
  const original = "林一帆\n产品经理\n\n个人总结\n基础版原始内容\n";
  store.replaceWorkspace({ v: 3, touched: true, savedAt: "2026-08-16T16:00:00Z", opportunities: [], stories: [], bullets: {}, removed: {},
    resumeSets: [{ id: "independent-base", kind: "base", language: "zh", name: "基础简历", text: original, revision: 1, at: "2026-08-16T16:00:00Z" }], activeSetId: "independent-base" });
  const source = store.currentResumeIdentity();
  store.setResumeTranslation("en", { id: "independent-en", text: "Lin Yifan\nProduct Manager\n\nSummary\nAn independent English document.", at: "2026-08-16T16:01:00Z", src: "original-source", pendingReview: [] }, source.id);
  store.setTailored("independent-job", { summary: "岗位版独立摘要", summaryWhy: "", bullets: [], cannotCover: [], src: "original-source" }, source, original, null);
  const before = JSON.stringify(store.getWorkspace().resumeSets.filter(item => item.id !== source.id));
  store.setResumeText(original.replace("基础版原始内容", "中文新增内容"), "replace", "zh");
  const after = store.getWorkspace();
  const otherDocumentsUnchanged = before === JSON.stringify(after.resumeSets.filter(item => item.id !== source.id));
  const currentChinese = store.currentResumeText();
  store.switchResumeSet("independent-en");
  store.setResumeText("Lin Yifan\nAn explicitly updated English document.", "edited", "en");
  const englishUpdateLeavesChinese = store.getWorkspace().resumeSets.find(item => item.id === source.id).text === currentChinese;
  const legacy = JSON.parse(JSON.stringify(store.getWorkspace()));
  const base = legacy.resumeSets.find(item => item.id === source.id);
  base.syncConflicts = [{ id: "legacy-language", field: "language", mine: "zh", theirs: "en", at: base.at }];
  base.sourceSnapshotText = "old tracking snapshot";
  const normalized = store.normalizeResumeState(legacy);
  const retired = normalized.resumeSets.find(item => item.id === source.id);
  return { otherDocumentsUnchanged, englishUpdateLeavesChinese,
    retiredTracking: !retired.syncConflicts?.length && !("sourceSnapshotText" in retired),
    retirementKeepsContent: retired.text === base.text && retired.language === "zh",
    normalizationPure: base.sourceSnapshotText === "old tracking snapshot",
  };
});
for (const [name, passed] of Object.entries(independentDocuments)) ok(passed, `文档独立性：${name}`);

console.log("\n云端遗留密钥绝不重新落回本机");
r = await run(有本地, 云端, { provider: "deepseek", byProvider: { deepseek: { key: "  " } } });
ok(
  r.backendAfter?.byProvider?.deepseek?.key?.trim() === "",
  "本机没有可用密钥时也不从云端接回历史密钥"
);

console.log("\n云端什么都没有时不该把本地清空");
r = await run(有本地, { jobs: [], profile: null }, null);
ok(currentResume(r.merged)?.text.includes("刚在这台改的"), "本地简历还在");
ok(r.merged.profile?.name === "林一帆", "本地资料还在");
ok(r.merged.resumeVersions?.length === 1, "本地版本还在");

console.log("\n简历正文按正式保存时间合并，明确清空也不会复活");
r = await run(
  { ...有本地, resumeText: "这台旧稿", resumeUpdatedAt: "2026-08-09T00:00:00.000Z" },
  {
    jobs: [],
    profile: {
      ...云端.profile,
      resumeText: "另一台刚保存的新稿",
      resumeUpdatedAt: "2026-08-10T00:00:00.000Z",
    },
  },
  null
);
ok(currentResume(r.merged)?.text === "另一台刚保存的新稿", "较新的云端正文能覆盖旧工作副本");
ok(currentResume(r.merged)?.at === "2026-08-10T00:00:00.000Z", "采用云端正文时同步其保存时间");
r = await run(
  { ...有本地, resumeText: "", resumeUpdatedAt: "2026-08-11T00:00:00.000Z" },
  云端,
  null
);
ok(currentResume(r.merged)?.text === "", "本地明确清空比云端旧正文新，不会被补回来");

console.log("\n头像上传与删除使用同一条时间线，旧照片不会在自动同步后复活");
const 旧头像 = { src: "data:image/webp;base64,b2xk", shape: "circle" };
const 新头像 = { src: "data:image/webp;base64,bmV3", shape: "square" };
r = await run(
  { ...有本地, avatar: 新头像, avatarUpdatedAt: "2026-08-12T00:00:00.000Z" },
  {
    jobs: [],
    profile: { ...云端.profile, avatar: 旧头像, avatarUpdatedAt: "2026-08-11T00:00:00.000Z" },
  },
  null
);
ok(r.merged.avatar?.src === 新头像.src, "新上传头像不被云端旧头像覆盖");
r = await run(
  { ...有本地, avatarUpdatedAt: "2026-08-13T00:00:00.000Z" },
  {
    jobs: [],
    profile: { ...云端.profile, avatar: 旧头像, avatarUpdatedAt: "2026-08-11T00:00:00.000Z" },
  },
  null
);
ok(!r.merged.avatar, "本地删除墓碑阻止旧头像复活");
ok(r.merged.avatarUpdatedAt === "2026-08-13T00:00:00.000Z", "头像删除墓碑跟着合并结果保留");
r = await run(
  { ...有本地, avatar: 旧头像, avatarUpdatedAt: "2026-08-11T00:00:00.000Z" },
  {
    jobs: [],
    profile: { ...云端.profile, avatarUpdatedAt: "2026-08-14T00:00:00.000Z" },
  },
  null
);
ok(!r.merged.avatar, "另一台较新的删除同样会清掉本机旧头像");

/* ============================================================================
   云端还留着 V1 时代的岗位行
   ----------------------------------------------------------------------------
   两版共用 gr_jobs 这一张表，而 V1 一岗一行写的是 `{slug, meta, job, rounds}`——
   主键叫 slug，整条没有 id。V2 拉回来直接当机会用，再推回去时 `slug: o.id` 是空的，
   gr_jobs 的 slug 非空约束当场拒掉（PostgreSQL 23502），整轮同步就断在这一步：
   排在后面的大件和账号那一包全都推不上去。2026.08.16 线上，这个账号连着几天什么
   都同步不了，界面上只有一行红字。
   ============================================================================ */
console.log("\n云端 V1 时代的岗位行：认得下来，也推得回去");
const V1_JOB = {
  slug: "xinglan-ai-pm",
  meta: { company: "星澜科技", role: "AI 产品经理", status: "interviewing", updated: "2026-06-10" },
  job: { path: "jobs/xinglan-ai-pm/job.md", content: "负责 AI 产品的规划与落地。" },
  rounds: [{ path: "jobs/xinglan-ai-pm/rounds/r1-debrief.md", type: "debrief", round: 1, content: "# 一面复盘\n聊了推荐策略线。" }],
};
const v1 = await page.evaluate(
  (remote, local) => {
    const { sync, store } = window.__s;
    /* 第一轮把云端那行合进来、落盘——补形状是在落盘那一道做的。 */
    store.replaceWorkspace(sync.merge(local, remote).merged);
    const saved = store.getWorkspace();
    /* 第二轮才是真正会往回推的那一轮：本地这条已经带着 id 了，云端那行还是老样子。 */
    const again = sync.merge(saved, remote);
    const mine = saved.opportunities.find((o) => o.id === "xinglan-ai-pm");
    return {
      ids: saved.opportunities.map((o) => o.id),
      company: mine?.company,
      jd: mine?.jd ?? "",
      rounds: mine?.rounds?.length ?? 0,
      pushSlugs: again.toPush.map((o) => o.id),
    };
  },
  { jobs: [{ slug: V1_JOB.slug, data: V1_JOB, updated_at: "2026-06-10T00:00:00Z" }], profile: null },
  空本地
);
ok(v1.ids.length === 1 && v1.ids.every(Boolean), "落盘之后每条机会都带着 id", v1.ids.join(",") || "一条都没有");
ok(v1.company === "星澜科技", "公司名从 meta 里翻译过来了", v1.company ?? "空的");
ok(v1.jd.includes("AI 产品的规划") && v1.rounds === 1, "JD 原文和那一轮复盘都没丢", `jd ${v1.jd.length} 字 / ${v1.rounds} 轮`);
ok(
  v1.pushSlugs.length === 1 && v1.pushSlugs.every(Boolean),
  "推回去那一包的 slug 都不为空——空的会被 gr_jobs 当场拒掉，整个账号从此断同步",
  v1.pushSlugs.join(",") || "空的"
);

/* 合并对了不等于推上去的对：这两段代码分开写，很容易只改一头。
   推那一段没有返回值可断言，所以直接读源文件——开发服务器给的是转译过的 JS，
   TypeScript 的类型标注在那儿已经没了，正则对不上（第一版就是这么错的）。 */
console.log("\n推上去的那一包要带齐这几样（否则换台设备照样丢）");
const srcText = readFileSync(join(ROOT, "app-v2", "src", "lib", "sync.ts"), "utf8");
const pushBlock = srcText.slice(srcText.indexOf("const profile: ProfileData"), srcText.indexOf("const profileResponse = await rest"));
ok(pushBlock.length > 40, "找得到构造那一包的地方", `${pushBlock.length} 字`);
ok(
  /toPush\.filter\(\(o\) => o\.id\)/.test(srcText),
  "推岗位那一步先滤掉没有 slug 的（一条坏数据不许掐断整条同步链）"
);
ok(
  (srcText.match(/body: stringifyCloudJson\(/g) ?? []).length >= 3
    && srcText.includes("jobRows.map")
    && srcText.includes("docsToPush.map")
    && srcText.includes('rest("rpc/gr_profile_cas"')
    && srcText.includes("p_next_data: profile")
    && srcText.includes("p_expected_updated_at: remote.profileUpdatedAt"),
  "机会、文档和账号档案三类写入共用同一道 PostgreSQL JSON 清洗边界"
);
ok(
  srcText.includes("p_expect_exists: !!remote.profileExists")
    && !/rest\(`gr_profile\?\$\{expected\}/.test(srcText),
  "账号档案写入由 PostgreSQL RPC 原子 CAS，不再用 REST PATCH 模拟事务"
);
ok(
  srcText.includes("profileWriteConfirmed(written, profile)"),
  "账号档案写入必须用同一条 JSON 边界核对服务端回执，不能退回原始字段逐项比较"
);
for (const f of ["resumeSets", "resumeVersions", "avatarUpdatedAt", "hiddenSchoolTags", "profile:", "prefs", "mailSeen", "notifRead"]) {
  ok(pushBlock.includes(f), `推上去的那一包带了 ${f.replace(":", "")}`);
}
ok(!pushBlock.includes("resumeTranslations:"), "推送包不再写回旧译文字段");
ok(!pushBlock.includes("resumeText:") && !pushBlock.includes("resumeUpdatedAt:"), "推送包不再制造顶层正文镜像");
ok(!pushBlock.includes("backend"), "推上去的账号档案不含历史模型密钥");

/* ============================================================================
   账号级偏好：整包比时间戳，新的赢
   ----------------------------------------------------------------------------
   这一段是 2026.08.14 补的。在这之前头像、外观、界面语言一个字没上云，换台设备
   登录全是默认值。规则不能沿用工作区的“按设备工作副本择优”——偏好的默认值不是空值，
   本地永远「有」，那样新设备永远拿不到云端那份。
   ============================================================================ */
console.log("\n账号级偏好：谁的时间戳新算谁的");
const P = (keys, at) => ({ keys, at });
const 云端偏好 = P({ gr_prefs: '{"theme":"dark","meAvatar":"pixelArt"}', gr_lang: "en" }, "2026-08-14T10:00:00.000Z");
const 本地偏好新 = P({ gr_prefs: '{"theme":"light"}', gr_lang: "zh" }, "2026-08-14T12:00:00.000Z");
const 本地偏好旧 = P({ gr_prefs: '{"theme":"light"}', gr_lang: "zh" }, "2026-08-14T08:00:00.000Z");
const 没戳的本地 = P({ gr_prefs: '{"theme":"system"}' }, undefined);

const pm = (l, r) =>
  page.evaluate((a, b) => {
    const out = window.__s.prefs.mergeAccountPrefs(a, b);
    return { take: out.take, keys: out.prefs.keys, at: out.prefs.at };
  }, l, r);

let p = await pm(本地偏好新, 云端偏好);
ok(p.take === "local" && p.keys.gr_lang === "zh", "这台刚改过，赢", p.take);
p = await pm(本地偏好旧, 云端偏好);
ok(p.take === "remote" && p.keys.gr_lang === "en", "另一台后改的，赢", p.take);
ok(
  p.keys.gr_prefs === '{"theme":"dark","meAvatar":"pixelArt"}',
  "整包一起换，不逐字段挑——挑出来的是两台都没选过的第三种样子",
  p.keys.gr_prefs
);
p = await pm(没戳的本地, 云端偏好);
ok(
  p.take === "remote" && p.keys.gr_lang === "en",
  "这台从没经手过偏好（老存档 / 新设备）：拿云端那份。这一条要是错了，换设备就等于没同步",
  p.take
);
p = await pm(没戳的本地, null);
ok(p.take === "local" && p.keys.gr_prefs === '{"theme":"system"}', "云端还什么都没有时不清空本地");
p = await pm(本地偏好新, P({ gr_lang: "en" }, undefined));
ok(p.take === "local", "云端那份来路不明（没时间戳）：让位给有据可查的这一份", p.take);

console.log("\n老存档：第一次读不打时间戳，所以让得动云端那份");
const first = await page.evaluate(() => {
  localStorage.removeItem("gr_prefs_seen");
  localStorage.removeItem("gr_prefs_at");
  localStorage.setItem("gr_prefs", '{"theme":"dark","paper":"warm"}');
  const a = window.__s.prefs.takeAccountPrefs();
  // 第二次读：没人动过，还是不该凭空长出时间戳
  const b = window.__s.prefs.takeAccountPrefs();
  // 他在这台上改了一下，这次才该有戳
  localStorage.setItem("gr_prefs", '{"theme":"light","paper":"cool"}');
  const c = window.__s.prefs.takeAccountPrefs();
  return { a, b, c };
});
ok(!first.a.at, "老存档第一次读没有时间戳", String(first.a.at));
ok(first.a.keys.gr_prefs === '{"theme":"dark","paper":"warm"}', "老存档的内容原样带着，没被清掉");
ok(!first.b.at, "没人动过就不会凭空长出时间戳", String(first.b.at));
ok(!!first.c.at, "在这台上改过之后才打戳", first.c.at ?? "没有");

console.log("\n云端赢的那一包要真落到本机，界面才跟着变");
const applied = await page.evaluate(() => {
  localStorage.setItem("gr_lang", "zh");
  let told = 0;
  const off = window.__s.prefs.onAccountPrefsChange(() => told++);
  window.__s.prefs.applyAccountPrefs({ keys: { gr_lang: "en" }, at: "2026-08-14T10:00:00.000Z" });
  const lang = localStorage.getItem("gr_lang");
  const at = localStorage.getItem("gr_prefs_at");
  off();
  localStorage.setItem("gr_lang", "zh");
  return { lang, at, told };
});
ok(applied.lang === "en", "语言写进本机了", applied.lang ?? "");
ok(applied.at === "2026-08-14T10:00:00.000Z", "云端那个时间戳也认下来了，不然下次同步会把它原样推回去", applied.at ?? "");
ok(applied.told === 1, "落地之后通知了界面", String(applied.told));

/* ============================================================================
   大件：对话、定制简历、找岗位结果一件一行
   ============================================================================ */
console.log("\n大件一件一行：各比各的时间戳");
/* 对话状态显式传进去，不靠模块里那份：开发服务器热更新之后同一个模块会有两份实例，
   这边 import 到的和 merge 里 import 到的不是同一份（URL 上多一个 ?t=…）。 */
const docRun = (local, remote, chat = { v: 1, cur: null, threads: [], removed: {} }) =>
  page.evaluate(
    (l, r, c) => {
      const out = window.__s.sync.merge(l, r, c);
      return {
        resumeSets: out.merged.resumeSets ?? [],
        resumeVersions: out.merged.resumeVersions ?? [],
        jobSearch: out.merged.jobSearch,
        chat: out.chat,
        push: out.docsToPush.map((d) => `${d.kind}/${d.key}`),
        del: out.docsToDelete.map((d) => `${d.kind}/${d.key}`),
      };
    },
    local,
    remote,
    chat
  );
const jobOf = (result, opportunityId) => result.resumeSets.find(
  (item) => item.kind === "job" && item.opportunityId === opportunityId
);

const 带定制 = {
  ...空本地,
  touched: true,
  tailored: { "opp-1": { text: "本地岗位正文", summary: "本地这版", summaryWhy: "", bullets: [], cannotCover: [], decisions: {}, revision: 1, at: "2026-08-14T09:00:00.000Z" } },
};
let d = await docRun(带定制, {
  jobs: [],
  profile: null,
  docs: [
    { kind: "tailor", key: "opp-1", data: { text: "云端岗位正文", summary: "云端那版", summaryWhy: "", bullets: [], cannotCover: [], decisions: {}, revision: 1, at: "2026-08-14T11:00:00.000Z" } },
    { kind: "tailor", key: "opp-2", data: { text: "另一台岗位正文", summary: "另一台改的", summaryWhy: "", bullets: [], cannotCover: [], decisions: {}, revision: 1, at: "2026-08-14T11:00:00.000Z" } },
  ],
});
ok(jobOf(d, "opp-1")?.tailoring?.summary === "云端那版", "同一条机会两边都改过，新的赢", jobOf(d, "opp-1")?.tailoring?.summary ?? "没了");
ok(!!jobOf(d, "opp-2"), "另一台上改的那一版拉下来了");
ok(
  d.resumeVersions.some((version) => version.setId === jobOf(d, "opp-1")?.id && version.text === "本地岗位正文"),
  "并发岗位稿把较旧正文保进统一版本历史"
);
ok(d.del.includes("tailor/opp-1"), "旧岗位稿迁移后清理旧云端行", d.del.join(" ") || "没删");

d = await docRun({ ...带定制, tailored: { ...带定制.tailored, "opp-3": { text: "只在这台的岗位正文", summary: "只在这台", summaryWhy: "", bullets: [], cannotCover: [], decisions: {}, revision: 1, at: "2026-08-14T13:00:00.000Z" } } }, { jobs: [], profile: null, docs: [] });
ok(!!jobOf(d, "opp-3"), "只在这台有的岗位版进入统一文档集合");

console.log("\n删掉的东西不许一同步就复活");
d = await docRun(
  { ...带定制, tailored: {}, removed: { "tailor:opp-1": "2026-08-14T12:00:00.000Z" } },
  { jobs: [], profile: null, docs: [{ kind: "tailor", key: "opp-1", data: { summary: "云端那版", bullets: [], cannotCover: [], decisions: {}, at: "2026-08-14T11:00:00.000Z" } }] }
);
ok(!jobOf(d, "opp-1"), "删得比对方最后一次改还晚：真删");
ok(d.del.includes("tailor/opp-1"), "云端那一行也要删掉", d.del.join(" ") || "没删");
d = await docRun(
  { ...带定制, tailored: {}, removed: { "tailor:opp-1": "2026-08-14T10:00:00.000Z" } },
  { jobs: [], profile: null, docs: [{ kind: "tailor", key: "opp-1", data: { summary: "删完又改的", bullets: [], cannotCover: [], decisions: {}, at: "2026-08-14T12:00:00.000Z" } }] }
);
ok(jobOf(d, "opp-1")?.tailoring?.summary === "删完又改的", "对方删完又改过，说明还要用，留下", jobOf(d, "opp-1")?.tailoring?.summary ?? "没了");

console.log("\n找岗位那一轮：新的赢，收进看板的记号取并集");
d = await docRun(
  { ...带定制, jobSearch: { at: "2026-08-14T09:00:00.000Z", terms: ["旧词"], hits: [], taken: { a: true } } },
  {
    jobs: [],
    profile: null,
    docs: [{ kind: "search", key: "last", data: { at: "2026-08-14T11:00:00.000Z", terms: ["新词"], hits: [], taken: { b: true } } }],
  }
);
ok(d.jobSearch.terms[0] === "新词", "另一台后搜的那一轮赢", d.jobSearch.terms[0]);
ok(d.jobSearch.taken.a && d.jobSearch.taken.b, "两台各收进看板的都留住了", Object.keys(d.jobSearch.taken).join(","));

const 同时刻旧搜索 = { at: "2026-08-14T12:00:00.000Z", terms: ["游戏商业化"], hits: [], taken: { a: true } };
d = await docRun(
  {
    ...带定制,
    jobSearch: {
      ...同时刻旧搜索,
      plan: { version: "job-search-plan-v7", id: "plan-1", queries: ["游戏商业化", "game commercialization"] },
      execution: { version: "job-search-execution-v2", id: "exec-1", planId: "plan-1", queue: [], nextIndex: 0 },
      receipts: [],
      sources: [],
    },
  },
  { jobs: [], profile: null, docs: [{ kind: "search", key: "last", data: 同时刻旧搜索 }] },
);
ok(d.push.includes("search/last"), "搜索时间与 taken 相同时，补出的计划、执行队列、回执和来源仍会同步到云端", d.push.join(" "));

console.log("\n首次搜索草稿与正式结果分别同步，不丢精确恢复位置");
const searchRecovery = await page.evaluate(() => {
  const { store, sync, cloudJson } = window.__s;
  const original = store.getWorkspace();
  const blank = { v: store.SCHEMA_VERSION, savedAt: "", touched: true, opportunities: [], stories: [], bullets: {}, resumeSets: [], resumeVersions: [] };
  const chat = { v: 1, cur: null, threads: [], removed: {} };
  const merge = (local, remote) => sync.merge(local, {
    jobs: [], profile: null,
    docs: remote ? [{ kind: "search", key: "last", data: remote }] : [],
  }, chat);
  const equals = cloudJson.sameCloudJson;
  try {
    store.replaceWorkspace(blank);
    const artifact = store.currentResumeArtifact(store.getWorkspace())?.artifactId ?? null;
    const plan = { version: "job-search-plan-v8", id: "first-draft-plan", resumeArtifactId: artifact };
    const execution = {
      version: "job-search-execution-v2", id: "first-draft-exec", planId: plan.id,
      queue: [{ id: "official:fixture:p2", channelId: "fixture-company", sourceCursor: "s1.20.0" }],
      nextIndex: 0, status: "partial", attemptsByUnit: { "official:fixture:p2": 2 },
    };
    const receipts = [{ attemptId: "fixture-attempt-2", planId: plan.id, unitId: "official:fixture:p2", sources: [{ channelId: "fixture-company", cursor: "s1.20.0", status: "network-error" }] }];
    const saved = store.saveJobSearchDraft(["Fixture Product Manager"], [{ id: "fixture-job", company: "Fixture", role: "Product Manager", jd: "完整岗位正文" }], {
      resumeArtifactId: artifact, plan, execution, receipts, sources: receipts[0].sources,
    });
    store.flushSave();
    // Re-enter the same production normalization path used for cached/cloud workspaces.
    store.replaceWorkspace(JSON.parse(JSON.stringify(store.getWorkspace())));
    const local = store.getWorkspace();
    const first = structuredClone(local.jobSearch);
    first.draft.at = "2026-09-08T02:00:00.000Z";
    local.jobSearch = first;
    const firstOut = merge(local);
    const firstPush = firstOut.docsToPush.find((row) => row.kind === "search");
    const remoteOnly = merge(blank, first);
    const echoed = merge(local, firstPush?.data);

    const committed = {
      resultContract: first.resultContract, resumeArtifactId: artifact,
      at: "2026-09-08T01:00:00.000Z", terms: ["Committed target"],
      hits: [{ id: "committed-job", company: "Committed", role: "Product Manager" }],
      plan: { id: "committed-plan", resumeArtifactId: artifact },
      execution: { id: "committed-exec", planId: "committed-plan" },
      receipts: [{ attemptId: "committed-attempt" }], taken: { committed: true },
    };
    const mixed = merge(local, committed).merged.jobSearch;
    const oldDraft = { ...structuredClone(committed), pendingTerms: ["Older draft"], draft: { ...structuredClone(first.draft), at: "2026-09-08T01:30:00.000Z" } };
    const newDraft = { ...structuredClone(committed), pendingTerms: ["Edited after newer checkpoint"], draft: {
      ...structuredClone(first.draft), terms: ["Newer draft"],
      resumeArtifactId: "fixture-other-resume", plan: { id: "other-plan", resumeArtifactId: "fixture-other-resume" },
      execution: { ...structuredClone(execution), id: "other-exec", planId: "other-plan", nextIndex: 1 },
      receipts: [{ attemptId: "other-attempt", planId: "other-plan" }],
      sources: [{ id: "other-source", status: "partial" }],
    } };
    const newer = merge({ ...blank, jobSearch: oldDraft }, newDraft).merged.jobSearch;
    const reverse = merge({ ...blank, jobSearch: newDraft }, oldDraft).merged.jobSearch;
    const completedAfter = { ...structuredClone(committed), at: "2026-09-08T03:00:00.000Z", terms: ["Finished newer search"] };
    const stale = merge({ ...blank, jobSearch: newDraft }, completedAfter).merged.jobSearch;
    const equalTime = merge({ ...blank, jobSearch: newDraft }, { ...completedAfter, at: newDraft.draft.at }).merged.jobSearch;
    const legacy = { ...committed, resultContract: undefined, hits: [{ id: "unverified-legacy-job" }] };
    const mixedContract = merge(local, legacy).merged.jobSearch;

    const large = { ...structuredClone(committed), draft: structuredClone(first.draft) };
    large.hits[0].jd = "中".repeat(130_000);
    large.draft.hits[0].jd = "文".repeat(130_000);
    const before = JSON.stringify(large);
    const compressed = merge({ ...blank, jobSearch: large }).docsToPush.find((row) => row.kind === "search")?.data;
    const checkpoint = (s) => ({ plan: s.plan, execution: s.execution, receipts: s.receipts, sources: s.sources, resumeArtifactId: s.resumeArtifactId });
    return {
      firstDraft: saved && first.at === "" && !!first.draft && first.pendingTerms[0] === "Fixture Product Manager",
      firstTimestamp: firstPush?.updated_at === first.draft.at && Number.isFinite(Date.parse(firstPush.updated_at)),
      remoteOnly: !!remoteOnly.merged.jobSearch && equals(remoteOnly.merged.jobSearch, first) && remoteOnly.docsToPush.length === 0,
      echoed: echoed.docsToPush.length === 0,
      bothKept: mixed.hits[0].id === "committed-job" && mixed.plan.id === "committed-plan"
        && !!mixed.draft && equals(mixed.draft, first.draft) && equals(mixed.pendingTerms, first.pendingTerms) && mixed.taken.committed,
      newerWholeDraft: equals(newer.draft, newDraft.draft) && equals(newer.pendingTerms, newDraft.pendingTerms)
        && equals(newer, reverse) && newer.plan.id === committed.plan.id,
      noResurrection: !stale.draft && !stale.pendingTerms && stale.terms[0] === "Finished newer search"
        && !equalTime.draft && !equalTime.pendingTerms,
      separateContracts: mixedContract.resultContract === first.resultContract && mixedContract.hits.length === 0
        && equals(mixedContract.draft, first.draft),
      compressed: before.length < 700 * 1024 && new TextEncoder().encode(before).byteLength > 700 * 1024
        && !compressed.hits[0].jd && !compressed.draft.hits[0].jd
        && equals(checkpoint(compressed), checkpoint(large)) && equals(checkpoint(compressed.draft), checkpoint(large.draft))
        && compressed.draft.at === large.draft.at && compressed.draft.terms[0] === large.draft.terms[0]
        && JSON.stringify(large) === before,
    };
  } finally {
    store.replaceWorkspace(original);
    store.flushSave();
  }
});
ok(searchRecovery.firstDraft, "真实保存与读档归一保留首次草稿、目标词和空的正式更新时间");
ok(searchRecovery.firstTimestamp, "首次草稿上传使用稳定有效的 draft.at，不向 timestamptz 写空串");
ok(searchRecovery.remoteOnly, "没有本地搜索时，云端只有首次草稿也能完整拉下");
ok(searchRecovery.echoed, "相同草稿云端回执不会被下一轮同步重复上传");
ok(searchRecovery.bothKept, "云端正式结果与本地更新草稿分别保留，不吞掉任何一份身份或恢复入口");
ok(searchRecovery.newerWholeDraft, "相同正式 at 选择更新草稿；计划、回执、执行位置、简历身份整份同行");
ok(searchRecovery.noResurrection, "较新或同毫秒的正式提交阻止旧草稿和旧目标词复活");
ok(searchRecovery.separateContracts, "旧协议岗位不能借当前草稿契约冒充已核验结果，也不能遮住首次恢复");
ok(searchRecovery.compressed, "按 UTF-8 体积裁剪正式与草稿 JD，完整保留检查点且不改写本地正文");

console.log("\n对话：一条线程一行，新的赢，删了不复活");
const 本地线程 = { id: "th-1", title: "这台的", at: "2026-08-14T09:00:00.000Z", msgs: [{ id: "m1", role: "user", text: "在这台问的", at: "2026-08-14T09:00:00.000Z" }] };
const 对话状态 = (threads, removed = {}) => ({ v: 1, cur: threads[0]?.id ?? null, threads, removed });
d = await docRun(
  带定制,
  {
    jobs: [],
    profile: null,
    docs: [
      { kind: "chat", key: "th-1", data: { ...本地线程, title: "另一台改的", at: "2026-08-14T11:00:00.000Z" } },
      { kind: "chat", key: "th-2", data: { id: "th-2", title: "另一台开的", at: "2026-08-14T11:00:00.000Z", msgs: [{ id: "m2", role: "user", text: "另一台问的", at: "2026-08-14T11:00:00.000Z" }] } },
    ],
  },
  对话状态([本地线程])
);
ok(d.chat.threads.find((t) => t.id === "th-1")?.title === "另一台改的", "同一条对话两边都说过话，新的赢");
ok(!!d.chat.threads.find((t) => t.id === "th-2"), "另一台开的那条对话拉下来了");

/* 登录首页会先开一条本机空线程，再由应用壳拉云端历史。同步必须把两者并起来并
   保住空线程为当前项；否则用户先看到空白页，网络一回来又被旧对话顶走。 */
const 登录空白线程 = { id: "th-login-blank", title: "", at: "2026-08-14T12:30:00.000Z", msgs: [] };
const 登录后同步 = await page.evaluate((local, blank) => {
  const { sync, chat } = window.__s;
  chat.replaceThreads([blank], {});
  const out = sync.merge(
    local,
    {
      jobs: [],
      profile: null,
      docs: [{ kind: "chat", key: "th-cloud-old", data: {
        id: "th-cloud-old",
        title: "云端历史",
        at: "2026-08-14T11:00:00.000Z",
        msgs: [{ id: "m-cloud", role: "user", text: "以前聊过的内容", at: "2026-08-14T11:00:00.000Z" }],
      } }],
    },
    chat.getChat()
  );
  chat.replaceThreads(out.chat.threads, out.chat.removed);
  const state = chat.getChat();
  return {
    current: state.cur,
    blank: state.threads.find((thread) => thread.id === blank.id)?.msgs.length,
    history: state.threads.some((thread) => thread.id === "th-cloud-old"),
    pushedBlank: out.docsToPush.some((row) => row.kind === "chat" && row.key === blank.id),
  };
}, 带定制, 登录空白线程);
ok(登录后同步.current === 登录空白线程.id && 登录后同步.blank === 0, "登录空白页在首轮云同步后仍是当前对话");
ok(登录后同步.history, "首轮同步仍把云端历史带回切换列表");
ok(!登录后同步.pushedBlank, "没说过话的登录空白页不占云端记录");

// 删了之后：删除时间比对方最后一次说话晚，才轮得到真删
d = await docRun(
  带定制,
  { jobs: [], profile: null, docs: [{ kind: "chat", key: "th-1", data: 本地线程 }] },
  对话状态([], { "th-1": "2026-08-14T10:00:00.000Z" })
);
ok(!d.chat.threads.find((t) => t.id === "th-1"), "这台删掉的对话，同步之后没有复活");
ok(d.del.includes("chat/th-1"), "云端那一行也要删掉", d.del.join(" ") || "没删");

// 反过来：删完对方又说过话，说明那条还在用，留下
d = await docRun(
  带定制,
  { jobs: [], profile: null, docs: [{ kind: "chat", key: "th-1", data: { ...本地线程, at: "2026-08-14T12:00:00.000Z" } }] },
  对话状态([], { "th-1": "2026-08-14T10:00:00.000Z" })
);
ok(!!d.chat.threads.find((t) => t.id === "th-1"), "删完对方又说过话，那条留下");

/* 真删这件事得走 removeThread 才算数：光在列表里拿掉不留记号，另一台一同步就复活。 */
const marked = await page.evaluate((t) => {
  window.__s.chat.replaceThreads([t], {});
  window.__s.chat.removeThread(t.id);
  const st = window.__s.chat.getChat();
  window.__s.chat.replaceThreads([], {});
  return { threads: st.threads.length, mark: st.removed?.[t.id] ?? null };
}, 本地线程);
ok(marked.threads === 0 && !!marked.mark, "删一条对话会留下删除记号", marked.mark ?? "没有");

console.log("\ngr_docs 那张表还没建时，别把机会和简历一起拖垮");
d = await docRun(带定制, { jobs: [], profile: null, docs: null });
ok(d.push.length === 0 && d.del.length === 0, "表不在就一行都不推", `${d.push.length} 推 / ${d.del.length} 删`);
ok(!!jobOf(d, "opp-1"), "本地那份岗位版原样留着，不当成「云端删掉了」");

console.log("\n对话经过真实 jsonb 键序往返后必须收敛");
const chatConvergence = await page.evaluate(() => {
  const { sync, chat, store } = window.__s;
  const reorder = (v) => Array.isArray(v) ? v.map(reorder) : v && typeof v === "object"
    ? Object.fromEntries(Object.keys(v).sort((a, b) => a.length - b.length || a.localeCompare(b)).map(k => [k, reorder(v[k])])) : v;
  let thread = { id: "egress-thread", title: "已完成对话", at: "2026-09-01T00:00:00.000Z",
    msgs: [{ id: "egress-user", turnId: "turn-egress", role: "user", text: "测试", at: "2026-09-01T00:00:00.000Z" },
      { id: "egress-assistant", turnId: "turn-egress", role: "assistant", state: "completed", text: "完成", at: "2026-09-01T00:00:00.000Z" }] };
  thread = chat.mergeChatThreads(thread, thread);
  let local = store.getWorkspace();
  let remoteThread = reorder(thread);
  const writes = [];
  const timestamps = [];
  for (let i = 0; i < 4; i++) {
    const result = sync.merge(local, { jobs: [], profile: null, docs: [{kind: "chat", key: thread.id, data: remoteThread, updated_at: remoteThread.at}] }, { v: 2, cur: thread.id, threads: [thread], removed: {} });
    writes.push(result.docsToPush.filter(r => r.kind === "chat").length);
    thread = result.chat.threads.find(t => t.id === thread.id);
    timestamps.push(thread.at);
    remoteThread = reorder(thread);
    local = result.merged;
  }
  chat.replaceThreads([thread], {});
  const before = chat.getVersion();
  chat.replaceThreads([reorder(thread)], {});
  return { writes, timestamps, notifications: chat.getVersion() - before };
});
ok(chatConvergence.writes.every(n => n === 0), "未编辑的对话多轮同步不再上传", JSON.stringify(chatConvergence.writes));
ok(new Set(chatConvergence.timestamps).size === 1 && chatConvergence.timestamps[0] === "2026-09-01T00:00:00.000Z", "字段顺序变化不生成新的线程时间戳");
ok(chatConvergence.notifications === 0, "同一份云端对话不重复写盘和广播给其他标签页", String(chatConvergence.notifications));

console.log("\n经历候选与结果回执随同一工作区合并");
const storyDraftSync = await page.evaluate(() => {
  const { sync, store } = window.__s;
  const source = { artifactId: "resume-draft@r1", documentId: "resume-draft", revision: 1, label: "虚构简历", excerpts: [], text: "虚构经历来源。" };
  const draft = { id: "draft-sync", source, operationId: "draft-sync-operation", status: "review", candidates: [], choices: {}, rejected: 0, updatedAt: "2026-09-17T00:00:00.000Z" };
  const local = { ...store.getWorkspace(), storyImports: [draft] };
  const newer = { ...draft, status: "applied", updatedAt: "2026-09-17T00:01:00.000Z", receipt: { created: [], updated: [], skipped: 0, before: [], after: [] } };
  const remote = { jobs: [], docs: [], profile: { v: 4, stories: [], bullets: {}, removed: {}, storyImports: [newer] } };
  const result = sync.merge(local, remote, { v: 1, cur: "", threads: [], removed: {} });
  const second = sync.merge({ ...local, storyImports: [] }, remote, { v: 1, cur: "", threads: [], removed: {} });
  return { state: result.merged.storyImports[0].status, source: result.merged.storyImports[0].source.text, newDevice: second.merged.storyImports[0].id };
});
ok(storyDraftSync.state === "applied", "较新的经历提交回执不会被旧候选覆盖");
ok(storyDraftSync.source === "虚构经历来源。", "来源快照与候选身份不拆散合并");
ok(storyDraftSync.newDevice === "draft-sync", "新设备通过同一工作区合并拿到候选产物");

await page.close();
await context.close();
if (own) await browser.close();
else browser.disconnect();
if (devServer) await devServer.close();
console.log(fails.length ? `\n同步验收不通过，${fails.length} 条：\n` + fails.map((f) => "  - " + f).join("\n") : "\n同步验收通过。");
process.exit(fails.length ? 1 : 0);
