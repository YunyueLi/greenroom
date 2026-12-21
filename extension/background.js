/* ============================================================================
   Greenroom 助手 · 后台
   ----------------------------------------------------------------------------
   这个扩展做两件事：把网页上已经渲染出来的文字取下来交给 Greenroom；以及在招聘网站
   的申请表上，按 Greenroom 给的值把格子填好。判断全在 Greenroom 网页那边做，这里
   不带任何智能——它只认命令白名单上的几条命令，逐条照做。

   为什么要有它：投出去以后的进展散在两个地方——各家邮箱和各公司自己的招聘系统。
   邮箱有几十家，公司招聘系统有上百套，都要求先登录。走接口授权的路只能一家一家接，
   接完还是覆盖不全。而用户的浏览器里本来就登着这些账号，页面上就写着「简历已通过初筛」。
   所以载体选浏览器扩展：用他自己已经打开、已经登录的浏览器，不碰任何账号密码。

   代填是 2026.08 加的，扩展的定位从「只读」变成「能替你动手」。原来那三条纪律里
   「只读渲染出来的文字、不读表单里填的东西」这一条已经不成立了——它现在会写表单。
   照实换成下面四条：

   · **不替他按提交。** 执行器对提交类控件硬拦截，密码、验证码、同意条款与敏感身份项一律跳过。
     填完只能把标签页切到前台交还给他，最后那一下由他自己在页面上按。
   · **只在他点的时候动手。** 没有定时任务，没有后台轮询，没有「设好规则自己跑」。
     每一次代填都由 Greenroom 页面上的一次点击发起，一次只跑一个岗位。
   · **只碰这一次要填的那张表。** 读的是这张表的结构（有哪些格、要填什么），写的是
     他自己在 Greenroom 里的材料。不读 cookie，不读密码管理器，不碰账号密码；
     页面上出现人机验证、或者要先注册账号，就停下来把页面交还给他，不猜不试。
   · **不往外发。** 扩展自己不联网，读到的和填的都只在他的浏览器和那个 Greenroom
     页面之间走。

   权限要老实讲：host_permissions 是 <all_urls>，`scripting` 让它能往页面里注入脚本。
   合起来就是「有能力读任何页面，也有能力在任何页面上填字」。要兼容「任意邮箱 +
   任意公司招聘系统」没有第二种写法——按域名一个个列，列不完，而且每加一家公司都要
   更新扩展。代价明摆着，所以上面四条纪律必须写死在代码里，也必须让用户看得见。
   ============================================================================ */

import { readPageContent } from "./page-content.js";

/* ---- 页面归类：只用来给界面显示，判断错了不影响功能 ------------------------- */

const MAIL_HOSTS = [
  "mail.google.com", "outlook.live.com", "outlook.office.com", "outlook.office365.com", "outlook.com",
  "mail.qq.com", "wx.mail.qq.com", "exmail.qq.com", "mail.163.com", "mail.126.com", "mail.yeah.net",
  "mail.sina.com.cn", "mail.sohu.com", "mail.aliyun.com", "qiye.aliyun.com", "mail.zoho.com",
  "mail.yahoo.com", "mail.proton.me", "app.fastmail.com", "mail.feishu.cn", "mail.larksuite.com",
  "mail.tom.com", "mail.21cn.com", "mail.foxmail.com",
];

const ATS_HOSTS = [
  "zhipin.com", "liepin.com", "lagou.com", "51job.com", "zhaopin.com", "maimai.cn", "nowcoder.com",
  "linkedin.com", "indeed.com", "glassdoor.com",
  "greenhouse.io", "lever.co", "ashbyhq.com", "myworkdayjobs.com", "workday.com", "smartrecruiters.com",
  "taleo.net", "icims.com", "successfactors.com", "workable.com", "bamboohr.com", "jobvite.com",
  "recruitee.com", "teamtailor.com", "personio.de", "moka.cn", "mokahr.com", "beisen.com", "dayee.com",
];

function classify(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return "other";
  }
  const host = u.hostname.toLowerCase();
  const hit = (list) => list.some((h) => host === h || host.endsWith("." + h));
  if (hit(MAIL_HOSTS) || /^(mail|webmail|mail\d)\./.test(host) || /^\/(mail|webmail)\b/.test(u.pathname)) return "mail";
  if (hit(ATS_HOSTS)) return "ats";
  return "other";
}

