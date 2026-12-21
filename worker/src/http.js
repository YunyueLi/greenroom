// HTTP response, CORS, body-size limits, and upstream error formatting helpers.
/* 这份常量里**没有** Access-Control-Allow-Origin。
   它由 withCors() 在响应即将发出时按请求的 Origin 逐条决定——白名单里才给，
   给的是那个 origin 本身，不是通配。以前这里写死 `*`，而 txt() 把它展开进每一个
   响应，于是任意网页都能直接调带用户数据和模型能力的接口。
   Allow-Origin 只能在拿得到 request 的地方决定，所以不能留在这个模块级常量里。 */
const CORS = {
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  /* Retry-After 不在 CORS 默认可读响应头里。不显式暴露的话，浏览器
     虽然收到了上游的等待时间，fetchWithRetry 却只能按本地的短退避盲撞。 */
  "Access-Control-Expose-Headers": "Retry-After",
  /* 少一个名字，浏览器就在预检那一步把整条请求挡掉，而且错误只出现在控制台里。
     X-Greenroom-Act 之前漏在这份名单外，托管用户的 /api/model 因此全线不通。 */
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-Greenroom-Act, X-Greenroom-Operation-Id, X-Greenroom-User-Operation-Id, X-Greenroom-Lifecycle-Version, X-Greenroom-Retry-Reason",
};
/* 所有普通 HTTP 响应的浏览器安全基线。业务路由可以给出更严格的值（例如分享页的
   no-referrer 与 CSP），统一出口只补缺项，不覆盖。HSTS 不加 preload：这个 API
   子域必须长期只走 HTTPS，但不把父域或浏览器预加载清单的生命周期绑进一次部署。 */
const RESPONSE_SECURITY_HEADERS = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};
const ENC = new TextEncoder();

/* extra 放在最后，所以调用方能覆盖 Cache-Control。默认 no-store 是对的——这个
   worker 的绝大多数响应带用户数据，不该被任何中间层留下来。实时岗位搜索是少数
   例外：只缓存公开结果十五分钟，避免相同查询重复产生外部搜索费用。 */
function txt(body, status = 200, ctype = "text/plain; charset=utf-8", extra = null) {
  return new Response(body, {
    status,
    headers: { ...CORS, "Content-Type": ctype, "Cache-Control": "no-store", ...(extra || {}) },
  });
}
function jsonResp(obj, status = 200, extra = null) {
  return txt(JSON.stringify(obj), status, "application/json; charset=utf-8", extra);
}

const KIB = 1024;
const MIB = 1024 * KIB;
const POST_BODY_LIMIT = 512 * KIB;
const POST_BODY_LIMITS = new Map([
  ["/api/vision", 9 * MIB],
  ["/api/resume-vision", 16 * MIB],
  ["/api/share", 2 * MIB],
  ["/api/share/fonts", 4 * MIB],
  ["/api/pay/hook/creem", 256 * KIB],
]);

/** Content-Length is only a fast rejection; the streaming counter is the actual
 * boundary for chunked bodies and dishonest clients. */
async function readPostBody(request, route) {
  const limit = POST_BODY_LIMITS.get(route) || POST_BODY_LIMIT;
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return { error: "too-big", limit };
  if (!request.body) return { text: "", limit };
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        try { await reader.cancel(); } catch (_) {}
        return { error: "too-big", limit };
      }
      chunks.push(value);
    }
  } catch (e) {
    return { error: "bad-body", limit };
  }
  return { text: new TextDecoder().decode(concatBytes(chunks, size)), limit };
}

function modelPayloadError(body) {
  if (!body || !Array.isArray(body.messages) || !body.messages.length) return "empty";
  if (body.messages.length > 80) return "too-many-messages";
  let chars = 0;
  for (const m of body.messages) {
    if (!m || typeof m !== "object") return "bad-message";
    if (!new Set(["system", "user", "assistant", "tool"]).has(m.role)) return "bad-role";
    if (typeof m.content === "string") chars += m.content.length;
    else if (Array.isArray(m.content)) {
      if (m.content.length > 20) return "too-many-parts";
      for (const part of m.content) chars += JSON.stringify(part || null).length;
    } else if (m.content != null) return "bad-content";
    if (chars > 350_000) return "messages-too-big";
  }
  if (body.tools != null) {
    if (!Array.isArray(body.tools) || body.tools.length > 64) return "too-many-tools";
    if (JSON.stringify(body.tools).length > 120_000) return "tools-too-big";
  }
  return null;
}
async function respSnippet(resp, limit = 500) {
  if (!resp || !resp.body) return "";
  const reader = resp.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (size < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
    }
    if (size >= limit) {
      try { await reader.cancel(); } catch (_) {}
    }
  } catch (e) {}
  return new TextDecoder().decode(concatBytes(chunks, Math.min(size, limit))).slice(0, limit);
}

/** 只保留上游错误里可用于路由诊断的短标签，不记对话或原始报文。 */
function safeUpstreamLabel(value) {
  const s = String(value == null ? "" : value).trim().slice(0, 80);
  return /^[a-z0-9 ._:/-]+$/i.test(s) ? s : "";
}

