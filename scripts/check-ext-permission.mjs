#!/usr/bin/env node
/* 助手的权限形态检查。
 * ----------------------------------------------------------------------------
 * 守三条：
 *   1. 装上那一刻，扩展**要不到任何网页的访问权**——`<all_urls>` 必须写在可选权限里。
 *      写回必选权限的话，浏览器会在安装时要求「读取和更改你在所有网站上的数据」，
 *      装机流失就是从这句话开始的，应用商店审核也会因此问得更细。
 *   2. 没授权时，要动页面的那几条命令一律回 `need-permission` 这个词，而不是含糊的失败。
 *      界面靠它决定给「去允许」那颗按钮，而不是报一句「读不到」。
 *   3. **产品那边喊得出的命令，后台这边都得认。** 少一条的症状是那一整个功能悄悄失灵：
 *      applyNext / applyEnter / applyStage 三条曾经在 ext.ts 里调、在 NEEDS_ACCESS 里
 *      列着、页面侧函数也写好并 import 进了 background.js，唯独没进命令表，于是多页
 *      翻页、岗位页进申请表、舞台绿光三件事在真浏览器里一件都不发生，而所有卡口全绿——
 *      check-apply.mjs 把页面侧函数直接注进页面测，绕开的正是「命令送不送得到」这一层。
 *
 * 怎么测：给后台脚本喂一个假的 chrome，然后把每条命令真的发一遍，看它回什么。
 * 不去真装一个扩展，是因为 Chrome 从 137 起不再认 `--load-extension`（本机 151 上
 * 试过三种写法都装不进去），自动化装不了；而这里要守的两条都在清单和代码里，
 * 喂假 chrome 一样验得到，还不挑机器。
 *
 * 跑法：node scripts/check-ext-permission.mjs
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const EXT = join(ROOT, "extension");
const manifest = JSON.parse(readFileSync(join(EXT, "manifest.json"), "utf8"));

let bad = 0;
const ok = (cond, what, got) => {
  if (cond) console.log(`  ✓ ${what}`);
  else {
    console.log(`  ✗ ${what}${got === undefined ? "" : `　实际：${JSON.stringify(got)}`}`);
    bad++;
  }
};

console.log("一、清单：装上那一刻要不到网页访问权");
{
  ok(!(manifest.host_permissions ?? []).length, "没有必选的网页访问权", manifest.host_permissions);
  ok(
    (manifest.optional_host_permissions ?? []).includes("<all_urls>"),
    "网页访问权写在可选权限里",
    manifest.optional_host_permissions
  );
  /* 内容脚本声明的域名是另一回事：它只注入 Greenroom 自己那几个域名，装的时候就要，
     也只该要这几个。顺手守住「别悄悄扩到别人家去」。 */
  const matches = (manifest.content_scripts ?? []).flatMap((c) => c.matches ?? []);
  ok(
    matches.length > 0 && matches.every((m) => /greenroom|localhost|127\.0\.0\.1/.test(m)),
    "内容脚本只进 Greenroom 自己的域名",
    matches
  );
  for (const f of ["grant.html", "grant.js", "grant.css"]) {
    ok(existsSync(join(EXT, f)), `授权页齐全：${f}`);
  }
}

/* ---- 给后台喂一个假的 chrome ------------------------------------------------- */

let granted = false;
const touched = [];
const note =
  (name) =>
  (...args) => {
    touched.push(name);
    /* 走到这儿说明权限闸没拦住。抛错让断言看得见，而不是悄悄返回一份空数据。 */
    throw new Error(`不该被调到：${name}(${JSON.stringify(args).slice(0, 60)})`);
  };
let onMessage = null;
const store = new Map();
const bucket = {
  get: async (k) => ({ [k]: store.get(k) }),
  set: async (o) => void Object.entries(o).forEach(([k, v]) => store.set(k, v)),
  remove: async (k) => void store.delete(k),
};

globalThis.chrome = {
  runtime: {
    id: "test-extension-id",
    getManifest: () => manifest,
    getURL: (p) => `chrome-extension://test-extension-id/${p}`,
    onMessage: { addListener: (fn) => (onMessage = fn) },
    lastError: null,
  },
  permissions: {
    contains: async () => granted,
    request: async () => granted,
  },
  tabs: {
    query: note("tabs.query"),
    get: note("tabs.get"),
    create: note("tabs.create"),
    remove: note("tabs.remove"),
    onUpdated: { addListener() {}, removeListener() {} },
  },
  scripting: { executeScript: note("scripting.executeScript") },
  storage: { session: bucket, local: bucket },
};

await import(pathToFileURL(join(EXT, "background.js")).href);

if (!onMessage) {
  console.error("后台没有注册消息入口，这个检查没法往下走。");
  process.exit(1);
}

const extensionSender = {
  id: "test-extension-id",
  url: "chrome-extension://test-extension-id/popup.html",
  frameId: 0,
};
const send = (cmd, args = {}, sender = extensionSender) =>
  new Promise((resolve) => {
    const async_ = onMessage({ cmd, args }, sender, resolve);
    /* 返回 true 表示它稍后回复，等 resolve 就行；返回别的说明它当场就回了 */
    if (async_ !== true) resolve({ ok: false, error: "没有异步回复" });
  });