/* ---- 分组：让他一眼看出哪些标签页是我们在用 --------------------------------- */

/**
 * 把我们开的标签页归进一个自己的分组，染成绿色。
 *
 * 为什么非做不可：代填跑在他自己的浏览器里，我们开的页面和他自己开的页面混在同一条
 * 标签栏上，他分不清哪个是谁的——那就成了「抢他的电脑」。归进一个换了颜色的分组，
 * 界限就回来了：这一格是 Greenroom 在用，其余都是他自己的。
 * （Claude in Chrome 的 tabGroups 权限说明里写的就是这件事，2026.08.18 读的。）
 *
 * 分组失败不影响干活：老版本浏览器没有这套接口，权限没给也会抛错，这里一律咽掉。
 */
const GROUP_TITLE = "Greenroom";

/* 标题写多长：分组标题挤在他自己的标签栏上，写长了会把别的标签挤窄。一个图标加
   四五个字，扫一眼就够。 */
const TITLE_MAX = 24;

async function groupTab(tabId, title) {
  try {
    if (!chrome.tabs.group || !chrome.tabGroups) return null;
    const groupId = await chrome.tabs.group({ tabIds: [tabId] });
    await chrome.tabGroups.update(groupId, {
      title: String(title || GROUP_TITLE).slice(0, TITLE_MAX),
      color: "green",
      collapsed: false,
    });
    return groupId;
  } catch {
    return null;
  }
}

/**
 * 改分组的标题和颜色，把标签栏上那一格当成一行状态来用。
 *
 * 为什么单独做这件事：代填要跑一两分钟，这期间他多半切去干别的了。页面里那一圈绿光
 * 和标牌只有回到那一页才看得见，标签栏上这一格是他切走之后唯一还看得见的东西。写死
 * 一个「Greenroom」等于这一格什么都没说——跑到哪一格、卡住没有、要不要他接手，
 * 三件他最想知道的事全落在他看不见的地方。
 *
 * 颜色也一起换：轮到他动手时转黄，是给余光看的，不必读完那行字就知道该回来了。
 *
 * 改不动一律咽掉：他把这一页拖出了分组、分组被他关了、老浏览器没有这套接口，
 * 都不该让填表停下来。
 */
async function tellGroup(tabId, title, color) {
  try {
    if (!chrome.tabGroups || !title) return;
    const tb = await chrome.tabs.get(tabId);
    if (typeof tb?.groupId !== "number" || tb.groupId < 0) return;
    const patch = { title: String(title).slice(0, TITLE_MAX) };
    if (color) patch.color = color;
    await chrome.tabGroups.update(tb.groupId, patch);
  } catch {
    /* 同 groupTab：报状态失败不该拖累干活 */
  }
}

/* ---- 抓一个标签页 ----------------------------------------------------------- */

/** 页面能不能注入脚本。扩展页、商店页、about: 这些一律不行，先挡掉免得报错 */
function injectable(url = "") {
  return /^https?:\/\//i.test(url) && !/^https:\/\/chrome\.google\.com\/webstore/i.test(url);
}

/* ---- 访问网页的权限 ---------------------------------------------------------
   装上这个扩展的时候，它要不到任何网页的访问权：`<all_urls>` 写在
   optional_host_permissions 里，装的那一下浏览器不会吓人一跳，扩展也确实还什么都读不了。
   等他第一次真的要用（在 Greenroom 里点「代我填」或「从邮件更新进度」）才去要，
   由他在浏览器自己的弹窗上点「允许」。

   为什么不能由网页直接弹这个框：浏览器只认扩展自己的页面里发生的点击，网页里的点击
   不算。所以流程是——网页发现没权限 → 叫扩展开一张自己的小页面（grant.html）→
   他在那张页面上点一下「允许访问网页」→ 浏览器弹原生授权框。中间那一跳省不掉。 */

const ALL_URLS = { origins: ["<all_urls>"] };

/* ---- 装好之后的第一屏 --------------------------------------------------------
   只在「安装」这一下开，升级不开——每次自动更新都弹一张页面出来是骚扰。

   为什么要开：Chrome 装完不给任何提示，用户手上唯一的线索是工具栏那个图标。不开这一
   页，他得自己猜这东西跟 Greenroom 的关系、猜代填从哪儿发起，还会在第一次真用时撞上
   一次「还没授权」。 */
