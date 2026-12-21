// Read-only planning plus atomic per-account import. No sessions, reset tokens,
// or provider access tokens are copied into the new authority.
type LegacyUser = {
  id: string; email: string; email_confirmed_at?: string | null;
  encrypted_password?: string | null; created_at: string; updated_at: string;
  deleted_at?: string | null; banned_until?: string | null;
  is_anonymous?: boolean; is_sso_user?: boolean;
  raw_user_meta_data?: Record<string, unknown>;
};
type Identity = { user_id: string; provider: string; provider_id?: string; identity_data?: { sub?: string } };
export type AuthBackup = { format: string; project: string; users: LegacyUser[]; identities: Identity[]; mfa_factors: unknown[] };
export function authImportPlan(backup: AuthBackup) {
  if (backup.format !== "greenroom-auth-backup-v1" || backup.project !== "bdvxwfszpwucboexfnry") throw new Error("Wrong authentication backup");
  // Supabase TOTP secret encryption is authority-specific. Refuse a partial
  // migration if a newly enrolled factor appears after the earlier audit.
  if (backup.mfa_factors.length) throw new Error("MFA migration required before importing this backup");
  const owners = new Set(backup.users.map(user => user.id));
  if (backup.identities.some(identity => !owners.has(identity.user_id))) throw new Error("Identity has no account owner");
  const seen = new Set<string>(), emails = new Set<string>(), identities = new Set<string>();
  return backup.users.map(user => {
    if (!/^[a-f0-9-]{36}$/i.test(user.id) || !user.email || user.is_anonymous || user.is_sso_user) throw new Error("Unsupported account requires explicit migration mapping");
    const email = user.email.toLowerCase();
    if (seen.has(user.id) || emails.has(email)) throw new Error("Duplicate account identity");
    seen.add(user.id); emails.add(email);
    const password = user.encrypted_password || null;
    if (password && !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(password)) throw new Error("Unsupported password format");
    const createdAt = Date.parse(user.created_at), updatedAt = Date.parse(user.updated_at);
    if (!Number.isFinite(createdAt) || !Number.isFinite(updatedAt)) throw new Error("Invalid account timestamps");
    const metadata = user.raw_user_meta_data || {};
    const name = [metadata.display_name, metadata.full_name, metadata.name].find(value => typeof value === "string" && value.trim()) as string | undefined;
    const providers = backup.identities.filter(identity => identity.user_id === user.id).flatMap(identity => {
      if (identity.provider === "email") return [];
      if (!["google", "github"].includes(identity.provider)) throw new Error("Unsupported identity provider");
      const accountId = identity.provider_id || identity.identity_data?.sub;
      if (!accountId) throw new Error("Provider account ID missing");
      const key = JSON.stringify([identity.provider, accountId]);
      if (identities.has(key)) throw new Error("Provider identity is linked more than once");
      identities.add(key);
      return [{ providerId: identity.provider, accountId }];
    });
    if (!password && !providers.length) throw new Error("Account has no supported sign-in method");
    return { id: user.id, email, name: (name || email.split("@")[0]).slice(0, 100), emailVerified: !!user.email_confirmed_at,
      disabled: !!user.deleted_at || (!!user.banned_until && Date.parse(user.banned_until) > Date.now()),
      createdAt, updatedAt, password, providers };
  });
}

export async function importAuth(db: D1Database, backup: AuthBackup) {
  const plan = authImportPlan(backup);
  if ((await db.prepare('SELECT COUNT(*) AS n FROM "user"').first<{n:number}>())?.n) throw new Error("Authentication destination must be empty");
  for (const user of plan) {
    const statements = [db.prepare('INSERT INTO "user" (id,name,email,emailVerified,createdAt,updatedAt,disabled,twoFactorEnabled) VALUES(?,?,?,?,?,?,?,0)')
      .bind(user.id, user.name, user.email, Number(user.emailVerified), user.createdAt, user.updatedAt, Number(user.disabled))];
    for (const provider of [...(user.password ? [{ providerId: "credential", accountId: user.id }] : []), ...user.providers]) {
      statements.push(db.prepare('INSERT INTO "account" (id,userId,accountId,providerId,password,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), user.id, provider.accountId, provider.providerId, provider.providerId === "credential" ? user.password : null, user.createdAt, user.updatedAt));
    }
    await db.batch(statements);
  }
  return { users: plan.length, credentials: plan.filter(user => !!user.password).length, providers: plan.reduce((n,user) => n+user.providers.length,0) };
}
