/* ============================================================================
   站点图标
   ----------------------------------------------------------------------------
   正文里的链接前面那个小图标。三层，按「不联网 → 联网 → 不显示」排：

   1. **随包**。site-domains.ts 那份清单里的域名，图已经在 public/logos 里。打开就
      有、不联网也有、导出成图片时也在。链接落在招聘站和招聘系统上的比例很高，
      这一层能盖住大多数。
   2. **通用地球**。随包资产没有就不联网，由调用方画 lucide 的 Globe。
      **错的图标比没有图标更糟**，宁可空着。

   长尾 `/api/icon` 代理已退役：匿名唯一子域名会绕过边缘缓存，把一次图片请求放大成
   多次第三方抓取。高频站点由随包资产覆盖，其余稳定回落，不再把访问域名发给 Worker。
   ============================================================================ */

import { bundledLogo } from "./company-logo";
import { BUNDLED_LOGOS } from "./logo-manifest";
import { SITE_DOMAINS } from "./site-domains";

/* 清单里真有图的那些。site-domains 是「想要哪些」，logo-manifest 是「抓到了哪些」，
   两者的差集要按没有处理，否则会去要一个 404 的地址。按域名长度降序排，配下面的
   最长后缀匹配——gist.github.com 该落到 github.com，而 leetcode.cn 不能被
   leetcode.com 顶掉。 */
const BUNDLED_SITES: string[] = SITE_DOMAINS.filter((d) => BUNDLED_LOGOS.has(d)).sort(
  (a, b) => b.length - a.length
);

/* 同一家公司的另一个门牌。招聘系统的作业域名和它自己公司的域名不是一个：
   myworkdayjobs.com 是 Workday 给每个客户开的子域根，taleo.net 是甲骨文的 Taleo。
   这两个域名自己不发图标（试过谷歌、DuckDuckGo、icon.horse、站点自己那几条路），
   但它们背后那家公司的图标库里有。指到公司那张，比空着一个地球好。 */
const SITE_ALIAS: Record<string, string> = {
  "myworkdayjobs.com": "workday.com",
  "taleo.net": "oracle.com",
};

/**
 * 随包图标的地址。取不到返回空串。
 *
 * 按后缀匹配而不是剥子域名前缀：招聘系统的地址长成 boards.greenhouse.io、
 * 某公司.myworkdayjobs.com，"剥掉前缀留两段" 那套规则对它们各错一次。
 */
export function bundledSiteIcon(host: string): string {
  const h = host.toLowerCase().replace(/\.$/, "");
  for (const [from, to] of Object.entries(SITE_ALIAS)) {
    if ((h === from || h.endsWith(`.${from}`)) && BUNDLED_LOGOS.has(to)) return bundledLogo(to);
  }
  for (const d of BUNDLED_SITES) {
    if (h === d || h.endsWith(`.${d}`)) return bundledLogo(d);
  }
  /* 公司图标库里也可能正好有它。岗位地址十有八九长成 careers.<公司>.com，所以从最
     具体的那一段开始逐层往上剥，先命中的更具体。剥到只剩两段就停，不会拿 co.uk
     这种公共后缀去查（查了也不会命中，图标库里只有真域名）。 */
  const parts = h.split(".");
  for (let i = 0; i + 2 <= parts.length; i++) {
    const d = parts.slice(i).join(".");
    if (BUNDLED_LOGOS.has(d)) return bundledLogo(d);
  }
  return "";
}

const MISS_KEY = "gr_site_icon_miss";
/** 取不到的压多久再重试。网络抖一次不该让这个站这一整个会话都没图标。 */
const MISS_TTL = 24 * 60 * 60 * 1000;

/* 压制记录在内存里留一份。每挂一条链接都去解析一次 localStorage 是不行的——
   一条对话里十几个链接，每个都要 getItem 加 JSON.parse，而这份记录整个会话都不会
   被别人改。null 表示还没读过。 */
let missMemo: Record<string, number> | null = null;

function readMiss(): Record<string, number> {
  if (missMemo) return missMemo;
  let out: Record<string, number> = {};
  try {
    const raw = JSON.parse(localStorage.getItem(MISS_KEY) ?? "{}") as Record<string, unknown>;
    for (const [k, v] of Object.entries(raw)) if (typeof v === "number") out[k] = v;
  } catch {
    /* 无痕模式或存档坏了：当成没有压制记录，重新探一遍而已 */
    out = {};
  }
  missMemo = out;
  return out;
}

/** 这个主机名最近探过而且没探到 */
export function iconMissed(host: string): boolean {
  const at = readMiss()[host];
  return !!at && Date.now() - at < MISS_TTL;
}

export function markIconMissed(host: string): void {
  const c = readMiss();
  c[host] = Date.now();
  /* 只留最近的一批。这份记录没有上限的话，长期使用会把本机存储挤给工作台。 */
  const keep = Object.entries(c)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 200);
  missMemo = Object.fromEntries(keep);
  /* 落盘合并到下一帧：一屏图标可能同时失败十几个，每个都写一次 localStorage 会卡住
     主线程。内存里那份已经生效，这一帧内后面的链接不会再去探。 */
  queueMissFlush();
}

let flushing = false;
function queueMissFlush(): void {
  if (flushing) return;
  flushing = true;
  const write = () => {
    flushing = false;
    try {
      localStorage.setItem(MISS_KEY, JSON.stringify(missMemo ?? {}));
    } catch {
      /* 隐私模式禁写或配额满：内存里那份仍然生效，下次打开重新探一遍 */
    }
  };
  if (typeof queueMicrotask === "function") queueMicrotask(write);
  else setTimeout(write, 0);
}

/**
 * 退出登录时清掉（lib/auth.ts 的 logOut）。这份记录的键是主机名，连起来就是
 * 「他打开过哪些站」，不该留在这台机器上给下一个人看。
 */
export function clearSiteIconCache(): void {
  missMemo = null;
  try {
    localStorage.removeItem(MISS_KEY);
  } catch {
    /* 清不掉也没有别的降级动作可做 */
  }
}

/**
 * 这个主机名该用哪个地址取图。空串表示不用取，直接画通用地球。
 *
 * suspicious 的一律返回空串：同形异义伪装的地址配上一个真图标，等于帮着骗人。
 */
export function siteIconUrl(host: string, suspicious = false): string {
  if (!host || suspicious) return "";
  const local = bundledSiteIcon(host);
  if (local) return local;
  if (iconMissed(host)) return "";
  return "";
}
