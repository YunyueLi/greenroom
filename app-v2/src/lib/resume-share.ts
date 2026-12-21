import { writeAccountCache } from "./local-owner";
/* ============================================================================
   简历只读分享：一个短链 + 一个二维码
   ----------------------------------------------------------------------------
   微信里传不了一份能直接看的简历——发文件对方要下载、发图看不清、发 PDF 在手机上
   要装阅读器。中文求职里真实的做法是给一个二维码，对方扫开就在手机浏览器里读。
   这个文件负责把「屏幕上这几张纸」变成一份能独立打开的只读页，再存到服务端换一个
   短码回来。

   做成快照，不是做成「实时视图」
   --------------------------------
   存的是**这一刻排好的那份稿子**，不是主档的引用。他明天改简历，别人手里那个链接
   看到的还该是他当时发出去的那一份——投出去的东西不该在背后被改。所以这里把 DOM
   和用到的 CSS 一起冻下来。

   字体：只带用得到的那几片，按内容寻址存在服务端
   ----------------------------------------------
   纸上的中文是思源宋体，@fontsource 把它切成 101 片 woff2（按字符区间）。三条路都
   试过：
   · 让只读页去 Google Fonts 取——大陆打不开，而收到二维码的人基本都在大陆，这条
     等于让页面变成一堆方框；
   · 让只读页去我们站点取——站点资源名带构建哈希，下一次发版就全变了，老链接会在
     某个他不知道的时刻退回系统字体；
   · 把字体整段塞进快照——一份 6 MB，每建一次分享存一遍，纯浪费。
   最后是：算出这份稿子真正用到哪几片，把那几片按内容哈希登记到服务端（全站共用，
   一片只存一次），快照里只留 `/s/f/<哈希>.woff2` 这样的稳定地址。字节不变、地址就
   不变，老链接永远指着它当时那几片。

   二维码自己画
   ------------
   下面那半个文件是一个 QR 编码器。不引库也不调在线生成服务——把简历链接贴到第三方
   网站上换一张图，等于把这份简历交给了那个网站。
   ============================================================================ */

import { apiUrl } from "./api";
import { freshToken } from "./auth";

/** 屏幕上真的排出来的每一页。分页结构见 components/ResumeSheet.tsx */
const PAGE = ".sheet.is-page";

/** 本机记着自己发出去过哪些链接（服务端也存，但不必为了显示一个链接去联网） */
const LS_KEY = "gr_resume_share";

export type ShareErrorKind =
  | "empty"      // 屏幕上没有排出来的纸
  | "login"      // 托管服务要登录才给存
  | "too-big"    // 这份稿子超过服务端的上限
  | "limit"      // 有效链接太多了
  | "net"        // 连不上
  | "server";    // 服务端说了别的

export class ShareError extends Error {
  constructor(public kind: ShareErrorKind, msg?: string) {
    super(msg || kind);
  }
}

export interface ShareFont {
  /** 内容哈希（sha-256 前 24 位十六进制）。地址就是它，所以字节不变地址不变 */
  id: string;
  b64: string;
}

export interface Snapshot {
  /** 若干张纸的 HTML */
  body: string;
  /** 这几张纸真正用到的那些 CSS 规则，加上重写过的 @font-face */
  css: string;
  fonts: ShareFont[];
  title: string;
  lang: string;
  /** 内容指纹。同一份稿子重复点「生成链接」时用它认出「还是那一份」，不再多发一个链接 */
  hash: string;
}

export interface ShareLink {
  code: string;
  url: string;
  /** ISO 时间。到期之后只读页回 410 */
  expires: string;
  created: string;
  /** 建这条链接时那份稿子的指纹 */
  hash?: string;
  /** 仅存本机：完整绑定生成链接时的不可变成品身份。 */
  resumeFileId?: string;
  documentId?: string;
  versionId?: string;
  revision?: number;
  contentHash?: string;
  language?: "zh" | "en";
}

/* ==========================================================================
   一、把屏幕上的纸冻成一份能独立打开的 HTML
   ========================================================================== */

