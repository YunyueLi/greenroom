type Purpose = "verify" | "reset" | "magic" | "change";
const copy: Record<Purpose, [string, string]> = {
  verify: ["确认你的 Greenroom 邮箱 / Verify your email", "请打开此链接确认邮箱。 / Open this link to verify your email."],
  reset: ["重置 Greenroom 密码 / Reset your password", "请打开此链接设置新密码。 / Open this link to choose a new password."],
  magic: ["登录 Greenroom / Sign in", "请打开此链接登录。 / Open this link to sign in."],
  change: ["确认更换 Greenroom 邮箱 / Confirm email change", "请打开此链接确认更换邮箱。 / Open this link to confirm the email change."],
};

export async function sendAuthMail(env: Env, email: string, url: string, purpose: Purpose) {
  if (env.AUTH_MODE === "verified-email" && env.AUTH_MAILER) {
    const response = await env.AUTH_MAILER.fetch(new Request("https://auth-mail.internal/send", {
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,url,purpose}),
    }));
    if (!response.ok) throw new Error("Authentication email delivery failed");
    return;
  }
  if (env.AUTH_MODE !== "verified-email" || !env.RESEND_API_KEY || !env.AUTH_MAIL_FROM) throw new Error("Authentication email is not configured");
  // Tokens are never logged. No automatic retry of an ambiguous send result.
  const [subject, instruction] = copy[purpose];
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(10_000),
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.AUTH_MAIL_FROM, to: [email], subject, text: `${instruction}\n\n${url}\n\n若非你本人操作，请忽略。 / If you did not request this, ignore this email.` }),
  });
  if (!response.ok) throw new Error("Authentication email delivery failed");
}