chrome.runtime.onInstalled?.addListener((info) => {
  if (info.reason !== "install") return;
  chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html"), active: true }).catch(() => {});
});

async function hasAccess() {
  try {
    return await chrome.permissions.contains(ALL_URLS);
  } catch {
    return false;
  }
}

/** 要动页面之前先过这一道。没授权就抛一个能被网页认出来的错，别让它变成一句「读不到」 */
async function needAccess() {
  if (await hasAccess()) return;
  throw new Error("need-permission");
}

async function grabTab(tabId) {
  const frames = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: readPageContent,
  });
  const got = frames.map((f) => f.result).filter(Boolean);
  if (!got.length) throw new Error("page-read-empty");
  const top = frames.find((f) => f.frameId === 0)?.result;
  if (!top) throw new Error("page-read-top-frame-missing");
  const content = top.scope === "modal" ? [top] : got;
  const text = [...new Set(content.map((r) => r.text).filter(Boolean))].join("\n\n");
  return {
    url: top.url, title: top.title, text: text.slice(0, 80000),
    contentVersion: 1,
    truncated: text.length > 80000 || content.some((r) => r.truncated),
    settled: content.filter((r) => r.text).every((r) => r.settled),
    frames: got.length,
  };
}

/* ---- 后台打开一个网址读完再关掉 --------------------------------------------- */

/**
 * 公司招聘系统的进度页要这条路：用户不必自己一个个点开，但页面必须真的在他浏览器里
 * 加载过一次——那些站认的是他的登录状态，我们没有也不需要他的账号。
 * 标签页开在后台不激活，统一快照等待可观察的正文稳定，读完关闭自建页。
 */
async function readUrl(url, { timeoutMs = 20000 } = {}) {
  if (!injectable(url)) return { url, error: "unsupported" };
  const tab = await chrome.tabs.create({ url, active: false });
  const tabId = tab.id;
  try {
    await new Promise((resolve) => {
      const done = () => {
        chrome.tabs.onUpdated.removeListener(onUpd);
        clearTimeout(timer);
        resolve();
      };
      const onUpd = (id, info) => {
        if (id === tabId && info.status === "complete") done();
      };
      const timer = setTimeout(done, timeoutMs);
      chrome.tabs.onUpdated.addListener(onUpd);
    });

    const got = await grabTab(tabId);
    const live = await chrome.tabs.get(tabId).catch(() => null);
    return { ...got, url, finalUrl: live?.url || got.url || url };
  } catch (e) {
    return { url, error: String(e?.message || e) };
  } finally {
    await chrome.tabs.remove(tabId).catch(() => {});
  }
}

/* ---- 待办队列：从弹窗收下的页面，等 Greenroom 打开时来取 -------------------- */

const QUEUE_KEY = "gr_queue";

async function pushQueue(item) {
  const { [QUEUE_KEY]: q = [] } = await chrome.storage.local.get(QUEUE_KEY);
  q.push({ ...item, at: new Date().toISOString() });
  await chrome.storage.local.set({ [QUEUE_KEY]: q.slice(-20) });
  await chrome.action.setBadgeText({ text: String(Math.min(q.length, 20)) });
  await chrome.action.setBadgeBackgroundColor({ color: "#1f8a5f" });
}

async function popQueue() {
  const { [QUEUE_KEY]: q = [] } = await chrome.storage.local.get(QUEUE_KEY);
  await chrome.storage.local.set({ [QUEUE_KEY]: [] });
  await chrome.action.setBadgeText({ text: "" });
  return q;
}

async function queueCount() {
  const { [QUEUE_KEY]: q = [] } = await chrome.storage.local.get(QUEUE_KEY);
  return q.length;
}

/* ---- 代填 ------------------------------------------------------------------
   站点 URL 改写与表单就绪检测在 apply.js；整页观察与动作执行由 observe.js 提供。
   所有最终提交由用户自己在页面上完成，执行器对提交类控件硬拦截。 */