/** 逗号分隔的选择器/字体名拆开，但不拆 :is(a,b) 和 "A, B" 括号引号里的逗号 */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let cur = "";
  for (const ch of s) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/* 拿选择器去 matches() 之前得把伪元素和交互态摘掉：`*::before` 直接丢给
   querySelector 会抛 SyntaxError，`:hover` 则永远匹配不上——两种都会让本该留下的
   规则被判成「没用到」，纸上就少一截。 */
const PSEUDO_EL = /::[\w-]+(\([^)]*\))?/g;
const PSEUDO_STATE =
  /:(hover|focus|focus-visible|focus-within|active|visited|link|any-link|target|disabled|enabled|checked|indeterminate|placeholder-shown|autofill|user-invalid|-moz-[\w-]+|-webkit-[\w-]+)\b(\([^)]*\))?/g;

function bareSelector(sel: string): string {
  return sel.replace(PSEUDO_EL, "").replace(PSEUDO_STATE, "").trim();
}

function selectorHits(roots: HTMLElement[], sel: string): boolean {
  /* :root 上挂的是全套 CSS 变量（tokens.css），纸上的字号、纸色、强调色全从那里
     取。它按选择器永远匹配不到 .sheet 子树，所以单独放行——漏了它整张纸会塌。 */
  if (/^:root\b/.test(sel.trim())) return true;
  const s = bareSelector(sel);
  if (!s) return false;
  try {
    return roots.some((r) => r.matches(s) || !!r.querySelector(s));
  } catch {
    return false;
  }
}

interface CssAcc {
  out: string[];
  seen: Set<string>;
}

function pushRule(acc: CssAcc, text: string) {
  if (!text || acc.seen.has(text)) return;
  acc.seen.add(text);
  acc.out.push(text);
}

function walkRules(rules: CSSRuleList, roots: HTMLElement[], acc: CssAcc) {
  for (const rule of Array.from(rules)) {
    /* @font-face 不按选择器判，另有一条路（collectFonts）——那边要顺手把字体文件
       换成稳定地址，混在这里只会两头都写一半。 */
    if (rule instanceof CSSFontFaceRule) continue;
    if (rule instanceof CSSStyleRule) {
      const keep = splitTop(rule.selectorText).filter((s) => selectorHits(roots, s));
      if (!keep.length) continue;
      const decl = rule.style.cssText;
      if (decl) pushRule(acc, `${keep.join(",")}{${decl}}`);
      continue;
    }
    if (rule instanceof CSSMediaRule || rule instanceof CSSSupportsRule) {
      const inner: CssAcc = { out: [], seen: acc.seen };
      walkRules(rule.cssRules, roots, inner);
      if (inner.out.length) {
        const at = rule instanceof CSSMediaRule ? "media" : "supports";
        acc.out.push(`@${at} ${rule.conditionText}{${inner.out.join("")}}`);
      }
      continue;
    }
    /* @layer / @container 一层层展开。@container 在只读页里没有容器可查，条件
       原样带着不会有害（查不到容器时整块不生效），但拆掉外壳会让本该不生效的规则
       全部生效——那才是错的，所以照原样保留条件。 */
    const anyRule = rule as CSSRule & { cssRules?: CSSRuleList; conditionText?: string };
    if (anyRule.cssRules) {
      const inner: CssAcc = { out: [], seen: acc.seen };
      walkRules(anyRule.cssRules, roots, inner);
      if (!inner.out.length) continue;
      const head = rule.cssText.slice(0, rule.cssText.indexOf("{"));
      acc.out.push(`${head.trim()}{${inner.out.join("")}}`);
    }
  }
}

/** 这几张纸真正用到的那些规则。用不到的一条都不带——只读页不该顺手把整个产品的样式发出去 */
function collectCss(roots: HTMLElement[]): string {
  const acc: CssAcc = { out: [], seen: new Set() };
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      /* 跨域样式表读不到内容。我们自己的样式都是同源的，读不到的那些也就不是我们的 */
      continue;
    }
    walkRules(rules, roots, acc);
  }
  return acc.out.join("\n");
}

/* ---- 字体 ---- */

