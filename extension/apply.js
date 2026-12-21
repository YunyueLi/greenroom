/* ============================================================================
   代填站点适配数据与页面就绪检测
   ----------------------------------------------------------------------------
   二代代填主线（observe.js + auto-apply.ts）不依赖站点选择器即可完成任意表单填写；
   本文件只保留站点适配数据的白名单解析、直达申请表 URL 改写与表单就绪等待（pageReady）。
   一代词表扫描与填表执行器（pageScan/pageFill/pagePick/pageNext 等）已退役。
   ============================================================================ */

const KINDS = ["text", "textarea", "select", "checkbox", "radio", "file", "combobox", "richtext"];
const BLOCK_KINDS = ["captcha", "account", "closed", "no-form"];

/** 一条匹配式里允许出现的键 */
function cleanWhen(raw, depth = 0) {
  if (!raw || typeof raw !== "object" || depth > 2) return null;
  const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x).slice(0, 24) : []);
  const out = {};
  const sel = list(raw.sel);
  if (sel.length) out.sel = sel;
  if (typeof raw.name === "string" && raw.name) out.name = raw.name;
  if (typeof raw.label === "string" && raw.label) out.label = raw.label;
  if (typeof raw.text === "string" && raw.text) out.text = raw.text;
  if (raw.vis === true) out.vis = true;
  const type = list(raw.type).filter((t) => KINDS.includes(t));
  if (type.length) out.type = type;
  const not = cleanWhen(raw.not, depth + 1);
  if (not) out.not = not;
  return Object.keys(out).length ? out : null;
}

function cleanPick(raw) {
  if (!raw || typeof raw !== "object") return null;
  const s = (v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : "");
  const box = s(raw.box);
  const open = s(raw.open);
  const menu = s(raw.menu);
  const option = s(raw.option);
  if (!box || !menu || !option) return null;
  const mode = raw.mode === "type" ? "type" : "click";
  if (mode === "click" && !open) return null;
  const menuRoot = raw.menuRoot === "document" ? "document" : "box";
  return { box, open, menu, option, read: s(raw.read), mode, menuRoot };
}

/** 把一份适配数据洗成执行器认得的形状。洗不出东西就返回 null，调用方跳过它。 */
export function parseAdapter(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || !raw.id) return null;
  const str = (v, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
  const strs = (v, max = 40) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x).slice(0, max) : []);
  const m = raw.match && typeof raw.match === "object" ? raw.match : {};
  const a = {
    id: raw.id.slice(0, 40),
    version: str(raw.version, 40),
    label: {
      zh: str(raw.label?.zh, 60) || raw.id,
      en: str(raw.label?.en, 60) || raw.id,
    },
    match: { host: strs(m.host), path: str(m.path, 200) },
    url: {
      append: str(raw.url?.append, 80),
      drop: strs(raw.url?.drop, 12),
    },
    ready: {
      any: strs(raw.ready?.any, 12),
      timeoutMs: Number.isFinite(raw.ready?.timeoutMs) ? Math.min(60000, Math.max(1000, raw.ready.timeoutMs)) : 20000,
      settleMs: Number.isFinite(raw.ready?.settleMs) ? Math.min(30000, Math.max(0, raw.ready.settleMs)) : 2000,
    },
    blocked: [],
    fields: [],
    picks: [],
    submit: cleanWhen(raw.submit?.when),
  };
  for (const b of Array.isArray(raw.blocked) ? raw.blocked.slice(0, 20) : []) {
    const when = cleanWhen(b?.when);
    if (when && BLOCK_KINDS.includes(b.kind)) a.blocked.push({ kind: b.kind, when });
  }
  for (const f of Array.isArray(raw.fields) ? raw.fields.slice(0, 200) : []) {
    const when = cleanWhen(f?.when);
    if (when && typeof f.want === "string" && f.want) {
      a.fields.push({ want: f.want.slice(0, 40), when, sensitive: f.sensitive === true });
    }
  }
  for (const p of Array.isArray(raw.picks) ? raw.picks.slice(0, 20) : []) {
    const when = cleanWhen(p?.when);
    const pick = cleanPick(p?.pick);
    if (when && pick) a.picks.push({ when, pick });
  }
  return a;
}

/* ---- 装着的适配数据 --------------------------------------------------------- */

const STORE_KEY = "gr_adapters";
const BUILTIN_INDEX = "adapters/index.json";

let cached = null;