import { loadAdapters, putAdapters, dropAdapters, adaptersFor, applyUrl, mergeSpec, pageReady } from "./apply.js";
import { pageStage } from "./stage.js";
import { pageObserve, pageDo } from "./observe.js";
import { mergeObservationFrames } from "./observe-merge.js";

/** 这个网址该用哪几份适配，以及并出来的那份就绪规格 */
async function specFor(url) {
  const all = await loadAdapters();
  const hit = adaptersFor(url, all);
  return { adapters: hit, spec: mergeSpec(hit), formUrl: applyUrl(url, hit) };
}

/** 在这个标签页的所有帧里跑一段，回来的结果带上帧号 */
async function inject(tabId, func, args = []) {
  const res = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func, args });
  const frames = res.filter((r) => r && r.result !== undefined && r.result !== null);
  /* 注入函数若引用了闭包变量，Chrome 会在目标页抛 ReferenceError，并返回一组没有
     result 的帧。把它吞成空数组会让上层误判成「页面没有申请表」；这是代码故障，
     不是页面事实。失败关闭，让运行进入可诊断错误态，绝不伪造 no-form。 */
  if (!frames.length) throw new Error("injected-script-no-result");
  return frames;
}

/** 等表单出来。等不到就如实说等到超时，不假装读到了 */
async function waitReady(tabId, sels, timeoutMs) {
  const until = Date.now() + timeoutMs;
  const bySettle = !(sels || []).length;
  let last = { hit: false, forms: 0, inputs: 0, count: 0 };
  let same = 0;
  while (Date.now() < until) {
    const frames = await inject(tabId, pageReady, [sels]).catch(() => []);
    let best = null;
    for (const f of frames) {
      const r = f.result;
      if (r.hit) return { ok: true, ...r };
      if (!best || (r.count ?? r.inputs) > (best.count ?? best.inputs)) best = r;
    }
    if (best) {
      const now = best.count ?? best.inputs;
      if (bySettle && now > 0 && now === (last.count ?? last.inputs)) {
        if (++same >= 2) return { ok: true, ...best };
      } else {
        same = 0;
      }
      if (now >= (last.count ?? last.inputs)) last = best;
    }
    await new Promise((r) => setTimeout(r, 700));
  }
  return { ok: false, ...last };
}

/* ---- 观察与执行状态 ---------------------------------------------------------- */

const OBS_KEY = (tabId) => `gr_obs_map_${tabId}`;
const OBS_FILL = (tabId) => `gr_obs_fill_${tabId}`;
/* 这一轮代填在这个标签页里写进过东西没有。拦提交那道闸要用：终审页上一个可填控件都
   没有，光数控件判不出「再点一下就交出去了」。记在扩展自己这边而不是由网页传进来，
   是因为装在用户机器上的网页版本我们管不了，而这件事只有扩展自己知道得准。 */
const OBS_WROTE = (tabId) => `gr_obs_wrote_${tabId}`;

async function readObsMap(tabId) {
  const k = OBS_KEY(tabId);
  const { [k]: map = [] } = await chrome.storage.session.get(k);
  return map;
}

/**
 * 把这一页所有帧读成一份清单，全局编号在这里打。
 *
 * 帧按「可填控件的多少」排：申请表那一帧控件最多。嵌在公司官网里的 Greenhouse
 * 就是这个形状——外层那一帧只有一个搜索框，表单在 iframe 里。
 */
async function observeTab(tabId, max = 1000) {
  /* max 必须传进每一帧。只在合并层放宽没有用：pageObserve 早已把第 161 个字段裁掉。 */
  const frames = await inject(tabId, pageObserve, [{ max }]);
  const { map, observation } = mergeObservationFrames(frames, max);
  /* 整页的可填数跟编号表一起记下来。动手那一步要用它拦提交——见 observe.js 的
     pageDo 注释：只按本帧数，iframe 承载的表单会让主帧上的提交键漏过闸门。 */
  await chrome.storage.session.set({ [OBS_KEY(tabId)]: map, [OBS_FILL(tabId)]: observation.fillable });
  return { tabId, ...observation };
}

/**
 * 按编号动手。
 *
 * 顺序不能乱：多页表单是「填几格 → 点下一步」，先点后填就翻过一页空表。所以这里
 * 按帧切成连续的几段，段与段之间保持原顺序，不按帧归堆一次性发。
 */