function splitFamilies(v: string): string[] {
  return splitTop(v).map((s) => s.replace(/^["']|["']$/g, "").trim().toLowerCase()).filter(Boolean);
}

function parseRanges(v: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const part of splitTop(v)) {
    const m = /^u\+([0-9a-f?]+)(?:-([0-9a-f]+))?$/i.exec(part.trim());
    if (!m) continue;
    if (m[1].includes("?")) {
      const lo = parseInt(m[1].replace(/\?/g, "0"), 16);
      const hi = parseInt(m[1].replace(/\?/g, "f"), 16);
      out.push([lo, hi]);
      continue;
    }
    const lo = parseInt(m[1], 16);
    out.push([lo, m[2] ? parseInt(m[2], 16) : lo]);
  }
  return out;
}

function rangesHit(ranges: Array<[number, number]>, cps: Set<number>): boolean {
  for (const cp of cps) for (const [lo, hi] of ranges) if (cp >= lo && cp <= hi) return true;
  return false;
}

function addChars(into: Set<number>, s: string) {
  for (const ch of s) into.add(ch.codePointAt(0)!);
}

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(d))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function toB64(bytes: Uint8Array): string {
  /* 一次 apply 传不了几十万个参数（栈会炸），分块拼 */
  let s = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    s += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(s);
}

interface FontPick {
  fonts: ShareFont[];
  css: string;
}

/**
 * 挑出这份稿子真正需要的字体分片，登记成按内容寻址的稳定地址。
 *
 * 「真正需要」两道筛子都要过：这个字体族在纸上真的被用到（从计算样式里读，不是从
 * 样式表里猜），并且这一片的字符区间和纸上出现的字符有交集。少了第二道，一份纯中文
 * 简历会把 101 片全带上；少了第一道，:root 里定义过但纸上没用的等宽字体也会被带走。
 */
async function collectFonts(roots: HTMLElement[]): Promise<FontPick> {
  const fams = new Set<string>();
  const cps = new Set<number>();
  for (const root of roots) {
    for (const el of [root, ...Array.from(root.querySelectorAll<HTMLElement>("*"))]) {
      for (const f of splitFamilies(getComputedStyle(el).fontFamily)) fams.add(f);
      /* 项目符号、引号这类由 ::before 画出来的字符也要有字形 */
      for (const pe of ["::before", "::after"]) {
        const c = getComputedStyle(el, pe).content;
        if (c && c !== "none" && c !== "normal") addChars(cps, c.replace(/^["']|["']$/g, ""));
      }
    }
    addChars(cps, root.textContent || "");
  }

  const fonts: ShareFont[] = [];
  const faces: string[] = [];
  const seen = new Set<string>();
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const fam = rule.style.getPropertyValue("font-family").replace(/^["']|["']$/g, "").trim().toLowerCase();
      if (!fams.has(fam)) continue;
      const rangeText = rule.style.getPropertyValue("unicode-range");
      if (rangeText) {
        const ranges = parseRanges(rangeText);
        if (ranges.length && !rangesHit(ranges, cps)) continue;
      }
      const src = rule.style.getPropertyValue("src");
      const m = /url\(\s*(["']?)([^"')]+)\1\s*\)(\s*format\(\s*["']?([^"')]+)["']?\s*\))?/i.exec(src);
      if (!m) continue;
      const href = new URL(m[2], sheet.href || document.baseURI).href;
      if (href.startsWith("data:")) continue;
      let bytes: Uint8Array;
      try {
        const r = await fetch(href);
        if (!r.ok) continue;
        bytes = new Uint8Array(await r.arrayBuffer());
      } catch {
        continue;
      }
      const id = (await sha256Hex(bytes.buffer as ArrayBuffer)).slice(0, 24);
      if (!seen.has(id)) {
        seen.add(id);
        fonts.push({ id, b64: toB64(bytes) });
      }
      const fmt = m[4] ? ` format("${m[4]}")` : "";
      const decl = ["font-family", "font-style", "font-weight", "font-stretch", "font-display", "unicode-range"]
        .map((p) => {
          const v = rule.style.getPropertyValue(p);
          return v ? `${p}:${v};` : "";
        })
        .join("");
      faces.push(`@font-face{${decl}src:url("/s/f/${id}.woff2")${fmt};}`);
    }
  }
  return { fonts, css: faces.join("\n") };
}

/* ---- 图片与纹理 ---- */

async function asDataUrl(href: string): Promise<string | null> {
  try {
    const r = await fetch(href);
    if (!r.ok) return null;
    const blob = await r.blob();
    if (blob.size > 512 * 1024) return null;
    return await new Promise<string>((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result));
      fr.onerror = () => rej(fr.error);
      fr.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/**
 * 把 CSS 文本里的 url(...) 换成内嵌数据。
 *
 * 纸纹是 `background-image: var(--sh-tex)`，值由 JS 写在元素的 style 上，所以内联
 * 样式和规则文本两处都要过一遍。留成相对地址的话，页面挂在短链域名下会去那个域名
 * 找 /paper/linen.webp，找不到——纸就秃了。
 */
async function inlineUrls(css: string): Promise<string> {
  const found = new Map<string, string>();
  const re = /url\(\s*(["']?)([^"')]+)\1\s*\)/gi;
  for (const m of Array.from(css.matchAll(re))) {
    const raw = m[2].trim();
    if (raw.startsWith("data:") || raw.startsWith("/s/f/") || found.has(raw)) continue;
    const abs = new URL(raw, document.baseURI).href;
    const data = await asDataUrl(abs);
    if (data) found.set(raw, data);
  }
  if (!found.size) return css;
  return css.replace(re, (whole, _q, raw: string) => {
    const data = found.get(raw.trim());
    return data ? `url("${data}")` : whole;
  });
}

/* ---- 清稿 ---- */

/** 只读页上不该有的东西：能点的、能编辑的、能跑的 */
const STRIP_SELECTOR = "script,style,link,iframe,object,embed,button,input,textarea,select,form";

function scrub(el: HTMLElement) {
  for (const bad of Array.from(el.querySelectorAll(STRIP_SELECTOR))) bad.remove();
  for (const node of [el, ...Array.from(el.querySelectorAll<HTMLElement>("*"))]) {
    for (const attr of Array.from(node.attributes)) {
      /* on* 事件属性、contenteditable、tabindex：只读页不需要，留着只是风险 */
      if (/^on/i.test(attr.name) || attr.name === "contenteditable" || attr.name === "tabindex" || attr.name === "draggable") {
        node.removeAttribute(attr.name);
      }
    }
    if (node instanceof HTMLAnchorElement) {
      const href = node.getAttribute("href") || "";
      /* 只留 http(s) 和 mailto：javascript: 这种在只读页上一点用处都没有 */
      if (!/^(https?:|mailto:|tel:)/i.test(href)) node.removeAttribute("href");
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noreferrer noopener");
    }
  }
}

async function fingerprint(s: string): Promise<string> {
  return (await sha256Hex(new TextEncoder().encode(s).buffer as ArrayBuffer)).slice(0, 16);
}

export interface SnapshotOpts {
  /** 装着若干 .sheet.is-page 的容器。默认整个文档 */
  root?: ParentNode;
  /** 只读页的标题。默认取纸上的姓名 */
  title?: string;
  lang?: string;
}

/** 把屏幕上排出来的那几张纸冻成一份快照 */
export async function buildSnapshot(opts: SnapshotOpts = {}): Promise<Snapshot> {
  const root = opts.root || document;
  /* 打印用的那一份挂在 body 上、屏幕上 display:none，量出来 0×0，抓下来是空白。
     只收真的排出来的那几页——这条和 lib/sheet-png.ts 是同一个道理。 */
  const pages = Array.from(root.querySelectorAll<HTMLElement>(PAGE)).filter((el) => el.offsetWidth > 0);
  if (!pages.length) throw new ShareError("empty");

  await document.fonts?.ready;

  const [rawCss, picked] = await Promise.all([
    Promise.resolve(collectCss(pages)),
    collectFonts(pages),
  ]);

  const clones = pages.map((el) => {
    const c = el.cloneNode(true) as HTMLElement;
    /* 屏幕上那张纸是 transform: scale() 缩过的，缩放比例挂在外层 .sheet-wrap 上。
       只读页自己按视口宽度缩，所以这里把比例按回 1，别把编辑时的缩放冻进去。 */
    c.style.setProperty("--sheet-scale", "1");
    c.style.removeProperty("transform");
    /* 纸的宽高也写在外层 .sheet-wrap 上，靠继承传进 .sheet——而我们只克隆 .sheet
       这一层，父元素不跟着走。不补这两个值，sheet.css 里 `var(--sh-w, 210mm)` 的
       兜底就会顶上来：选了 Letter 的人，分享出去那一份按 A4 排，右边和底下各被裁
       掉一条。从计算样式里读，因为它本来就是继承来的值。 */
    const cs = getComputedStyle(el);
    for (const p of ["--sh-w", "--sh-h"]) {
      const v = cs.getPropertyValue(p).trim();
      if (v) c.style.setProperty(p, v);
    }
    scrub(c);
    return c;
  });

  const bodyHtml = clones.map((c) => c.outerHTML).join("\n");
  const css = await inlineUrls(`${rawCss}\n${picked.css}`);
  const body = await inlineUrls(bodyHtml);
  const name = (pages[0].querySelector(".sheet-name")?.textContent || "").trim();
  const title = (opts.title || name || "").slice(0, 60);

  return {
    body,
    css,
    fonts: picked.fonts,
    title,
    lang: opts.lang === "en" ? "en" : "zh",
    hash: await fingerprint(body + css),
  };
}

/* ==========================================================================
   二、和服务端打交道
   ========================================================================== */

function apiBase(): string {
  return apiUrl();
}

async function headers(): Promise<Record<string, string>> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  const token = await freshToken().catch(() => null);
  if (token) h.Authorization = "Bearer " + token;
  return h;
}

async function call<T>(path: string, body: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(apiBase() + path, { method: "POST", headers: await headers(), body: JSON.stringify(body) });
  } catch {
    throw new ShareError("net");
  }
  let data: Record<string, unknown> = {};
  try {
    data = (await r.json()) as Record<string, unknown>;
  } catch {
    /* 空报文也算，下面按状态码判 */
  }
  if (r.ok) return data as T;
  const err = String(data.error || "");
  if (r.status === 401) throw new ShareError("login");
  if (r.status === 413 || err === "too-big") throw new ShareError("too-big");
  if (r.status === 429 || err === "limit") throw new ShareError("limit");
  throw new ShareError("server", err || String(r.status));
}

/** 一次传太多片会撞上请求体上限，也会让进度看起来卡住 */
const FONT_BATCH = 6;

/**
 * 把快照存到服务端，换一个短码回来。
 *
 * 先登记字体再建分享，顺序不能反：反过来的话，链接已经能打开、字体还没到，
 * 头几秒扫码的人看到的是系统字体那一版。
 */
export async function createShare(snap: Snapshot, days = 7): Promise<ShareLink> {
  const ids = snap.fonts.map((f) => f.id);
  if (ids.length) {
    const probe = await call<{ missing?: string[] }>("/api/share/fonts", { ids });
    const missing = new Set(probe.missing || []);
    const upload = snap.fonts.filter((f) => missing.has(f.id));
    for (let i = 0; i < upload.length; i += FONT_BATCH) {
      await call("/api/share/fonts", { items: upload.slice(i, i + FONT_BATCH) });
    }
  }
  const link = await call<ShareLink>("/api/share", {
    body: snap.body,
    css: snap.css,
    title: snap.title,
    lang: snap.lang,
    fonts: ids,
    days,
  });
  return { ...link, hash: snap.hash };
}

/** 立刻失效。服务端会把稿子本身抹掉，只留一块「这个链接已经失效」的墓碑 */
export async function revokeShare(code: string): Promise<void> {
  await call("/api/share/revoke", { code });
}

/* ---- 本机记着发出去过哪些 ---- */

export function savedShares(): ShareLink[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    const now = Date.now();
    return raw
      .filter((l) => l && typeof l.code === "string" && typeof l.url === "string")
      .filter((l) => !l.expires || Date.parse(l.expires) > now);
  } catch {
    return [];
  }
}

function writeShares(list: ShareLink[]) {
  try {
    writeAccountCache(LS_KEY, JSON.stringify(list.slice(0, 10)));
  } catch {
    /* 存不下就算了，链接本身在服务端 */
  }
}

export function rememberShare(link: ShareLink) {
  writeShares([link, ...savedShares().filter((l) => l.code !== link.code)]);
}

export function forgetShare(code: string) {
  writeShares(savedShares().filter((l) => l.code !== code));
}

/* ==========================================================================
   三、二维码
   --------------------------------------------------------------------------
   字节模式、纠错等级 M、版本 1–10。链接是三十来个字符，落在版本 3（29×29 模块），
   这个密度用手机随手一扫就能中；版本再高格子更细，隔着屏幕反光就容易扫不出。

   表都能自己验：每个版本的「块数 ×（数据码字 + 纠错码字）」必须等于该版本的总码字
   数，下面的注释里写了这道算式。格式信息和版本信息用 BCH 现算，不抄常量表——抄一
   个数错一位，扫出来是别的东西，而肉眼看不出区别。
   ========================================================================== */

/** 版本 1–10 的总码字数 */
const QR_TOTAL = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346];

/** 纠错等级 M：[每块纠错码字数, 各块的数据码字数]。核对：Σ(块数据 + 纠错) === QR_TOTAL */
const QR_M: Array<[number, number[]]> = [
  [10, [16]],                     // 1:  16+10        = 26
  [16, [28]],                     // 2:  28+16        = 44
  [26, [44]],                     // 3:  44+26        = 70
  [18, [32, 32]],                 // 4:  2×(32+18)    = 100
  [24, [43, 43]],                 // 5:  2×(43+24)    = 134
  [16, [27, 27, 27, 27]],         // 6:  4×(27+16)    = 172
  [18, [31, 31, 31, 31]],         // 7:  4×(31+18)    = 196
  [22, [38, 38, 39, 39]],         // 8:  2×60 + 2×61  = 242
  [22, [36, 36, 36, 37, 37]],     // 9:  3×58 + 2×59  = 292
  [26, [43, 43, 43, 43, 44]],     // 10: 4×69 + 70    = 346
];

/** 校正图案的中心坐标（版本 1 没有） */
const QR_ALIGN: number[][] = [
  [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
];

/* GF(256)，本原多项式 0x11d。乘法查表比每次做多项式乘法快，也不容易写错 */
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (!a || !b) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

/** n 个纠错码字对应的生成多项式 */
function rsGen(n: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < n; i++) {
    const next = new Uint8Array(poly.length + 1);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: Uint8Array, n: number): Uint8Array {
  const gen = rsGen(n);
  const out = new Uint8Array(n);
  for (const byte of data) {
    const factor = byte ^ out[0];
    out.copyWithin(0, 1);
    out[n - 1] = 0;
    if (factor) for (let i = 0; i < n; i++) out[i] ^= gfMul(gen[i + 1], factor);
  }
  return out;
}

/** BCH：把 val 按生成多项式 gen 算出校验位（用于格式信息与版本信息） */
function bch(val: number, gen: number, bits: number): number {
  let v = val << bits;
  const genBits = 32 - Math.clz32(gen);
  while (32 - Math.clz32(v) >= genBits) v ^= gen << (32 - Math.clz32(v) - genBits);
  return (val << bits) | v;
}

function qrVersionFor(len: number): number {
  for (let v = 1; v <= 10; v++) {
    const [ec, blocks] = QR_M[v - 1];
    void ec;
    const dataBytes = blocks.reduce((a, b) => a + b, 0);
    /* 模式 4 位 + 字符数（版本 1–9 是 8 位，10 起 16 位） */
    const head = 4 + (v < 10 ? 8 : 16);
    if (dataBytes * 8 - head >= len * 8) return v;
  }
  throw new Error("二维码装不下这么长的内容");
}

export interface QrMatrix {
  size: number;
  /** true = 深色模块 */
  mods: boolean[];
  version: number;
  at(x: number, y: number): boolean;
}

/** 把一段文本编成二维码矩阵。字节模式（UTF-8），纠错等级 M */
export function qrEncode(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const version = qrVersionFor(bytes.length);
  const [ecPer, blockSizes] = QR_M[version - 1];
  const dataBytes = blockSizes.reduce((a, b) => a + b, 0);

  /* ---- 位流 ---- */
  const bits: number[] = [];
  const put = (v: number, n: number) => {
    for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1);
  };
  put(0b0100, 4);                          // 字节模式
  put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const cap = dataBytes * 8;
  put(0, Math.min(4, cap - bits.length));   // 结束符
  while (bits.length % 8) bits.push(0);
  const data = new Uint8Array(dataBytes);
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    data[i / 8] = byte;
  }
  /* 补齐用的两个字节交替，标准写死的就是这两个 */
  for (let i = bits.length / 8, k = 0; i < dataBytes; i++, k++) data[i] = k % 2 ? 0x11 : 0xec;

  /* ---- 分块、算纠错、交错 ---- */
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let off = 0;
  for (const n of blockSizes) {
    const chunk = data.subarray(off, off + n);
    off += n;
    dataBlocks.push(chunk);
    ecBlocks.push(rsEncode(chunk, ecPer));
  }
  const stream: number[] = [];
  const maxData = Math.max(...blockSizes);
  for (let i = 0; i < maxData; i++) for (const b of dataBlocks) if (i < b.length) stream.push(b[i]);
  for (let i = 0; i < ecPer; i++) for (const b of ecBlocks) stream.push(b[i]);
  if (stream.length !== QR_TOTAL[version - 1]) {
    /* 表抄错了就会在这里炸，而不是在别人的手机上炸 */
    throw new Error(`二维码码字数不对：${stream.length} ≠ ${QR_TOTAL[version - 1]}`);
  }

  /* ---- 铺矩阵 ---- */
  const size = 17 + version * 4;
  const mods = new Array<boolean>(size * size).fill(false);
  const used = new Array<boolean>(size * size).fill(false);
  const set = (x: number, y: number, v: boolean) => {
    mods[y * size + x] = v;
    used[y * size + x] = true;
  };
  const finder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, d !== 2 && d <= 3);
      }
    }
  };
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);
  for (let i = 8; i < size - 8; i++) {
    set(i, 6, i % 2 === 0);
    set(6, i, i % 2 === 0);
  }
  for (const cy of QR_ALIGN[version - 1]) {
    for (const cx of QR_ALIGN[version - 1]) {
      /* 三个探测图案压着的角上不放校正图案 */
      if ((cx < 9 && cy < 9) || (cx < 9 && cy > size - 10) || (cx > size - 10 && cy < 9)) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
  }
  set(8, size - 8, true); // 固定的那一个深色模块
  /* 格式信息的位置先占住，值等挑好掩码再写 */
  for (let i = 0; i < 9; i++) {
    if (!used[8 * size + i]) set(i, 8, false);
    if (!used[i * size + 8]) set(8, i, false);
  }
  for (let i = 0; i < 8; i++) {
    if (!used[8 * size + (size - 1 - i)]) set(size - 1 - i, 8, false);
    if (!used[(size - 1 - i) * size + 8]) set(8, size - 1 - i, false);
  }
  if (version >= 7) {
    const vinfo = bch(version, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const bit = ((vinfo >> i) & 1) === 1;
      set(Math.floor(i / 3), size - 11 + (i % 3), bit);
      set(size - 11 + (i % 3), Math.floor(i / 3), bit);
    }
  }

  /* 数据从右下角起，两列一组来回蛇形 */
  let bitIdx = 0;
  const totalBits = stream.length * 8;
  const bitAt = (i: number) => (stream[i >> 3] >> (7 - (i & 7))) & 1;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // 第 6 列是计时图案，整列跳过
    for (let vert = 0; vert < size; vert++) {
      for (let c = 0; c < 2; c++) {
        const x = right - c;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (used[y * size + x]) continue;
        mods[y * size + x] = bitIdx < totalBits ? bitAt(bitIdx) === 1 : false;
        bitIdx++;
      }
    }
  }

  /* ---- 挑掩码 ---- */
  const maskFn = (m: number, x: number, y: number): boolean => {
    switch (m) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
      case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
      case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
      default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
    }
  };
  let best = 0;
  let bestScore = Infinity;
  let bestMods: boolean[] = mods;
  for (let m = 0; m < 8; m++) {
    const trial = mods.slice();
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (!used[y * size + x] && maskFn(m, x, y)) trial[y * size + x] = !trial[y * size + x];
      }
    }
    writeFormat(trial, used, size, m);
    const score = penalty(trial, size);
    if (score < bestScore) {
      bestScore = score;
      best = m;
      bestMods = trial;
    }
  }
  void best;
  const out = bestMods;
  return { size, mods: out, version, at: (x, y) => out[y * size + x] };
}

