/* ============================================================================
   弹窗
   ----------------------------------------------------------------------------
   两个按钮就够：把这一页先收下、打开 Greenroom。

   为什么要有「先收下」——他正在邮箱里或者一个招聘页面上，这时候切走去开 Greenroom
   会打断他。收下就是把这一页的文字存进扩展本地，等他下次打开 Greenroom 时一起处理。
   平时真正的入口在 Greenroom 里（那边能直接叫扩展去读，不必先来这里点一遍）。

   代填不在这里给入口，是有意的：代填要一条机会、要他的简历和基本信息，那些只有
   Greenroom 那边有。而且这件事该由他在一条具体的机会上发起，不该变成「随手点一下
   就替我填」——那正是「无人值守批量投递」的开头。
   ============================================================================ */

const APP_URLS = ["https://greenroom.ungetsu.net/app/pipeline"];

const $ = (id) => document.getElementById(id);

const KIND_TEXT = {
  mail: "邮箱页面",
  ats: "招聘页面",
  other: "普通网页",
};

/* 「收下这一页」这颗按钮在不同页面上说不同的话。
   原来它固定写「保存本页」——在一个普通网页上，用户不知道保存了有什么用；而在
   Greenroom 自己的页面上它更是毫无意义，却仍然是那颗最显眼的绿按钮。现在按页面说人话：
   招聘页收入管线、邮箱页读取投递进展，其余的才叫「保存本页」，而且降为次要。 */
const COLLECT_TEXT = {
  ats: "收入管线",
  mail: "读取投递进展",
  other: "保存本页",
};

/** 当前这一页是不是 Greenroom 自己。在自己的页面上「收下这一页」没有任何意义 */
function isOwnPage(url = "") {
  try {
    return new URL(url).origin === "https://greenroom.ungetsu.net";
  } catch {
    return false;
  }
}

function send(cmd, args = {}) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ cmd, args }, (res) => {
      resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : res);
    });
  });
}

function say(text, ok = false) {
  const el = $("msg");
  el.textContent = text;
  el.className = ok ? "msg is-ok" : "msg";
  el.hidden = !text;
}

async function init() {
  $("ver").textContent = chrome.runtime.getManifest().version;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const usable = !!tab && /^https?:\/\//i.test(tab.url || "");

  /* 当前页归哪一类，问后台要——分类规则只写在后台一处，别两边各写一份 */
  const res = await send("tabs", {});
  const me = res?.ok ? (res.data.items || []).find((x) => x.id === tab?.id) : null;
  const kind = me?.kind || "other";

  $("kind").textContent = usable ? KIND_TEXT[kind] : "无法读取本页";
  $("kind").className = "kind" + (kind === "other" ? "" : " is-hit");
  $("title").textContent = tab?.title || "";

  /* 没授权就把这件事摆在最上面，并且把下面那颗动作按钮按住——让他点一颗必然失败的
     按钮、再回一句「读取失败」，是把成因藏起来。 */
  const acc = await send("access", {});
  const granted = acc?.ok ? !!acc.data.granted : true;
  $("need").hidden = granted;

  /* 主次跟着「此刻哪件事才是对的」走，不写死。
     在 Greenroom 自己的页面上收这一页毫无意义，那颗按钮直接不出现；招聘页和邮箱页上
     收下这一页是他真正想做的事，那就让它当主按钮；普通网页两头都不是，主按钮让给
     「打开 Greenroom」——那是几乎永远正确的下一步。 */
  const own = isOwnPage(tab?.url || "");
  const worth = usable && !own && (kind === "ats" || kind === "mail");
  $("collect").hidden = own || !usable;
  $("collect").textContent = COLLECT_TEXT[kind] || COLLECT_TEXT.other;
  $("collect").className = "btn" + (worth ? " primary" : "");
  $("collect").disabled = !usable || !granted;
  $("open").className = "btn" + (worth ? "" : " primary");

  const hello = await send("hello", {});
  const n = hello?.ok ? hello.data.queued : 0;
  if (n) {
    $("queued").textContent = `已保存 ${n} 个页面，打开 Greenroom 时一并导入。`;
    $("queued").hidden = false;
  }
}

$("needgo").addEventListener("click", async () => {
  /* 授权框只认扩展自己页面里的点击，弹窗里点不出来——所以这里开那张授权页。
     开完就把弹窗关掉：留着它，用户会在两个界面之间来回猜该看哪一个。 */
  await send("askAccess", {});
  window.close();
});

$("collect").addEventListener("click", async () => {
  $("collect").disabled = true;
  say("正在读取本页……");
  const res = await send("collect", {});
  if (res?.ok) {
    say(`已保存。共 ${res.data.queued} 个页面待处理，打开 Greenroom 时一并导入。`, true);
    $("queued").hidden = true;
  } else {
    say(res?.error === "unsupported" ? "无法读取本页：浏览器不允许在此类页面运行扩展。" : "读取失败：" + (res?.error || "未知原因"));
    $("collect").disabled = false;
  }
});

$("open").addEventListener("click", async () => {
  /* 已经开着就切过去，没开着才新开——不要每次点都多一个标签页 */
  const all = await chrome.tabs.query({});
  const open = all.find((tb) => APP_URLS.some((u) => (tb.url || "").startsWith(u.replace("/app/pipeline", ""))));
  if (open) {
    await chrome.tabs.update(open.id, { active: true });
    await chrome.windows.update(open.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: APP_URLS[0] });
  }
  window.close();
});

void init();
