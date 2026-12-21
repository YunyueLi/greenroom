/** The private service binding is the authority. Never accept user IDs, AAL,
 * or entitlement claims supplied by the client or merely decoded from a token. */
export async function verifyCloudIdentity(token, env) {
  if (!env.AUTH_SERVICE || typeof token !== "string" || !token || token.length > 8192) return null;
  try {
    const identity = await env.AUTH_SERVICE.identity(token);
    if (!identity || !/^[a-f0-9-]{36}$/i.test(identity.userId) || typeof identity.email !== "string" ||
      !["aal1", "aal2"].includes(identity.aal) || typeof identity.sessionId !== "string" || !identity.sessionId ||
      !Number.isFinite(Date.parse(identity.expiresAt)) || Date.parse(identity.expiresAt) <= Date.now()) return null;
    return { userId: identity.userId, email: identity.email, aal: identity.aal };
  } catch { return null; }
}