/** 格式信息：2 位等级（M = 00）+ 3 位掩码，BCH(15,5) 后异或 0x5412 */
function writeFormat(grid: boolean[], used: boolean[], size: number, mask: number) {
  const fmt = bch((0b00 << 3) | mask, 0x537, 10) ^ 0x5412;
  const bit = (i: number) => ((fmt >> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) grid[8 * size + i] = bit(i);
  grid[8 * size + 7] = bit(6);
  grid[8 * size + 8] = bit(7);
  grid[7 * size + 8] = bit(8);
  for (let i = 9; i < 15; i++) grid[(14 - i) * size + 8] = bit(i);
  for (let i = 0; i < 8; i++) grid[(size - 1 - i) * size + 8] = bit(i);
  for (let i = 8; i < 15; i++) grid[8 * size + (size - 15 + i)] = bit(i);
  void used;
}

/** 标准的四条罚分规则。挑掩码就靠它，选错了会出现大片同色区，扫描器容易失手 */
function penalty(grid: boolean[], size: number): number {
  const at = (x: number, y: number) => grid[y * size + x];
  let score = 0;
  // 一、同色连排
  for (let y = 0; y < size; y++) {
    for (let dir = 0; dir < 2; dir++) {
      let run = 1;
      for (let i = 1; i < size; i++) {
        const a = dir ? at(y, i) : at(i, y);
        const b = dir ? at(y, i - 1) : at(i - 1, y);
        if (a === b) run++;
        else {
          if (run >= 5) score += run - 2;
          run = 1;
        }
      }
      if (run >= 5) score += run - 2;
    }
  }
  // 二、2×2 同色块
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const v = at(x, y);
      if (v === at(x + 1, y) && v === at(x, y + 1) && v === at(x + 1, y + 1)) score += 3;
    }
  }
  // 三、类似探测图案的 1:1:3:1:1
  const pat = [true, false, true, true, true, false, true];
  const hasPat = (get: (i: number) => boolean, i: number) => {
    for (let k = 0; k < 7; k++) if (get(i + k) !== pat[k]) return false;
    const before = [i - 4, i - 3, i - 2, i - 1].every((j) => j < 0 || !get(j));
    const after = [i + 7, i + 8, i + 9, i + 10].every((j) => j >= size || !get(j));
    return before || after;
  };
  for (let n = 0; n < size; n++) {
    for (let i = 0; i + 7 <= size; i++) {
      if (hasPat((k) => at(k, n), i)) score += 40;
      if (hasPat((k) => at(n, k), i)) score += 40;
    }
  }
  // 四、深浅比例偏离一半
  let dark = 0;
  for (const v of grid) if (v) dark++;
  score += Math.floor(Math.abs((dark * 100) / grid.length - 50) / 5) * 10;
  return score;
}

/**
 * 画成 SVG。整张码合成一条 path——几百个 <rect> 在低端安卓上渲染肉眼可见地慢，
 * 而这张图正是要在手机上被看的。
 */
export function qrSvg(text: string, opts: { quiet?: number; className?: string } = {}): string {
  const q = opts.quiet ?? 4; // 标准要求四个模块的静默区，扫描器靠它找边
  const m = qrEncode(text);
  const dim = m.size + q * 2;
  let d = "";
  for (let y = 0; y < m.size; y++) {
    let x = 0;
    while (x < m.size) {
      if (!m.at(x, y)) {
        x++;
        continue;
      }
      let w = 1;
      while (x + w < m.size && m.at(x + w, y)) w++;
      d += `M${x + q} ${y + q}h${w}v1h-${w}z`;
      x += w;
    }
  }
  const cls = opts.className ? ` class="${opts.className}"` : "";
  return (
    `<svg${cls} viewBox="0 0 ${dim} ${dim}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" role="img">` +
    `<rect width="${dim}" height="${dim}" fill="#fff"/>` +
    `<path d="${d}" fill="#16181a"/>` +
    `</svg>`
  );
}
