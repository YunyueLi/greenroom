function jwtPayload(request) {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    return JSON.parse(atob(base64));
  } catch {
    return null;
  }
}

export function fakeAuthUser(request) {
  const payload = jwtPayload(request);
  if (!payload?.sub) return Response.json({ message: "invalid token" }, { status: 401 });
  return Response.json({
    id: payload.test_user_mismatch ? "99999999-8888-7777-6666-555555555555" : payload.sub,
    email: payload.email || "",
    factors: payload.test_verified_mfa
      ? [{
          id: "12345678-1234-1234-1234-123456789012",
          factor_type: "totp",
          status: "verified",
          friendly_name: "Test authenticator",
          created_at: "2026-08-26T00:00:00Z",
        }]
      : [],
  });
}