async function doTab(tabId, steps) {
  const map = await readObsMap(tabId);
  const fk = OBS_FILL(tabId);
  const wk = OBS_WROTE(tabId);
  const { [fk]: fillable = 0, [wk]: filledAny = false } = await chrome.storage.session.get([fk, wk]);
  const writeActions = new Set(["fill", "choose", "check", "upload"]);
  let wroteAny = filledAny;
  const results = [];
  const chunks = [];
  for (const st of steps) {
    const at = map[st.n];
    if (!at) {
      results.push({ n: st.n, ok: false, why: "gone" });
      continue;
    }
    const one = { ...st, n: at.local, global: st.n, risk: at.risk || "" };
    const last = chunks[chunks.length - 1];
    if (last && last.frameId === at.frameId) last.list.push(one);
    else chunks.push({ frameId: at.frameId, list: [one] });
  }
  let url = "";
  for (const ch of chunks) {
    try {
      const res = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [ch.frameId] },
        func: pageDo,
        args: [ch.list.map(({ global: _g, ...rest }) => rest), { fillable, filledAny: wroteAny }],
      });
      const got = res[0]?.result ?? { results: [] };
      if (got.results?.some((r, i) => r?.ok === true && writeActions.has(ch.list[i]?.do))) wroteAny = true;
      if (got.url) url = got.url;
      (got.results || []).forEach((r, i) => results.push({ ...r, n: ch.list[i]?.global ?? r.n }));
    } catch (e) {
      /* 点完就跳页是常事，这一帧没了不算失败。剩下几步交给下一轮重新看过再说 */
      for (const st of ch.list) results.push({ n: st.global, ok: false, why: "frame-gone" });
    }
  }
  /* 这一轮真写进去了东西就记一笔，往后每一次点击判断都带着它。只记成功的那几步：
     一次没填进去的失败不该让后面的提交闸收紧到点不动任何按钮。 */
  if (!filledAny && wroteAny) {
    await chrome.storage.session.set({ [wk]: true }).catch(() => {});
  }
  return { results, url };
}

/* ---- 命令 ------------------------------------------------------------------ */

const VERSION = chrome.runtime.getManifest().version;

