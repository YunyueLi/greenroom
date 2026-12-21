import { escapeHtml as esc, sha256Hex, toHex as hex } from "../../../shared/runtime.js";
import { ENC, MIB, txt, jsonResp } from "../http.js";
import { verifyUser } from "../auth.js";
import { capabilityBlock, loadConfig, shareReadBlock } from "../config/load.js";
import { featureErrorBody } from "../config/errors.js";

/**
 * Read-only resume snapshot sharing (`/api/share*`, `/s/<code>`, `/<code>`).
 *
 * Stores immutable sanitized HTML/CSS snapshots + deduplicated WOFF2 font subsets
 * with 8-char random capability codes, `X-Robots-Tag: noindex`, strict CSP,
 * per-user active link limits (20), and automatic expiry/tombstone cleanup.
 */

/* 短码字母表：去掉 0/O/o 和 1/I/l 这两组抄错就打错的字符，剩 56 个。
   八位是 56^8 ≈ 9.7×10^13 种，约 2^46.5——地址就是凭证，猜不到才算安全。 */
const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const CODE_LEN = 8;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LEN}}$`);

/** 一份快照的上限。D1 单行有上限，超过就该在这里说清楚，而不是让 INSERT 崩掉 */
const SHARE_MAX_BYTES = 1_000_000;
/** 一个人同时有效的链接数。不计费，所以用条数框住，见上面「不计费」那段 */
const SHARE_MAX_LIVE = 20;
const SHARE_DAYS_DEFAULT = 7;
const SHARE_DAYS_MAX = 30;
/** 到期之后墓碑还留多久。留着是为了让老链接回 410 而不是 404 */
const SHARE_TOMB_DAYS = 7;
const FONT_MAX_BYTES = 400_000;
const FONT_MAX_BATCH = 8;
const FONT_ID_RE = /^[0-9a-f]{24}$/;

/**
 * 短链挂在哪个域名下。
 *
 * 二维码要好扫，链接就得短——密度越低，隔着屏幕反光也能一次扫中。所以短链走一个
 * 专门的短域名（SHARE_HOST），而不是 API 那个长域名。没配就用这次请求自己的域名，
 * 未配置时回落到当前请求域名；正式产品显式配置短域名。
 */
function shareHost(env, url) {
  return (env.SHARE_HOST || "").trim() || url.host;
}
/* 根路径直接是短码：`https://s.ungetsu.net/xxxxxxxx` 正好三十个字符，落在二维码
   版本 3（29×29 模块）。`/s/<code>` 是同一页的别名，两条都通。 */
function shareUrl(env, url, code) {
  return `https://${shareHost(env, url)}/${code}`;
}

function newCode() {
  const n = CODE_ALPHABET.length;
  /* 256 不是 56 的整数倍，直接取模会让前 32 个字符出现得更频繁。超过 224 的字节
     丢掉重摇，分布才是平的——这一条不影响能不能用，只影响猜中的难度。 */
  const limit = 256 - (256 % n);
  let out = "";
  while (out.length < CODE_LEN) {
    const buf = crypto.getRandomValues(new Uint8Array(CODE_LEN * 2));
    for (const b of buf) {
      if (b >= limit) continue;
      out += CODE_ALPHABET[b % n];
      if (out.length === CODE_LEN) break;
    }
  }
  return out;
}

