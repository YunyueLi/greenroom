/* ============================================================================
   全站事务性邮件传输层与账号邮箱解析
   ----------------------------------------------------------------------------
   独立承载 Resend 事务发信与 Cloudflare Auth 账号邮箱查询，供 AuthMailer、
   商业化开通通知与学生核验共用，避免认证与支付流程反向耦合学生核验业务模块。
   ============================================================================ */

export function emailParts(value) {
  const email = String(value || "").trim().toLowerCase();
  if (email.length < 5 || email.length > 254 || /\s/.test(email)) return null;
  const parts = email.split("@");
  if (parts.length !== 2 || !parts[0] || !parts[1] || !parts[1].includes(".")) return null;
  if (!/^[a-z0-9._%+-]+$/.test(parts[0])) return null;
  const domain = parts[1].replace(/^\.+|\.+$/g, "");
  if (!/^[a-z0-9.-]{3,253}$/.test(domain) || domain.includes("..")) return null;
  return { email, local: parts[0], domain };
}

export function classifyResendEmailResponse(status, body) {
  const id = typeof body?.id === "string" ? body.id.trim() : "";
  if (status >= 200 && status < 300) {
    if (id) return { ok: true, id, retryable: false };
    return { ok: false, retryable: true, reason: "invalid-provider-response" };
  }
  return {
    ok: false,
    retryable: status === 429 || status >= 500,
    reason: typeof body?.name === "string" ? body.name : `http-${status}`,
  };
}

export function transientDeliveryFailure(status) {
  return status === 429 || status >= 500;
}

/**
 * 从当前唯一的 Cloudflare AUTH_SERVICE 解析用户最新登录邮箱。
 * 绝不信任申请或下单时的旧快照邮箱。
 */
export async function authoritativeAccountEmail(env, userId) {
  const id = String(userId || "").trim();
  if (!id || !env.AUTH_SERVICE || typeof env.AUTH_SERVICE.userEmail !== "function") return null;
  try {
    return emailParts(await env.AUTH_SERVICE.userEmail(id));
  } catch {
    return null;
  }
}

export async function sendTransactionalEmail(env, message) {
  /* 单元与预发布链路回归可使用内存 transport；生产环境即使误配该绑定也必须忽略，
     统一走带幂等键的 Resend 服务。 */
  const mode = String(env.APP_MODE || "").trim().toLowerCase();
  if (mode !== "production" && env.STUDENT_EMAIL && typeof env.STUDENT_EMAIL.send === "function") {
    await env.STUDENT_EMAIL.send({
      from: { email: message.from.email, name: "Greenroom" },
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    return true;
  }
  const apiKey = String(env.RESEND_API_KEY || "").trim();
  if (!apiKey) return false;
  const payload = JSON.stringify({
    from: `Greenroom <${message.from.email}>`,
    to: [message.to],
    subject: message.subject,
    text: message.text,
    ...(message.html ? { html: message.html } : {}),
  });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `${message.idempotencyPrefix || "greenroom-mail"}-${message.id}`,
        },
        body: payload,
        signal: AbortSignal.timeout(3_500),
      });
      const result = await response.json().catch(() => ({}));
      const classified = classifyResendEmailResponse(response.status, result);
      if (classified.ok) return true;
      if (attempt === 0 && classified.retryable) continue;
      return false;
    } catch {
      if (attempt === 1) return false;
    }
  }
  return false;
}