/** 随包带的 + 网页交进来的。同 id 以交进来的为准 */
export async function loadAdapters(force = false) {
  if (cached && !force) return cached;
  const out = new Map();
  try {
    const index = await fetch(chrome.runtime.getURL(BUILTIN_INDEX)).then((r) => r.json());
    for (const file of Array.isArray(index?.files) ? index.files : []) {
      try {
        const raw = await fetch(chrome.runtime.getURL(`adapters/${file}`)).then((r) => r.json());
        const a = parseAdapter(raw);
        if (a) out.set(a.id, { ...a, from: "builtin" });
      } catch {
        /* 少一份不影响别的几份 */
      }
    }
  } catch {
    /* 清单读不到就只剩网页交进来的那些 */
  }
  try {
    const { [STORE_KEY]: extra = [] } = await chrome.storage.local.get(STORE_KEY);
    for (const raw of Array.isArray(extra) ? extra : []) {
      const a = parseAdapter(raw);
      if (a) out.set(a.id, { ...a, from: "loaded" });
    }
  } catch {
    /* 存储读不到就只用随包带的 */
  }
  cached = [...out.values()];
  return cached;
}

/** 网页交一批适配进来（按 id 合并）。扩展本身不联网。 */
export async function putAdapters(items) {
  const keep = new Map();
  try {
    const { [STORE_KEY]: had = [] } = await chrome.storage.local.get(STORE_KEY);
    for (const raw of Array.isArray(had) ? had : []) {
      const a = parseAdapter(raw);
      if (a) keep.set(a.id, raw);
    }
  } catch {
    /* 读不到就当本来是空的 */
  }
  for (const raw of Array.isArray(items) ? items.slice(0, 40) : []) {
    const a = parseAdapter(raw);
    if (a) keep.set(a.id, raw);
  }
  const list = [...keep.values()].slice(0, 60);
  await chrome.storage.local.set({ [STORE_KEY]: list });
  cached = null;
  return list.length;
}

/** 停用某几家时把它们从本机清掉 */
export async function dropAdapters(ids) {
  const drop = new Set((Array.isArray(ids) ? ids : []).map(String));
  const { [STORE_KEY]: had = [] } = await chrome.storage.local.get(STORE_KEY).catch(() => ({}));
  const list = (Array.isArray(had) ? had : []).filter((raw) => {
    const a = parseAdapter(raw);
    return a && !drop.has(a.id);
  });
  await chrome.storage.local.set({ [STORE_KEY]: list });
  cached = null;
  return list.length;
}

function safeTest(pattern, s) {
  try {
    return new RegExp(pattern, "i").test(s);
  } catch {
    return false;
  }
}

/** 这个网址该用哪几份适配（通用垫底、站点专用在后） */
export function adaptersFor(url, all) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return [];
  }
  const host = u.hostname.toLowerCase();
  const generic = all.filter((a) => !a.match.host.length);
  const hit = all.filter(
    (a) =>
      a.match.host.length &&
      a.match.host.some((h) => host === h || host.endsWith("." + h)) &&
      (!a.match.path || safeTest(a.match.path, u.pathname))
  );
  return [...generic, ...hit];
}

/** 从岗位页算出申请表的网址。适配里没写就原样返回 */
export function applyUrl(url, adapters) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  for (const a of adapters) {
    for (const key of a.url.drop) u.searchParams.delete(key);
    if (a.url.append && !u.pathname.replace(/\/+$/, "").endsWith(a.url.append.replace(/^\/+|\/+$/g, ""))) {
      u.pathname = u.pathname.replace(/\/+$/, "") + a.url.append;
    }
  }
  return u.toString();
}

/** 把几份适配的就绪与稳定等待规格合并 */
export function mergeSpec(adapters) {
  const ready = [];
  let timeoutMs = 20000;
  let settleMs = 0;
  for (const a of adapters) {
    ready.push(...a.ready.any);
    if (a.ready.any.length) timeoutMs = a.ready.timeoutMs;
    settleMs = Math.max(settleMs, a.ready.settleMs);
  }
  return { ready, timeoutMs, settleMs, ids: adapters.map((a) => a.id) };
}

/** 注入目标页检测表单是否已渲染稳定（自足执行单元，不可引用模块作用域） */
export function pageReady(sels) {
  const hit = (sels || []).some((s) => {
    try {
      return !!document.querySelector(s);
    } catch {
      return false;
    }
  });
  const deepCount = (sel, root = document, seen = new Set()) => {
    if (seen.has(root)) return 0;
    seen.add(root);
    let n = root.querySelectorAll(sel).length;
    for (const el of root.querySelectorAll("*")) if (el.shadowRoot) n += deepCount(sel, el.shadowRoot, seen);
    return n;
  };
  const forms = deepCount("form");
  const inputs = deepCount("input:not([type=hidden]), textarea, select");
  const custom = deepCount('[role="combobox"], [contenteditable="true"], [aria-haspopup="listbox"]');
  return { hit, forms, inputs, custom, count: inputs + custom };
}
