// Server-owned model routing configuration and OpenRouter/DeepSeek request options.
import { regionOf } from "../http.js";

const DEFAULT_BASE = "https://openrouter.ai/api/v1";
/* 2026-09-11：文本、生成和国内外读图统一使用 V4.1 Flash。
   OpenRouter 的模型 ID 与 DeepSeek 官方的 deepseek-flash 不同；此处沿用
   OpenRouter 渠道、实报费用和自动供应商回退。语音仍由独立 ASR 配置负责。
   保留各用途的服务端覆盖项，便于受控回滚，不接受客户端指定模型。 */
const DEFAULT_MODEL = "deepseek/deepseek-v4.1-flash";
const DEFAULT_MODEL_PRO = DEFAULT_MODEL;
const DEFAULT_MODEL_VISION = DEFAULT_MODEL;
const DEFAULT_MODEL_VISION_INTL = DEFAULT_MODEL;
const PLACEHOLDER_KEY = "sk-your-own-key-here";

function srvCfg(env) {
  const base = (env.MODEL_API_BASE || env.DEEPSEEK_API_BASE || DEFAULT_BASE).replace(/\/+$/, "");
  const model = env.MODEL_NAME || env.DEEPSEEK_MODEL || DEFAULT_MODEL;
  const modelPro = env.MODEL_NAME_PRO || DEFAULT_MODEL_PRO;
  let key = (env.MODEL_API_KEY || env.DEEPSEEK_API_KEY || env.OPENAI_API_KEY || "").trim();
  if (key === PLACEHOLDER_KEY) key = "";
  return { base, model, modelPro, key };
}
// Model selection is server owned, including saved and verified BYOK connections.
function pickKey(req, env, tier, connection = null) {
  void req;
  if (connection) return { key: connection.key, model: connection.model, base: connection.baseUrl, protocol: connection.protocol, providers: null, byok: true };
  const c = srvCfg(env);
  return { key: c.key, model: tier === "pro" ? c.modelPro : c.model, base: c.base, providers: null };
}

/* 国内外读图默认使用同一个多模态模型；保留地区覆盖项用于受控回滚。 */
function pickVision(req, env, connection = null) {
  if (connection) return pickKey(req, env, "flash", connection);
  const c = srvCfg(env);
  const intl = regionOf(req) === "intl";
  const model = intl
    ? env.MODEL_NAME_VISION_INTL || DEFAULT_MODEL_VISION_INTL
    : env.MODEL_NAME_VISION || DEFAULT_MODEL_VISION;
  return { key: c.key, model, base: c.base, providers: null };
}

function upstreamOpts(cfg, requireParameters = false) {
  const base = (cfg && cfg.base) || "";
  /* v4 系默认开思考，首字要等好几秒，提词场景等不起，一律显式关掉。
     OpenRouter 用统一的 reasoning 参数；DeepSeek 直连认自家的 thinking 字段。 */
  const think = base.includes("openrouter.ai")
    ? { reasoning: { enabled: false } }
    : base.includes("deepseek")
      ? { thinking: { type: "disabled" } }
      : {};
  /* OpenRouter provider routing preference: keep automatic fallbacks enabled,
     prefer high-throughput providers, and exclude slow providers on reroute. */
  const fast = { preferred_min_throughput: { p50: 100, p90: 50 } };
  const avoidList = cfg && cfg.avoid && cfg.avoid.length ? cfg.avoid : null;
  const avoid = cfg && (cfg.reroute || avoidList)
    ? { ...(avoidList ? { ignore: avoidList } : {}), sort: "throughput" }
    : {};
  const prov = base.includes("openrouter.ai")
    ? { provider: { ...fast, ...avoid, ...(requireParameters ? { require_parameters: true } : {}) } }
    : {};
  return { ...think, ...prov };
}
/* 上游请求头只在这里拼。OpenRouter 认这两个归因头（请求归属到站点）；别家会忽略。 */
function upstreamHeaders(base, key) {
  // 密钥由配置门禁保证存在；这里仍按参数拼头，便于隔离测试直接覆盖上游封装。
  const h = key
    ? { "Content-Type": "application/json", Authorization: "Bearer " + key }
    : { "Content-Type": "application/json" };
  if (base.includes("openrouter.ai")) {
    h["HTTP-Referer"] = "https://greenroom.ungetsu.net";
    h["X-Title"] = "greenroom";
  }
  return h;
}

/** 把上游响应里的计费数与这次实际路由合并，供成本账本统一落数。 */
function usageWithRoute(usage, cfg, frame = null) {
  if (!usage) return null;
  return {
    ...usage,
    model: (frame && frame.model) || usage.model || (cfg && cfg.model) || "",
    provider: (frame && frame.provider) || usage.provider || "",
    base: (cfg && cfg.base) || usage.base || "",
  };
}

export {
  DEFAULT_BASE, DEFAULT_MODEL, DEFAULT_MODEL_PRO, DEFAULT_MODEL_VISION, DEFAULT_MODEL_VISION_INTL,
  PLACEHOLDER_KEY, srvCfg, pickKey, pickVision, upstreamOpts, upstreamHeaders, usageWithRoute,
};
