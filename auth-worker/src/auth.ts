import { betterAuth } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { bearer, twoFactor, magicLink } from "better-auth/plugins";
import { passwordAdapter } from "./password.ts";
import { sendAuthMail } from "./mail.ts";

export function authOptions(env: Env) {
  const verifiedMail = env.AUTH_MODE === "verified-email";
  const mfa = twoFactor({ issuer: "Greenroom", allowPasswordless: true });
  // Greenroom uses an AAL1 -> AAL2 flow for every sign-in method. The service
  // denies workspace and sensitive auth operations until verification; retain
  // the same flow for credentials instead of the plugin's cookie-only challenge.
  mfa.hooks.after = [];
  return {
    appName: "Greenroom",
    database: env.DB,
    baseURL: env.AUTH_BASE_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.AUTH_BASE_URL, env.APP_ORIGIN].filter(Boolean),
    advanced: { database: { generateId: "uuid" as const } },
    emailAndPassword: {
      enabled: true, minPasswordLength: 12, password: passwordAdapter,
      requireEmailVerification: verifiedMail, revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }: { user: { email: string }; url: string }) => sendAuthMail(env, user.email, url, "reset"),
    },
    emailVerification: {
      sendOnSignUp: verifiedMail, autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }: { user: { email: string }; url: string }) => sendAuthMail(env, user.email, url, "verify"),
    },
    account: { accountLinking: { enabled: false } },
    socialProviders: {
      ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } } : {}),
      ...(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET ? { github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET } } : {}),
    },
    user: {
      additionalFields: {
        disabled: { type: "boolean" as const, defaultValue: false, input: false },
        twoFactorEnabled: { type: "boolean" as const, defaultValue: false, input: false },
      },
      changeEmail: { enabled: true, sendChangeEmailConfirmation: async ({ user, url }: { user: { email: string }; url: string }) => sendAuthMail(env, user.email, url, "change") },
    },
    session: {
      updateAge: 24 * 60 * 60, cookieCache: { enabled: false },
      additionalFields: { mfaVerified: { type: "boolean" as const, defaultValue: false, input: false } },
    },
    plugins: [
      mfa,
      bearer({ requireSignature: true }),
      magicLink({ disableSignUp: false, storeToken: "hashed", sendMagicLink: async ({ email, url, metadata }) => {
        if (metadata?.createUser !== true && !await env.DB.prepare('SELECT id FROM "user" WHERE email=?').bind(email.toLowerCase()).first()) return;
        await sendAuthMail(env, email, url, "magic");
      } }),
    ],
    hooks: { after: createAuthMiddleware(async (ctx) => {
      // All sign-in methods are gated by this authoritative session flag at the
      // workspace/API boundary, including OAuth and magic links. A client cannot
      // set it during signup or spoof it in a bearer token.
      if (!["/two-factor/verify-totp", "/two-factor/verify-backup-code"].includes(ctx.path)) return;
      const returned = ctx.context.returned as { token?: string } | undefined;
      if (!returned?.token) return;
      // Enrollment rotates the session; the endpoint body can still contain
      // the revoked previous token. Mark the newly issued session in that case.
      const token = ctx.context.newSession?.session.token ?? returned.token;
      await ctx.context.internalAdapter.updateSession(token, { mfaVerified: true });
    }) },
    databaseHooks: { session: { create: { before: async (session: { userId: string }) => {
      const user = await env.DB.prepare('SELECT disabled FROM "user" WHERE id=?').bind(session.userId).first<{ disabled: number }>();
      if (!user || user.disabled) return false;
    } } } },
    telemetry: { enabled: false },
  };
}

function buildAuth(env: Env) {
  return betterAuth(authOptions(env));
}

// Better Auth validates schema once per adapter instance. Recreating the
// adapter for every request repeats sqlite_master/PRAGMA scans. The DO keeps
// one Env object; only configuration is reused, never a user's session result.
const instances = new WeakMap<Env, ReturnType<typeof buildAuth>>();
export function createAuth(env: Env) {
  let auth = instances.get(env);
  if (!auth) {
    auth = buildAuth(env);
    instances.set(env, auth);
  }
  return auth;
}
