/**
 * 读环境、逐能力校验、给出一份不可变的配置报告。
 *
 * 全程不抛异常：调用方拿到报告自己决定怎么处置。也不打印任何值，只打印键名。
 */
import {
  CAPABILITIES,
  GATE_EXEMPT,
  MODES,
  ROUTES,
  SHARE_READ_CAPABILITY,
} from "./schema.js";

const TRUE_RE = /^(1|true|yes|on)$/i;

function present(v) {
  return typeof v === "string" ? v.trim() !== "" : v != null;
}

/** JSON 商品目录不能只靠“变量非空”判就绪：`{}` 也是非空字符串，却一件商品都
 * 开不了。这里只报告变量名，不把商品或 provider id 暴露给诊断响应。 */
function completeCatalog(raw, skus) {
  try {
    const parsed = JSON.parse(String(raw || ""));
    return !!parsed && typeof parsed === "object" && !Array.isArray(parsed) &&
      skus.every((sku) => typeof parsed[sku] === "string" && parsed[sku].trim() !== "");
  } catch (error) {
    return false;
  }
}

/** 逗号或空白分隔的 origin 列表。只收完整 origin，不收通配。 */
function parseOrigins(raw) {
  const out = new Set();
  for (const piece of String(raw || "").split(/[,\s]+/)) {
    const s = piece.trim();
    if (!s || s.includes("*")) continue;
    try {
      const u = new URL(s);
      if (u.protocol !== "https:" && u.protocol !== "http:") continue;
      out.add(u.origin);
    } catch (e) { /* 写坏的条目直接丢掉，不猜 */ }
  }
  return out;
}

/**
 * 解析并校验配置。
 *
 * 返回的 `capabilities` 每一项形如
 * `{ kind: "core"|"optional", required, enabled, ready, missing }`。
 * `required` 说的是「当前形态需不需要它」，`ready` 说的是「依赖齐没齐」。
 * 路由门禁只看 `required && !ready`。
 */
export function loadConfig(env) {
  const raw = String(env.APP_MODE || "").trim().toLowerCase();
  const declared = MODES.includes(raw);
  const mode = declared ? raw : "unset";
  // 形态没声明时按 production 的要求去查，这样报出来的缺项是「要把它跑成生产还差
  // 什么」，而不是一句笼统的没声明。
  const target = declared ? mode : "production";
  const capabilities = {};
  for (const [name, spec] of Object.entries(CAPABILITIES)) {
    const optional = !!spec.flag;
    const deps = [
      ...(spec.vars || []).map((k) => [k, present(env[k])]),
      ...(spec.bindings || []).map((k) => [k, !!env[k]]),
    ];
    const missing = deps.filter(([, ok]) => !ok).map(([k]) => k);
    if (name === "auth" && env.AUTH_PROVIDER && env.AUTH_PROVIDER !== "cloudflare") missing.push("AUTH_PROVIDER");
    /* anyVars：一组等价的别名，有一个就算齐。缺则整组一起报，让运维看得出可以填哪个。 */
    const anyVars = spec.anyVars || [];
    if (anyVars.length && !anyVars.some((k) => present(env[k]))) missing.push(...anyVars);
    for (const catalog of spec.catalogs || []) {
      if (!completeCatalog(env[catalog.var], catalog.skus || [])) missing.push(catalog.var);
    }

    let required;
    let enabled;
    if (optional) {
      // 用 != null 判「写没写」，不用 `|| ""`：后者会把数字 0 和 false 当成没写，
      // 而 wrangler.jsonc 里把开关写成 JSON 数字 0 是很自然的手滑。
      const written = env[spec.flag] != null && String(env[spec.flag]).trim() !== "";
      enabled = written
        ? TRUE_RE.test(String(env[spec.flag]))
        : false;
      required = enabled;
    } else {
      required = (spec.tiers || []).includes(target);
      enabled = required;
    }
    capabilities[name] = Object.freeze({
      kind: optional ? "optional" : "core",
      required,
      enabled,
      ready: enabled && missing.length === 0,
      missing: Object.freeze([...new Set(missing)]),
    });
  }

  // platform 单独判：它要的不是某个变量，而是「形态已声明」这件事本身。
  capabilities.platform = Object.freeze({
    kind: "core",
    required: true,
    enabled: true,
    ready: declared,
    missing: Object.freeze(declared ? [] : ["APP_MODE"]),
  });

  const origins = parseOrigins(env.APP_ORIGINS);

  /* 核心能力缺项汇总。CORS 白名单与契约版本不属于任何单项能力，但托管形态缺了
     就没法安全服务，所以并进这份清单。 */
  const missing = [];
  for (const cap of Object.values(capabilities)) {
    if (cap.kind === "core" && cap.required && !cap.ready) missing.push(...cap.missing);
  }
  if (origins.size === 0) missing.push("APP_ORIGINS");
  if (!present(env.API_VERSION)) missing.push("API_VERSION");

  const degraded = Object.values(capabilities).some(
    (c) => c.kind === "optional" && c.enabled && !c.ready
  );

  return Object.freeze({
    mode,
    declared,
    /** 核心配置齐没齐。可选能力不齐不影响它。 */
    ok: missing.length === 0,
    /** ready / degraded / not_ready */
    status: missing.length ? "not_ready" : degraded ? "degraded" : "ready",
    missing: Object.freeze([...new Set(missing)]),
    origins,
    apiVersion: present(env.API_VERSION) ? String(env.API_VERSION).trim() : null,
    // 和 model 能力的 anyVars 用同一套名字，避免两处对同一件事给出不同回答。
    modelKeyPresent: ["MODEL_API_KEY", "DEEPSEEK_API_KEY", "OPENAI_API_KEY"].some((k) => present(env[k])),
    capabilities: Object.freeze(capabilities),
  });
}