const COMMANDS = {
  /** 网页用它确认扩展装了、版本对不对 */
  async hello() {
    return { version: VERSION, queued: await queueCount() };
  },

  /** 现在开着哪些邮箱页面 / 招聘页面。只给网址标题，不读内容 */
  async tabs({ kind } = {}) {
    const all = await chrome.tabs.query({});
    return {
      items: all
        .filter((tb) => injectable(tb.url))
        .map((tb) => ({ id: tb.id, url: tb.url, title: tb.title || "", kind: classify(tb.url) }))
        .filter((tb) => !kind || tb.kind === kind),
    };
  },

  /** 读一个已经开着的标签页 */
  async readTab({ tabId }) {
    if (typeof tabId !== "number") throw new Error("bad tabId");
    const tb = await chrome.tabs.get(tabId);
    if (!injectable(tb.url)) throw new Error("unsupported");
    const got = await grabTab(tabId);
    return { ...got, url: got.url || tb.url, title: got.title || tb.title || "" };
  },

  /** 后台逐个打开这些网址读完关掉。一次最多 8 条，串着来不并发——并发容易被站点判成异常 */
  async readUrls({ urls = [] } = {}) {
    const list = urls.filter((u) => typeof u === "string").slice(0, 8);
    const out = [];
    for (const u of list) out.push(await readUrl(u));
    return { items: out };
  },

  /** 取走弹窗攒下的页面 */
  async popQueue() {
    return { items: await popQueue() };
  },

  /* ---- 代填 ----------------------------------------------------------------- */

  /**
   * 网页交一批适配进来（网页自己去服务端取的，扩展不联网）。
   * 按 id 合并：网页那边一次启用一家，整份替换会把上一家挤掉。
   * 带 drop 就是停用，把那几家从本机清掉。
   */
  async applyPutAdapters({ items, drop } = {}) {
    if (Array.isArray(drop) && drop.length) await dropAdapters(drop);
    const n = items ? await putAdapters(items) : (await loadAdapters(true)).length;
    return { count: n, items: (await loadAdapters(true)).map((a) => ({ id: a.id, from: a.from, version: a.version })) };
  },

  /**
   * 在后台开一个招聘页，等申请表就绪后交由 applyObserve 读取。
   */
  async applyOpen({ url, groupTitle } = {}) {
    if (typeof url !== "string" || !injectable(url)) throw new Error("unsupported");
    const { spec, formUrl } = await specFor(url);
    const tab = await chrome.tabs.create({ url: formUrl, active: false });
    const tabId = tab.id;
    await groupTab(tabId, groupTitle);
    await new Promise((resolve) => {
      const done = () => {
        chrome.tabs.onUpdated.removeListener(onUpd);
        clearTimeout(timer);
        resolve();
      };
      const onUpd = (id, info) => {
        if (id === tabId && info.status === "complete") done();
      };
      const timer = setTimeout(done, 20000);
      chrome.tabs.onUpdated.addListener(onUpd);
    });
    const ready = await waitReady(tabId, spec.ready, spec.timeoutMs);
    if (ready.ok && spec.settleMs) await new Promise((r) => setTimeout(r, spec.settleMs));
    const now = await chrome.tabs.get(tabId).catch(() => null);
    return {
      tabId,
      url: now?.url || formUrl,
      title: now?.title || "",
      formUrl,
      adapters: spec.ids,
      fields: [],
      blocked: ready.ok ? [] : ["timeout"],
      submitLabel: "",
    };
  },

  /* ---- 观察与动作执行 -------------------------------------------------------- */

  /** 把这一页读成一份带编号的清单 */
  async applyObserve({ tabId, max } = {}) {
    if (typeof tabId !== "number") throw new Error("bad tabId");
    const tb = await chrome.tabs.get(tabId);
    if (!injectable(tb.url)) throw new Error("unsupported");
    return observeTab(tabId, Math.min(1000, Math.max(20, max || 1000)));
  },

  /**
   * 按编号动手。
   *
   * **这里依然没有「提交」这条路。** 提交词表命中的一律拒点，「立即投递」这类
   * 在有表单时也拒点，判据和拦法都在 observe.js 的 pageDo 里——写在执行那一侧，
   * 模型说了不算。
   */
  async applyDo({ tabId, steps = [] } = {}) {
    if (typeof tabId !== "number") throw new Error("bad tabId");
    const list = (Array.isArray(steps) ? steps : [])
      .filter((s) => s && typeof s.n === "number" && typeof s.do === "string")
      .slice(0, 60)
      .map((s) => ({
        n: s.n,
        do: s.do,
        value: typeof s.value === "string" ? s.value.slice(0, 20000) : undefined,
        on: typeof s.on === "boolean" ? s.on : undefined,
        wait: typeof s.wait === "number" ? Math.min(6000, Math.max(0, s.wait)) : undefined,
        /* 传附件。文件由网页那一侧给（它导出的简历 PDF），扩展自己不读用户的磁盘 */
        file:
          s.file && typeof s.file.b64 === "string"
            ? { name: String(s.file.name || "resume.pdf"), mime: String(s.file.mime || ""), b64: s.file.b64 }
            : undefined,
      }));
    return doTab(tabId, list);
  },

  /**
   * 舞台：绿光、标牌、跟着当前那一格走的指针。只给人看，不吃鼠标事件。
   *
   * 每一帧都装。申请表嵌在 iframe 里是常态，而填值那段代码跑在表单自己那一帧，
   * 只装主帧的话它够不到，指针永远不动。绿光和标牌由 pageStage 自己判断：
   * 不是主帧就不画，免得叠出好几圈。
   */
  async applyStage({ tabId, label = "", tab = "", color = "", off = false } = {}) {
    if (typeof tabId !== "number") throw new Error("bad tabId");
    /* 标签栏那一格和页面里那枚标牌说的是同一件事，一次调用一起改，分两次发只会让
       它们错开一步。 */
    if (tab) await tellGroup(tabId, tab, color);
    /* 只报标签栏、不动标牌：一轮填完只是数字变了，页面里那句话还是原来那句才对。
       每次都重注一遍，标牌会跟着闪一下，指针也白跑一趟。 */
    if (!label && !off) return { ok: true };
    const frames = await inject(tabId, pageStage, [{ label: String(label).slice(0, 80), off: !!off }]);
    return { ok: frames.some((f) => f.result?.ok) };
  },

  /** 把这一页推到他面前。填完到此为止，最后那一下由他自己按 */
  async applyFront({ tabId } = {}) {
    if (typeof tabId !== "number") throw new Error("bad tabId");
    const tb = await chrome.tabs.get(tabId);
    await chrome.tabs.update(tabId, { active: true });
    await chrome.windows.update(tb.windowId, { focused: true });
    return { ok: true, url: tb.url || "" };
  },

  /** 他中途取消了：把后台那一页关掉，不留一个开着的空标签页 */
  async applyClose({ tabId } = {}) {
    if (typeof tabId !== "number") throw new Error("bad tabId");
    await chrome.storage.session.remove([OBS_KEY(tabId), OBS_FILL(tabId), OBS_WROTE(tabId)]).catch(() => {});
    await chrome.tabs.remove(tabId).catch(() => {});
    return { ok: true };
  },

  /** 弹窗里「先收下这一页」：抓当前页存进队列，等 Greenroom 打开时一起处理 */
  async collect() {
    const [tb] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tb || !injectable(tb.url)) throw new Error("unsupported");
    const got = await grabTab(tb.id);
    await pushQueue({
      url: got.url || tb.url,
      title: got.title || tb.title || "",
      text: got.text,
      kind: classify(tb.url),
    });
    return { queued: await queueCount() };
  },

  /* ---- 访问网页的权限 ------------------------------------------------------ */

  /** 现在有没有权限。界面据此决定是先请他授权，还是直接干活 */
  async access() {
    return { granted: await hasAccess() };
  },

  /**
   * 请他授权。开一张扩展自己的页面，他在那上面点一下，浏览器才会弹原生授权框——
   * 网页里的点击不算数，这一跳是浏览器定的，省不掉。
   */
  async askAccess() {
    if (await hasAccess()) return { granted: true, opened: false };
    await chrome.tabs.create({ url: chrome.runtime.getURL("grant.html"), active: true });
    return { granted: false, opened: true };
  },
};