console.log("二、没授权时，动页面的命令说得清是为什么");
{
  for (const cmd of ["tabs", "readTab", "readUrls", "collect", "applyOpen", "applyObserve", "applyDo", "applyStage"]) {
    const r = await send(cmd, { tabId: 1, url: "https://example.com/", n: 0, urls: ["https://example.com/"] });
    ok(r?.ok === false && String(r.error).includes("need-permission"), `${cmd} 回的是「还差一次授权」`, r);
  }
  ok(!touched.length, "一次都没碰到页面", touched);
}

console.log("二点五、伪造来源在权限闸之前就被拒绝");
{
  for (const sender of [
    { id: "test-extension-id", url: "https://evil.greenroom-cqt.pages.dev/app", frameId: 0, tab: { id: 7 } },
    { id: "test-extension-id", url: "http://localhost:5347/app", frameId: 0, tab: { id: 7 } },
    { id: "other-extension", url: "https://greenroom.ungetsu.net/app", frameId: 0, tab: { id: 7 } },
    { id: "test-extension-id", url: "https://greenroom.ungetsu.net/app", frameId: 2, tab: { id: 7 } },
  ]) {
    const r = await send("hello", {}, sender);
    ok(r?.ok === false && r.error === "untrusted-sender", `拒绝 ${sender.url}`, r);
  }
  const prod = await send("hello", {}, {
    id: "test-extension-id",
    url: "https://greenroom.ungetsu.net/app/pipeline",
    frameId: 0,
    tab: { id: 7 },
  });
  ok(prod?.ok === true, "精确生产域顶层 content script 仍可通信", prod);
}

console.log("三、不动页面的命令照常能用");
{
  const hello = await send("hello");
  ok(hello?.ok === true && hello.data.version === manifest.version, "hello 答得上来，版本对得上", hello);
  const access = await send("access");
  ok(access?.ok === true && access.data.granted === false, "问权限状态答「还没有」", access);
}

console.log("四、授权之后不再拦");
{
  granted = true;
  const r = await send("tabs", {});
  ok(r?.ok === false && !String(r.error).includes("need-permission"), "权限闸放行了（往下报的是假 chrome 抛的错）", r);
  ok(touched.includes("tabs.query"), "确实走到了真正干活的那一步", touched);
}

console.log("五、产品喊得出的命令，后台都得认");
{
  /* 命令名从 ext.ts 里现取，不另抄一份清单：抄一份就会跟着漏——漏掉的那条恰恰是
     没人注意到的那条。 */
  const extSrc = readFileSync(join(ROOT, "app-v2/src/lib/ext.ts"), "utf8");
  const called = [...extSrc.matchAll(/\breq(?:<[^<>]*>)?\(\s*\n?\s*"([A-Za-z][A-Za-z0-9_]*)"/g)].map((m) => m[1]);

  /* 解析器自己会悄悄失效：ext.ts 换个写法，这里就一条都取不到，而「零条命令全部通过」
     看起来跟真的通过一模一样。定个下限，取少了先修这个脚本。 */
  ok(new Set(called).size >= 12, `从 ext.ts 取到 ${new Set(called).size} 条命令名（少于 12 条说明写法变了，先修这个脚本）`, [
    ...new Set(called),
  ]);

  /* NEEDS_ACCESS 里列了、命令表里却没有，是同一种漏法的另一半 */
  const bgSrc = readFileSync(join(EXT, "background.js"), "utf8");
  const gated = [...(/const NEEDS_ACCESS = new Set\(\[([\s\S]*?)\]\)/.exec(bgSrc)?.[1] || "").matchAll(/"([A-Za-z][A-Za-z0-9_]*)"/g)].map(
    (m) => m[1]
  );
  ok(gated.length >= 6, `从 background.js 取到 ${gated.length} 条要授权的命令名`, gated);

  for (const cmd of [...new Set([...called, ...gated])].sort()) {
    const r = await send(cmd, { tabId: 1, url: "https://example.com/", n: 0, urls: [], items: [], values: [] });
    ok(!String(r?.error || "").includes("unknown command"), `后台认得 ${cmd}`, r);
  }
}

console.log("六、授权回来能接着原任务走，卡住时能人工接管");
{
  const ui = readFileSync(join(ROOT, "app-v2/src/components/AutoApply.tsx"), "utf8");
  const engine = readFileSync(join(ROOT, "app-v2/src/lib/auto-apply.ts"), "utf8");
  const grant = readFileSync(join(EXT, "grant.js"), "utf8");
  ok(ui.includes("await extAccess()") && ui.includes("attach(ensureAutoApply(o))"), "授权页完成后自动重启并接回原任务");
  ok(ui.includes("ap_step_access") && ui.includes("ap_state_waiting_you"), "右下角面板有五步进度和明确状态");
  ok(engine.includes("takeOver(): Promise<void>") && ui.includes("run.current?.takeOver()"), "不兼容、登录或验证卡住时可打开原网页人工继续");
  ok(grant.includes("正在自动继续") && grant.includes("window.close()"), "授权页明确说明自动继续并自行关闭");
  const observe = readFileSync(join(EXT, "observe.js"), "utf8");
  ok(observe.includes('el.type === "password"') && observe.includes('why: "password"'), "密码字段只识别和拒填，不会写入");
}

if (bad) {
  console.error(`\n助手权限形态检查未通过：${bad} 处。`);
  process.exit(1);
}
console.log("\n助手权限形态检查通过：装上时要不到网页权限，用之前先问，授权页齐全，命令两头对得上。");