function upstreamFailureInfo(resp, raw) {
  let errorType = "", providerCode = "", provider = "";
  try {
    const parsed = JSON.parse(raw || "{}");
    const error = parsed && typeof parsed.error === "object" ? parsed.error : null;
    const metadata = error && typeof error.metadata === "object" ? error.metadata : null;
    errorType = safeUpstreamLabel(metadata && metadata.error_type);
    providerCode = safeUpstreamLabel(metadata && metadata.provider_code);
    provider = safeUpstreamLabel(metadata && metadata.provider_name);
  } catch (_) {}
  const retry = String(resp && resp.headers && resp.headers.get("Retry-After") || "").trim();
  const retryAfter = /^\d{1,6}$/.test(retry)
    ? retry
    : Number.isFinite(Date.parse(retry))
      ? new Date(Date.parse(retry)).toUTCString()
      : "";
  return { errorType, providerCode, provider, retryAfter };
}

function byokUpstreamCode(status) {
  return status === 401 || status === 403 ? "byok-key-rejected" : status === 402 ? "byok-provider-balance" : "byok-upstream-unavailable";
}

async function upstreamErrorResponse(up, { event, requestId = "", model = "", region = "", onUsage = null, byok = false }) {
  if (byok) {
    await up.body?.cancel();
    console.log(JSON.stringify({ event, requestId, status: up.status, model, payer: "user" }));
    if (onUsage?.failure) await onUsage.failure("upstream-" + up.status);
    return jsonResp({ error: byokUpstreamCode(up.status) }, up.status === 429 ? 429 : 502);
  }
  const raw = await respSnippet(up);
  const failure = upstreamFailureInfo(up, raw);
  console.log(JSON.stringify({
    event,
    requestId,
    status: up.status,
    model,
    region,
    provider: failure.provider,
    error_type: failure.errorType,
    provider_code: failure.providerCode,
    retry_after: failure.retryAfter,
  }));
  if (onUsage && onUsage.failure) onUsage.failure("upstream-" + up.status);
  return jsonResp(
    { error: "upstream" },
    up.status,
    failure.retryAfter ? { "Retry-After": failure.retryAfter } : null,
  );
}
function concatBytes(chunks, size) {
  const out = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    const slice = c.slice(0, Math.max(0, size - off));
    out.set(slice, off);
    off += slice.byteLength;
    if (off >= size) break;
  }
  return out;
}

const CN_REGION = new Set(["CN", "HK", "MO"]);
const regionOf = (req) => (CN_REGION.has((req && req.cf && req.cf.country) || "") ? "cn" : "intl");

/**
 * 公开价目使用边缘国家码。Wrangler 本机运行时固定模拟美国，若不留一个仅 staging
 * 可用的覆盖项，中国区本地验收永远只能看到美元，人民币分支只能靠单元测试猜。
 * 预览覆盖值由运行环境提供，而不是从请求读取；production 即使误留同名变量也明确忽略，访客不能
 * 用查询参数或请求头改币种、把自己送进另一条结算渠道。
 */
function marketCountry(req, env) {
  if (String(env.APP_MODE || "").trim().toLowerCase() === "staging") {
    const override = String(env.STAGING_MARKET_COUNTRY || "").trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(override)) return override;
  }
  return String((req && req.cf && req.cf.country) || "").trim().toUpperCase();
}

function finiteOrNull(v) {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/* ---------------- 跨源与配置门禁 ----------------------------------------------
   放在业务分发外面，理由是这两件事必须对**每一个**响应成立，包括流式响应和各条
   早退分支。以前 Allow-Origin 由 txt() 从一个写死 `*` 的常量里展开，任意网页都能
   直接调带用户数据和模型能力的接口；配置校验则完全不存在，缺一个 secret 会让
   gate() 第一句就放行。 */

/** 这次请求该不该给 Allow-Origin，给哪一个。不在白名单就一个都不给。 */
function corsOrigin(cfg, origin) {
  if (!origin) return null;                       // 同源或非浏览器发起，不需要这个头
  if (cfg.origins.has(origin)) return origin;
  return null;
}

/**
 * 把 Allow-Origin 贴到响应上。
 *
 * 已经自带 Allow-Origin 的响应不动：站点图标与分享字体是公开的静态字节，它们要
 * 带 `*` 才能被 <img> 与 html-to-image 取到，那是有意的（见各自的注释）。
 * WebSocket 升级响应也不动，101 重建不出来。
 */
function withCors(res, allowOrigin) {
  if (!res || res.webSocket || res.status === 101) return res;
  const headers = new Headers(res.headers);
  if (!headers.has("Access-Control-Allow-Origin")) {
    /* Vary 要贴给这条路上的**每一个**响应，包括不放行的那一支。否则同一 URL 在
       不同来源之间共用缓存时，先进入缓存的 CORS 形状会污染后续响应。

       字体与图标自带公开的 `*`，必须原样保留；以前这里直接 return，结果也绕过了
       下面的安全头。现在只跳过 CORS 改写，不再跳过统一响应加固。 */
    headers.append("Vary", "Origin");
    if (allowOrigin) headers.set("Access-Control-Allow-Origin", allowOrigin);
  }
  for (const [name, value] of Object.entries(RESPONSE_SECURITY_HEADERS)) {
    if (!headers.has(name)) headers.set(name, value);
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export {
  CORS, RESPONSE_SECURITY_HEADERS, ENC, KIB, MIB, POST_BODY_LIMIT, POST_BODY_LIMITS,
  txt, jsonResp, readPostBody, modelPayloadError, respSnippet, safeUpstreamLabel,
  upstreamFailureInfo, byokUpstreamCode, upstreamErrorResponse, concatBytes,
  CN_REGION, regionOf, marketCountry, finiteOrNull, corsOrigin, withCors,
};
