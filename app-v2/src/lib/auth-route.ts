/** 认证完成后只允许回到本站路径，并拒绝再次落进登录／注册页形成循环。 */
export function authNext(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return null;
  try {
    const base = new URL("https://greenroom.invalid");
    const parsed = new URL(value, base);
    if (parsed.origin !== base.origin || parsed.pathname === "/login" || parsed.pathname === "/signup") return null;
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return null;
  }
}