/** 要动别人页面的那几条命令。没授权就到不了函数体，省得每条自己记着检查 */
const NEEDS_ACCESS = new Set([
  "tabs",
  "readTab",
  "readUrls",
  "collect",
  "applyOpen",
  "applyStage",
  "applyObserve",
  "applyDo",
]);

/* ---- 办事的那一道 ---------------------------------------------------------- */

/**
 * 所有入口都走这一个函数：网页（bridge.js 转进来）与扩展弹窗。
 *
 * 收在一处是有意的——白名单和权限闸只写一遍。分成几处各写各的，早晚会有一条入口
 * 少了一道检查，而少的那一道恰恰是「能不能动别人页面」。
 */
async function run(cmd, args = {}) {
  const fn = typeof cmd === "string" ? COMMANDS[cmd] : null;
  if (!fn) throw new Error("unknown command");
  if (NEEDS_ACCESS.has(cmd)) await needAccess();
  return fn(args);
}

const APP_ORIGIN = "https://greenroom.ungetsu.net";

/**
 * runtime 消息既可能来自扩展自己的 popup/grant 页面，也可能来自生产站 content script。
 * 发布包不信任 preview、localhost 或子 frame；URL 匹配不是调用者身份，background 必须
 * 在高权限命令的最后入口复核 extension id、精确来源、frame 和 tab。
 */
function trustedRuntimeSender(sender) {
  if (!sender || sender.id !== chrome.runtime.id || typeof sender.url !== "string") return false;
  if (sender.url.startsWith(chrome.runtime.getURL(""))) return true;
  try {
    const url = new URL(sender.url);
    return url.origin === APP_ORIGIN && sender.frameId === 0 && Number.isInteger(sender.tab?.id);
  } catch {
    return false;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!trustedRuntimeSender(sender)) {
    reply({ ok: false, error: "untrusted-sender" });
    return false;
  }
  if (!msg || typeof msg.cmd !== "string") {
    reply({ ok: false, error: "unknown command" });
    return false;
  }
  run(msg.cmd, msg.args || {})
    .then((data) => reply({ ok: true, data }))
    .catch((e) => reply({ ok: false, error: String(e?.message || e) }));
  return true; // 异步回复
});
