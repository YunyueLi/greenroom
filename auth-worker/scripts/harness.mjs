import { statements } from "../../worker/test/helpers/schema.mjs";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { getMigrations } from "better-auth/db/migration";
import { authOptions } from "../src/auth.ts";

export const ORIGIN = "http://127.0.0.1:8791";

export async function startLab({ withAuth = true, overrides = {}, outboundService = () => { throw new Error("External network access blocked in local validation"); } } = {}) {
  const bindings = {
    LAB_MODE: "local-only",
    AUTH_BASE_URL: ORIGIN,
    BETTER_AUTH_SECRET: randomBytes(48).toString("base64url"),
    LAB_ACCESS_KEY: randomBytes(48).toString("base64url"),
    LAB_EXPIRES_AT: "",
    AUTH_MODE: "synthetic", APP_ORIGIN: "", AUTH_MAIL_FROM: "",
    GOOGLE_CLIENT_ID: "", GITHUB_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", GITHUB_CLIENT_SECRET: "", RESEND_API_KEY: "",
    ...overrides,
  };
  const mf = new Miniflare(convertV4MiniflareOptions({
    name: "greenroom-free-local-poc",
    scriptPath: fileURLToPath(new URL("../dist/index.js", import.meta.url)),
    modules: true,
    compatibilityDate: "2026-09-14",
    compatibilityFlags: ["nodejs_compat"],
    host: "127.0.0.1",
    port: 0,
    d1Databases: ["DB"],
    durableObjects: { CLIENT_SESSIONS: { className: "ClientSession", useSQLite: true } },
    bindings,
    // No real providers, emails, AI calls, or production data uploads.
    outboundService,
  }));
  try {
    const db = await mf.getD1Database("DB");
    const schema = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
    for (const sql of schema.split(";").map((part) => part.trim()).filter(Boolean)) await db.prepare(sql).run();
    for (const sql of statements(await readFile(new URL("../migrations/0002_workspace_usage.sql", import.meta.url), "utf8"))) await db.prepare(sql).run();
    if (withAuth) {
      const migration = await getMigrations(authOptions({ ...bindings, DB: db }));
      if (migration.unsafeChanges.length || migration.schemaProblems.length) throw new Error("Auth schema validation failed");
      await migration.runMigrations();
      for (const sql of (await readFile(new URL("../schema-security.sql",import.meta.url),"utf8")).split(";").filter(part=>part.trim())) await db.prepare(sql).run();
    }
    return { mf, db, bindings };
  } catch (error) {
    await mf.dispose();
    throw error;
  }
}

export function client(mf) {
  let cookie = "";
  return {
    get cookie() { return cookie; },
    async request(path, { method = "POST", body, origin = ORIGIN, rawCookie = cookie } = {}) {
      const response = await mf.dispatchFetch(ORIGIN + path, {
        method,
        headers: { "content-type": "application/json", origin, cookie: rawCookie },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) cookie = cookies.map((value) => value.split(";")[0]).join("; ");
      const text = await response.text();
      let data;
      try { data = JSON.parse(text); }
      catch { throw new Error(`Non-JSON response: HTTP ${response.status}`); }
      return { response, data, bytes: Buffer.byteLength(text) };
    },
  };
}