function b64Bytes(s) {
  const bin = atob(String(s || ""));
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
function bytesB64(u) {
  let bin = "";
  for (let i = 0; i < u.length; i += 0x8000) {
    bin += String.fromCharCode(...u.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function woff2Valid(raw) {
  if (!(raw instanceof Uint8Array) || raw.length < 48) return false;
  if (!(raw[0] === 0x77 && raw[1] === 0x4f && raw[2] === 0x46 && raw[3] === 0x32)) return false;
  const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const length = v.getUint32(8, false);
  const tables = v.getUint16(12, false);
  const reserved = v.getUint16(14, false);
  const sfntSize = v.getUint32(16, false);
  const compressed = v.getUint32(20, false);
  const metaOffset = v.getUint32(28, false);
  const metaLength = v.getUint32(32, false);
  const metaOriginal = v.getUint32(36, false);
  const privateOffset = v.getUint32(40, false);
  const privateLength = v.getUint32(44, false);
  if (length !== raw.length || !tables || tables > 63 || reserved !== 0) return false;
  if (!sfntSize || sfntSize > 32 * MIB || !compressed || compressed > raw.length - 48) return false;
  if ((metaOffset === 0) !== (metaLength === 0) || (metaLength === 0) !== (metaOriginal === 0)) return false;
  if (metaOffset && (metaOffset < 48 || metaOffset + metaLength > raw.length)) return false;
  if ((privateOffset === 0) !== (privateLength === 0)) return false;
  if (privateOffset && (privateOffset < 48 || privateOffset + privateLength > raw.length)) return false;
  return true;
}

/* Parse and reserialize the fragment with a strict element/attribute allowlist.
   Regex replacement can concatenate attacker-controlled fragments into a new
   tag (for example meta refresh); an HTML parser defines the token boundaries. */
const SHARE_TAGS = new Set([
  "a", "address", "article", "b", "blockquote", "br", "caption", "code", "col", "colgroup", "dd", "div", "dl", "dt",
  "em", "figcaption", "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "i", "img", "li",
  "main", "ol", "p", "pre", "s", "section", "small", "span", "strong", "sub", "sup", "table", "tbody",
  "td", "tfoot", "th", "thead", "tr", "u", "ul",
]);
const SHARE_DROP_CONTENT = new Set(["script", "style", "svg", "math", "template", "iframe", "object", "embed"]);
function safeShareHref(v) {
  const s = String(v || "").trim();
  return /^(https:\/\/|mailto:|tel:)/i.test(s) ? s.slice(0, 2000) : null;
}
function unsafeCssSyntax(v) {
  const s = String(v || "");
  /* CSS comments are unnecessary in the serialized snapshot and can split a
     dangerous token (for example `beh\/**\/avior`). Reject them instead of
     trying to normalize attacker-controlled text and accidentally joining two
     harmless fragments into a new declaration. `behavior` must be matched at
     a declaration boundary: a suffix match would also reject the legitimate
     `scroll-behavior` emitted by the app's reduced-motion stylesheet. */
  return /\/\*|<\s*\/?\s*(style|script)\b|@(?:import|namespace)\b|expression\s*\(|(?:^|[;{])\s*(?:behavior|-moz-binding)\s*:/i.test(s);
}
function safeInlineStyle(v) {
  const s = String(v || "");
  return /url\s*\(/i.test(s) || unsafeCssSyntax(s) ? null : s.slice(0, 20_000);
}
async function scrubHtml(s) {
  const rewriter = new HTMLRewriter().on("*", {
    element(el) {
      const tag = String(el.tagName || "").toLowerCase();
      if (!SHARE_TAGS.has(tag)) {
        if (SHARE_DROP_CONTENT.has(tag)) el.remove();
        else el.removeAndKeepContent();
        return;
      }
      for (const [rawName, rawValue] of [...el.attributes]) {
        const name = rawName.toLowerCase();
        const common = name === "class" || name === "id" || name === "role" || name === "title" ||
          name === "lang" || name === "dir" || name.startsWith("aria-") || name.startsWith("data-") ||
          name === "width" || name === "height" || name === "colspan" || name === "rowspan";
        if (common) continue;
        if (name === "style") {
          const safe = safeInlineStyle(rawValue);
          if (safe == null) el.removeAttribute(rawName); else el.setAttribute("style", safe);
          continue;
        }
        if (tag === "a" && name === "href") {
          const safe = safeShareHref(rawValue);
          if (safe) el.setAttribute("href", safe); else el.removeAttribute(rawName);
          continue;
        }
        if (tag === "a" && name === "target" && rawValue === "_blank") continue;
        if (tag === "img" && name === "src" && /^data:image\/(png|jpeg|webp|gif);base64,/i.test(rawValue)) continue;
        if (tag === "img" && name === "alt") continue;
        el.removeAttribute(rawName);
      }
      if (tag === "a") el.setAttribute("rel", "noreferrer noopener");
    },
  });
  return await rewriter.transform(new Response(String(s || ""), {
    headers: { "content-type": "text/html; charset=utf-8" },
  })).text();
}
function scrubCss(s) {
  let css = String(s || "").slice(0, SHARE_MAX_BYTES);
  if (unsafeCssSyntax(css)) {
    return "";
  }
  css = css.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (_m, _q, raw) => {
    const u = String(raw || "").trim();
    if (/^\/s\/f\/[0-9a-f]{24}\.woff2$/i.test(u)) return `url("${u}")`;
    if (/^data:image\/(png|jpeg|webp|gif);base64,/i.test(u)) return `url("${u}")`;
    return "url(\"\")";
  });
  return css;
}

/**
 * 只读页自己按屏幕宽度缩。
 *
 * 纸是固定宽度的（A4 794px、Letter 816px），手机屏幕三百多。`zoom` 会连带影响
 * 布局，所以缩完文档高度也跟着对，不像 transform: scale 那样在下面留一大片空白。
 * 断点那两档是没有脚本时的兜底，有脚本就换成量出来的准确比例。
 *
 * 这段脚本是这一页唯一允许执行的东西：CSP 里按它的 sha-256 放行（见
 * shareCsp），所以任何别的内联脚本——包括从稿子里混进来的——都不会跑。
 */
const SHARE_FIT_JS = `(function(){var w=document.getElementById('gr-pages');if(!w)return;function f(){w.style.setProperty('--gr-k','1');var n=w.getBoundingClientRect().width;if(!n)return;var a=document.documentElement.clientWidth-16;w.style.setProperty('--gr-k',String(Math.min(1,a/n)));}f();addEventListener('resize',f);addEventListener('orientationchange',f);})()`;

let _fitHash = null;
/** CSP 里给那段脚本签的名。现算并记住，改了脚本不用记着同步一个常量 */
async function fitScriptHash() {
  if (_fitHash) return _fitHash;
  const d = await crypto.subtle.digest("SHA-256", ENC.encode(SHARE_FIT_JS));
  let s = "";
  for (const b of new Uint8Array(d)) s += String.fromCharCode(b);
  _fitHash = `'sha256-${btoa(s)}'`;
  return _fitHash;
}

async function shareHeaders(extra) {
  return {
    "Content-Type": "text/html; charset=utf-8",
    /* 撤回和到期要立刻生效，中间层留一份就等于「已经失效的链接还能打开」 */
    "Cache-Control": "no-store, max-age=0",
    /* 简历不该被搜索引擎收录、不该进快照库。noindex 是这一条里最要紧的那个词 */
    "X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    /* default-src 'none' 是根：这一页不许连任何外部地址。字体只许同源（就是我们
       自己的 /s/f/），样式只许内联（纸上到处是 style=""，避不开），脚本只许上面
       那一段签过名的。frame-ancestors 'none' 让它不能被别人套进 iframe 里。 */
    "Content-Security-Policy":
      "default-src 'none'; img-src 'self' data:; font-src 'self' data:; style-src 'unsafe-inline'; " +
      `script-src ${await fitScriptHash()}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    ...(extra || {}),
  };
}

/** 到期那句话。只读页不知道看的人是谁，所以按稿子本身的语言写 */
const SHARE_TEXT = {
  zh: {
    /* 「日」后面不留空格：中文里空格只用来隔开数字和汉字，`19 日 之前` 那一下会
       在页脚看成断开的两截。 */
    until: (d) => `这份简历的分享链接在 ${d}之前有效`,
    goneTitle: "链接已经失效",
    goneBody: "简历的分享链接有有效期，过期或者本人撤回之后就打不开了。还需要的话，请他再发一份。",
  },
  en: {
    until: (d) => `This shared resume stays open until ${d}`,
    goneTitle: "This link is closed",
    goneBody: "Shared resume links expire, and the owner can close one at any time. Ask them for a fresh link.",
  },
};

function fmtDay(iso, lang) {
  const d = new Date(iso);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  if (lang === "en") {
    const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${MON[m - 1]} ${day}, ${y}`;
  }
  return `${y} 年 ${m} 月 ${day} 日`;
}

/* 只读页自己那一层壳的样式。用字面色值，不用产品的令牌——这一页要在别人的手机上
   独立成立，不该依赖快照里恰好带了哪几个变量。 */
const SHARE_SHELL_CSS = `
html{color-scheme:light only;background:#f1f2f3;-webkit-text-size-adjust:100%}
body{margin:0;padding:14px 8px 30px;background:#f1f2f3}
#gr-pages{width:max-content;margin:0 auto;zoom:var(--gr-k,1);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
#gr-pages .sheet{box-shadow:0 1px 3px rgb(0 0 0/.12),0 10px 28px rgb(0 0 0/.09)}
#gr-pages .sheet+.sheet{margin-top:14px}
.gr-foot{max-width:520px;margin:0 auto;padding:20px 14px 0;text-align:center;font:12px/1.7 -apple-system,system-ui,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;color:#71787a}
.gr-gone{max-width:420px;margin:0 auto;padding:22vh 20px 0;text-align:center;font:15px/1.8 -apple-system,system-ui,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;color:#3d4244}
.gr-gone h1{margin:0 0 10px;font-size:17px;font-weight:600}
.gr-gone p{margin:0;color:#71787a;font-size:13.5px}
/* 没有脚本时的兜底两档。有脚本就被量出来的准确比例盖掉 */
@media (max-width:480px){#gr-pages{--gr-k:.44}}
@media (min-width:481px) and (max-width:860px){#gr-pages{--gr-k:.7}}
@media print{body{padding:0;background:#fff}#gr-pages{zoom:1}#gr-pages .sheet{box-shadow:none}.gr-foot{display:none}}
`;

/** 把客户端交来的那几张纸装成一份能独立打开的文档 */
async function shareDoc({ body, css, title, lang, expires }) {
  const T = SHARE_TEXT[lang] || SHARE_TEXT.zh;
  const head = title ? esc(title) : lang === "en" ? "Resume" : "简历";
  const safeBody = await scrubHtml(body);
  return (
    `<!doctype html><html lang="${lang === "en" ? "en" : "zh-CN"}"><head>` +
    `<meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    /* 头上那条 X-Robots-Tag 是硬要求；这一行是给「把页面存下来再打开」的情形留的 */
    `<meta name="robots" content="noindex,nofollow,noarchive">` +
    /* 安卓 Chrome 的自动深色会把浅色页面整页压暗，简历被压暗就不是他发出去的那一份 */
    `<meta name="color-scheme" content="light only">` +
    `<title>${head}</title>` +
    `<style>${SHARE_SHELL_CSS}${scrubCss(css)}</style>` +
    `</head><body>` +
    `<div id="gr-pages">${safeBody}</div>` +
    `<p class="gr-foot">${esc(T.until(fmtDay(expires, lang)))}</p>` +
    `<script>${SHARE_FIT_JS}</script>` +
    `</body></html>`
  );
}

async function shareGone(status, lang, accept) {
  const T = SHARE_TEXT[lang] || SHARE_TEXT.zh;
  const doc =
    `<!doctype html><html lang="${lang === "en" ? "en" : "zh-CN"}"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="robots" content="noindex,nofollow,noarchive">` +
    `<meta name="color-scheme" content="light only">` +
    `<title>${esc(T.goneTitle)}</title><style>${SHARE_SHELL_CSS}</style></head>` +
    `<body><div class="gr-gone"><h1>${esc(T.goneTitle)}</h1><p>${esc(T.goneBody)}</p></div></body></html>`;
  /* 失效页也走同一条压缩路径：它同样是 text/html，同样会被边缘插信标 */
  return await shareResponse(doc, accept, status);
}

/** 分享写入与撤回使用同一套托管账号身份。 */
async function shareOwner(request, env) {
  const u = await verifyUser(request, env);
  return u ? u.userId : null;
}

async function missingFonts(env, ids) {
  const want = [...new Set(ids)];
  if (!want.length) return [];
  const have = new Set();
  /* D1 一条语句最多 100 个参数，分批问 */
  for (let i = 0; i < want.length; i += 80) {
    const chunk = want.slice(i, i + 80);
    const r = await env.SHARE.prepare(
      `SELECT id FROM gr_share_fonts WHERE id IN (${chunk.map(() => "?").join(",")})`
    ).bind(...chunk).all();
    for (const row of r.results || []) have.add(row.id);
  }
  return want.filter((id) => !have.has(id));
}

/**
 * 登记字体分片，或者先问哪几片还没有。
 *
 * 服务端自己算哈希、自己定地址，不认客户端报上来的那个 id。这一条是内容寻址成立的
 * 前提：照抄客户端的 id，就等于允许任何人把自己的字节停在别人分享已经指着的那个
 * 地址上，把别人的简历换成另一副字形。
 *
 * 还要认 woff2 的头四个字节。/s/f/ 是公开可读的，少了这道校验它就是一个挂在我们
 * 域名下的通用文件柜。
 */
async function handleShareFonts(request, env, body, requestId) {
  {
    const block = capabilityBlock(loadConfig(env), "shareWrite");
    if (block) return jsonResp(featureErrorBody(requestId), 503);
  }
  const owner = await shareOwner(request, env);
  if (!owner) return jsonResp({ error: "login", message: "请登录后再生成分享链接" }, 401);

  if (Array.isArray(body.ids)) {
    const ids = body.ids.filter((s) => typeof s === "string" && FONT_ID_RE.test(s)).slice(0, 200);
    return jsonResp({ missing: await missingFonts(env, ids) });
  }

  const items = (Array.isArray(body.items) ? body.items : []).slice(0, FONT_MAX_BATCH);
  if (!items.length) return jsonResp({ error: "empty" }, 400);
  const now = new Date().toISOString();
  const stmts = [];
  for (const it of items) {
    if (!it || typeof it.b64 !== "string" || typeof it.id !== "string" || !FONT_ID_RE.test(it.id)) {
      return jsonResp({ error: "bad-font" }, 400);
    }
    let raw;
    try { raw = b64Bytes(it.b64); } catch (e) { return jsonResp({ error: "bad-font" }, 400); }
    if (!raw.length || raw.length > FONT_MAX_BYTES) return jsonResp({ error: "too-big" }, 413);
    if (!woff2Valid(raw)) {
      return jsonResp({ error: "not-woff2" }, 400);
    }
    const id = (await sha256Hex(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))).slice(0, 24);
    if (id !== it.id) return jsonResp({ error: "hash-mismatch" }, 400);
    stmts.push(
      env.SHARE.prepare("INSERT OR IGNORE INTO gr_share_fonts (id,b64,size,created_at) VALUES (?,?,?,?)")
        .bind(id, bytesB64(raw), raw.length, now),
      env.SHARE.prepare(
        "INSERT INTO gr_share_font_owner (user_id,id,created_at,last_used) VALUES (?,?,?,?) " +
        "ON CONFLICT(user_id,id) DO UPDATE SET last_used=excluded.last_used"
      ).bind(owner, id, now, now)
    );
  }
  try {
    await env.SHARE.batch(stmts);
  } catch (e) {
    if (/font (object|byte) quota/i.test(String((e && e.message) || e))) {
      return jsonResp({ error: "limit", kind: "fonts" }, 429);
    }
    throw e;
  }
  return jsonResp({ ok: true, stored: items.length });
}

/** 收一份渲染好的只读稿，回一个短码 */
async function handleShareCreate(request, env, body, url, requestId) {
  {
    const block = capabilityBlock(loadConfig(env), "shareWrite");
    if (block) return jsonResp(featureErrorBody(requestId), 503);
  }
  const owner = await shareOwner(request, env);
  if (!owner) return jsonResp({ error: "login", message: "请登录后再生成分享链接" }, 401);

  const rawBody = String(body.body || "");
  if (!rawBody.trim()) return jsonResp({ error: "empty" }, 400);
  const lang = body.lang === "en" ? "en" : "zh";
  const title = String(body.title || "").slice(0, 60);
  const days = Math.min(SHARE_DAYS_MAX, Math.max(1, Math.round(+body.days || SHARE_DAYS_DEFAULT)));
  const fonts = (Array.isArray(body.fonts) ? body.fonts : [])
    .filter((s) => typeof s === "string" && FONT_ID_RE.test(s)).slice(0, 200);

  /* 字体先到，链接才发。反过来的话，链接已经能打开、字体还没登记，头几秒扫码的人
     看到的是系统字体那一版——而他不会知道，也没法重发。 */
  const lack = await missingFonts(env, fonts);
  if (lack.length) return jsonResp({ error: "fonts-missing", missing: lack }, 409);

  const now = new Date();
  const nowIso = now.toISOString();
  const expires = new Date(now.getTime() + days * 86400000).toISOString();
  const html = await shareDoc({ body: rawBody, css: String(body.css || ""), title, lang, expires });
  const bytes = ENC.encode(html).length;
  if (bytes > SHARE_MAX_BYTES) return jsonResp({ error: "too-big", limit: SHARE_MAX_BYTES, bytes }, 413);

  const live = await env.SHARE.prepare(
    "SELECT COUNT(*) AS n FROM gr_shares WHERE user_id=? AND revoked_at IS NULL AND expires_at>?"
  ).bind(owner, nowIso).first();
  if (live && (live.n | 0) >= SHARE_MAX_LIVE) {
    return jsonResp({ error: "limit", limit: SHARE_MAX_LIVE }, 429);
  }

  /* 撞码的概率是 9.7×10^13 里挑一个，但撞上就不能覆盖别人那一条，所以让主键去挡，
     挡住了重摇。 */
  for (let i = 0; i < 5; i++) {
    const code = newCode();
    try {
      const stmts = [];
      for (const id of fonts) {
        stmts.push(
          env.SHARE.prepare(
            "INSERT INTO gr_share_font_owner (user_id,id,created_at,last_used) " +
            "SELECT ?,id,?,? FROM gr_share_fonts WHERE id=? " +
            "ON CONFLICT(user_id,id) DO UPDATE SET last_used=excluded.last_used"
          ).bind(owner, nowIso, nowIso, id)
        );
      }
      stmts.push(
        env.SHARE.prepare(
          "INSERT INTO gr_shares (code,user_id,html,title,lang,fonts,bytes,expires_at,created_at) VALUES (?,?,?,?,?,?,?,?,?)"
        ).bind(code, owner, html, title, lang, JSON.stringify(fonts), bytes, expires, nowIso)
      );
      for (const id of fonts) {
        stmts.push(
          env.SHARE.prepare(
            "INSERT INTO gr_share_font_ref (code,font_id,user_id,created_at) VALUES (?,?,?,?)"
          ).bind(code, id, owner, nowIso)
        );
      }
      await env.SHARE.batch(stmts);
      return jsonResp({ code, url: shareUrl(env, url, code), expires, created: nowIso, days });
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (/share (live|row|daily|byte) quota|font (object|byte) quota/i.test(msg)) {
        return jsonResp({ error: "limit" }, 429);
      }
      if (!/UNIQUE|constraint/i.test(msg)) throw e;
    }
  }
  return jsonResp({ error: "server", message: "短码没摇出空位，请重试" }, 500);
}

/** 立刻失效。稿子本身抹掉，只留一块墓碑——「这个链接过期了」和「没这个链接」不是同一句话 */
async function handleShareRevoke(request, env, body, requestId) {
  {
    const block = capabilityBlock(loadConfig(env), "shareWrite");
    if (block) return jsonResp(featureErrorBody(requestId), 503);
  }
  const owner = await shareOwner(request, env);
  if (!owner) return jsonResp({ error: "login" }, 401);
  const code = String(body.code || "");
  if (!CODE_RE.test(code)) return jsonResp({ error: "not-found" }, 404);
  const r = await env.SHARE.prepare(
    "UPDATE gr_shares SET html='', revoked_at=? WHERE code=? AND user_id=? AND revoked_at IS NULL"
  ).bind(new Date().toISOString(), code, owner).run();
  /* 别人的短码在这里和不存在的短码回同一句：这个接口不该变成一个「这个码有没有人用」
     的探针。已经撤回过的也回 ok，重复点一下不该报错。 */
  if (r.meta && r.meta.changes === 0) {
    const mine = await env.SHARE.prepare("SELECT revoked_at FROM gr_shares WHERE code=? AND user_id=?")
      .bind(code, owner).first();
    if (!mine) return jsonResp({ error: "not-found" }, 404);
  }
  return jsonResp({ ok: true });
}

/**
 * 只读页的响应。
 *
 * 这里**没有**自己压缩。试过：Cloudflare 的边缘会给 `text/html` 自动插一段 Web
 * Analytics 的信标脚本（只在请求头声明 `Accept: text/html` 时插，curl 默认量不出来），
 * 而这一页的合同是不连任何外部地址。想过用「源站自己压好，边缘就没法改写正文」绕开，
 * 实测**把页面弄坏了**：边缘照样接手，响应头换成 `content-encoding: br`，正文却还是
 * 我们压的 gzip，客户端直接解不开（curl 报 56，浏览器同理）。所以这条路封了。
 *
 * 正路是给 zone 加一条 Configuration Rule（`disable_rum` 限定这个主机名）。需要一枚带
 * Zone → Config Rules → Edit 的接口令牌，wrangler 这枚 OAuth 令牌只有 zone 只读，
 * 建令牌只有账号本人做得了。规则加上之前，那段脚本会出现在源码里，但 CSP 的
 * `default-src 'none'` 拦死了它——不加载、不执行、没有数据外流，只是访问者控制台会多
 * 一行报错。scripts/check-share.mjs 第 14 节那两条红着的断言就是守这一件，规则加上自然转绿。
 */
async function shareResponse(html, accept, status) {
  return new Response(html, { status, headers: await shareHeaders() });
}

/** 只读页。不要登录——收到二维码的人没有我们的账号，地址本身就是凭证 */
async function serveShare(env, code, accept) {
  /* 读取这一半也要认开关。原来只看 !env.SHARE，于是把 SHARE_ENABLED 关掉之后
     readiness 报着「已关闭」，每一份已经发出去的稿子还在照常对外提供——出事时
     想拉闸拉不动。 */
  if (shareReadBlock(loadConfig(env))) return await shareGone(404, "zh", accept);
  if (!env.SHARE || !CODE_RE.test(code)) return await shareGone(404, "zh", accept);
  let row;
  try {
    row = await env.SHARE.prepare("SELECT html,lang,expires_at,revoked_at FROM gr_shares WHERE code=?")
      .bind(code).first();
  } catch (e) {
    return await shareGone(500, "zh", accept);
  }
  if (!row) return await shareGone(404, "zh", accept);
  const lang = row.lang === "en" ? "en" : "zh";
  const dead = !!row.revoked_at || !row.html || Date.parse(row.expires_at) <= Date.now();
  if (dead) return await shareGone(410, lang, accept);
  return await shareResponse(row.html, accept);
}

/** 字体分片。地址就是内容的哈希，所以可以永久缓存 */
async function serveFont(env, id) {
  /* 字体分片跟只读页共用一个开关。原来只有 serveShare 问了 shareReadBlock，这条
     没问，于是把 SHARE_ENABLED 关掉之后，readiness 报着「已关闭」而字体还在对外供。
     它是同一个 SHARE 库里的用户材料衍生物（子集里只留那份简历用到的字），
     闸拉下来就该一起停。 */
  if (shareReadBlock(loadConfig(env))) return new Response("not found", { status: 404 });
  if (!env.SHARE) return txt("not found", 404);
  let row;
  try {
    row = await env.SHARE.prepare("SELECT b64 FROM gr_share_fonts WHERE id=?").bind(id).first();
  } catch (e) {
    return txt("not found", 404);
  }
  if (!row || !row.b64) return txt("not found", 404);
  let bytes;
  try { bytes = b64Bytes(row.b64); } catch (e) { return txt("not found", 404); }
  return new Response(bytes, {
    headers: {
      "Content-Type": "font/woff2",
      /* 内容寻址：字节变了地址就变了，所以这一份永远不会过期 */
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

/**
 * 定时清理。
 *
 * 到期就把稿子抹掉，别让简历在库里躺过它该有的寿命；行本身留三十天当墓碑，好让
 * 老链接回 410 而不是 404——对扫码的人来说「这个链接过期了」和「没这个链接」是
 * 两句不同的话。三十天之后整行删掉，那时已经没人会再点那个二维码。
 */
async function sweepShares(env) {
  if (!env.SHARE) return { ok: false, reason: "no-store" };
  const now = new Date();
  const nowIso = now.toISOString();
  const tomb = new Date(now.getTime() - SHARE_TOMB_DAYS * 86400000).toISOString();
  const fontStale = new Date(now.getTime() - 86400000).toISOString();
  try {
    const a = await env.SHARE.prepare("UPDATE gr_shares SET html='' WHERE expires_at<=? AND html<>''").bind(nowIso).run();
    const b = await env.SHARE.prepare("DELETE FROM gr_shares WHERE expires_at<=?").bind(tomb).run();
    const c = await env.SHARE.prepare(
      "DELETE FROM gr_share_font_owner WHERE last_used<=? AND NOT EXISTS " +
      "(SELECT 1 FROM gr_share_font_ref r WHERE r.user_id=gr_share_font_owner.user_id AND r.font_id=gr_share_font_owner.id)"
    ).bind(fontStale).run();
    const d = await env.SHARE.prepare(
      "DELETE FROM gr_share_fonts WHERE NOT EXISTS (SELECT 1 FROM gr_share_font_owner o WHERE o.id=gr_share_fonts.id) " +
      "AND NOT EXISTS (SELECT 1 FROM gr_share_font_ref r WHERE r.font_id=gr_share_fonts.id)"
    ).run();
    return {
      ok: true,
      emptied: (a.meta && a.meta.changes) | 0,
      deleted: (b.meta && b.meta.changes) | 0,
      ownersDeleted: (c.meta && c.meta.changes) | 0,
      fontsDeleted: (d.meta && d.meta.changes) | 0,
    };
  } catch (e) {
    return { ok: false, reason: String((e && e.message) || e).slice(0, 160) };
  }
}

export {
  CODE_RE, shareHost, shareUrl, woff2Valid, scrubHtml, scrubCss,
  handleShareFonts, handleShareCreate, handleShareRevoke, serveShare, serveFont, sweepShares,
};