/** 某一项能力现在能不能用。返回 null 表示可用，否则返回不可用的原因。 */
export function capabilityBlock(cfg, name) {
  const cap = cfg.capabilities[name];
  if (!cap) return "unknown-capability";
  if (!cap.required) return cap.kind === "optional" ? "disabled" : "unavailable";
  if (!cap.ready) return cap.missing.length ? "missing-config" : "unavailable";
  return null;
}

/**
 * 这条路现在能不能进它自己的处理函数。
 *
 * 返回 `null` 放行；否则返回 `{ capability, reason, missing }`。
 * 未登记的路径一律放行——路由自己会 404，门禁不替它编造答案。
 */
export function routeBlock(cfg, pathname) {
  if (GATE_EXEMPT.has(pathname)) return null;
  const spec = ROUTES[pathname];
  if (!spec) return null;
  // 支付回调的重试状态码由专用 handler 负责。
  if (spec.gate === "handler") return null;

  for (const name of ["platform", ...(spec.needs || [])]) {
    const reason = capabilityBlock(cfg, name);
    if (reason) {
      return { capability: name, reason, missing: cfg.capabilities[name]?.missing || [] };
    }
  }
  return null;
}

/**
 * 形态本身有没有声明。
 *
 * `gate: "handler"` 的路由（三条支付回调）不过完整的路由门禁——它们对状态码有各自
 * 的要求，得自己答。但「形态没声明」这一条不能跳过：一个不知道自己是生产还是预发
 * 的 Worker，没有理由去处理付款事件、更没有理由回头查上游的单。
 */
export function platformBlock(cfg) {
  return capabilityBlock(cfg, "platform");
}

/**
 * 只读分享的短码路径不是命名路由，单独问一次。
 *
 * 动态路由绕过 ROUTES，必须在这里同时补上 platform。只问 shareRead 会让
 * 未声明或非法 APP_MODE 在 SHARE_ENABLED=1 时继续读取用户分享内容。
 */
export function shareReadBlock(cfg) {
  return platformBlock(cfg) || capabilityBlock(cfg, SHARE_READ_CAPABILITY);
}

/**
 * /health/ready 的对外形状。
 *
 * 只给粗粒度：ready、status、apiVersion。形态、缺哪些键、每项能力的依赖都不在这里——
 * 那些是内部部署状态，公开端点没有理由让任何人拿到。详细信息走
 * /admin/diagnostics/config，要管理员身份。
 */
export function readinessBody(cfg) {
  return { ready: cfg.ok, status: cfg.status, apiVersion: cfg.apiVersion };
}

/** 管理员诊断。有键名与布尔值，没有任何配置值。 */
export function diagnosticsBody(cfg) {
  const capabilities = {};
  for (const [name, c] of Object.entries(cfg.capabilities)) {
    capabilities[name] = {
      kind: c.kind,
      required: c.required,
      enabled: c.enabled,
      ready: c.ready,
      missing: [...c.missing],
    };
  }
  return {
    status: cfg.status,
    ready: cfg.ok,
    mode: cfg.mode,
    declared: cfg.declared,
    missing: [...cfg.missing],
    apiVersion: cfg.apiVersion,
    modelKeyPresent: cfg.modelKeyPresent,
    origins: cfg.origins.size,
    capabilities,
  };
}
