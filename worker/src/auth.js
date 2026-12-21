// Worker identity verification (Cloudflare AUTH_SERVICE) and date-key helpers.
import { verifyCloudIdentity } from "./cloud-auth.js";

function today() {
  return new Date().toISOString().slice(0, 7); // YYYY-MM
}
function todayFull() {
  return new Date().toISOString().slice(0, 10).replace(/-/g, "."); // YYYY.MM.DD
}

// ============ auth (Cloudflare AUTH_SERVICE) + metering (Cloudflare D1) ============
// 所有商业能力都必须经过私有 AUTH_SERVICE 身份校验与 D1 计量门禁；缺任一核心依赖均失败关闭。

async function verifyUser(req, env) {
  const m = (req.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  return await verifyJwt(m[1].trim(), env);
}

/** 统一会话校验，同时服务于 HTTP Bearer 与 WebSocket 首帧认证。 */
async function verifyJwt(token, env) {
  return verifyCloudIdentity(token, env);
}

function dayKey() { return new Date().toISOString().slice(0, 10); } // YYYY-MM-DD (UTC)
// Admin = JWT email in ADMIN_EMAILS (comma-separated). Gates the usage dashboard endpoint.
function isAdmin(env, user) {
  const list = (env.ADMIN_EMAILS || "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  return !!(user && user.email && list.includes(user.email.toLowerCase()));
}

function monthKey() { return new Date().toISOString().slice(0, 7); }

export { today, todayFull, dayKey, monthKey, verifyUser, verifyJwt, isAdmin };
