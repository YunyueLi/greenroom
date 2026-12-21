// 每个测试之前把两个 D1 库建好并清空。
//
// 为什么自己清表：0.22 起池子不再提供 isolatedStorage 开关，测试之间是否共用存储
// 由运行时决定。并发测试对初始余额敏感，所以这里不依赖隔离语义，显式建表加清表。
//
// 为什么用 ?raw 导入而不是 readFileSync：测试跑在 workerd 里，它看不到宿主机的文件
// 系统，只能读打包进来的模块。?raw 让 Vite 把 SQL 当字符串一起打包。
//
// 测试库直接从全量 schema 建起；生产升级另走 worker/migrations，避免把迁移脚本
// 重放到每条全新测试库。两边由 schema/迁移一致性测试共同约束。
import { env } from "cloudflare:test";
import { beforeEach } from "vitest";
import meterSql from "../../schema.sql?raw";
import shareSql from "../../share-schema.sql?raw";

import { statements } from "./schema.mjs";
export { statements } from "./schema.mjs";

const SCHEMAS = [
  ["DB", meterSql],
  ["SHARE", shareSql],
];

/** 从建表语句里取表名。不查 sqlite_master：D1 会在里面放自己的内部表，删它们被拒。 */
function tableNames(stmts) {
  return stmts
    .map((s) => /^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["']?([A-Za-z0-9_]+)/i.exec(s))
    .filter(Boolean)
    .map((m) => m[1]);
}

const cache = SCHEMAS.map(([binding, sql]) => {
  const stmts = statements(sql);
  return [binding, stmts, tableNames(stmts)];
});

const HOSTED_TEST_ENV = {
  APP_MODE: "staging",
  AUTH_PROVIDER: "cloudflare",
  AUTH_BASE_URL: "https://auth.test",
  APP_ORIGINS: "https://greenroom.ungetsu.net",
  API_VERSION: "1",
  ADMIN_EMAILS: "admin@example.com",
  MODEL_API_BASE: "https://model.test/v1",
  MODEL_NAME: "test-model",
  MODEL_API_KEY: "test-model-key",
  TRIAL_CREDITS: "0",
  FREE_GRANT_NEW: "0",
  FREE_GRANT_MONTH: "0",
  INVITE_REQUIRED: "0",
  COMMERCE_SIGNING_SECRET: "test-commerce-signing-secret-that-is-not-used-outside-tests",
  STUDENT_VERIFICATION_SECRET: "test-student-verification-secret-that-is-not-used-outside-tests",
};

export async function seedCredits(userId, credits, ref = crypto.randomUUID()) {
  const now = new Date().toISOString();
  if (!Number.isSafeInteger(credits) || credits < 0) throw new Error("invalid test credits");
  if (credits === 0) {
    await env.DB.prepare(
      "INSERT OR REPLACE INTO credit_balance (user_id,balance,granted,updated) VALUES (?,0,'test-no-trial',?)",
    ).bind(userId, now).run();
    return;
  }
  await env.DB.prepare(
    "INSERT INTO credit_lot (user_id,source,source_ref,granted,remaining,created_at) VALUES (?,?,?,?,?,?)",
  ).bind(userId, "test", `test:${ref}`, credits, credits, now).run();
}

beforeEach(async () => {
  // 每条测试都从与 production 同边界的完整 staging 假配置开始。测试可以故意删项，
  // 但不能把一个宽松模式或漏配状态带给下一条测试。
  Object.assign(env, HOSTED_TEST_ENV);
  for (const [binding, stmts, names] of cache) {
    const db = env[binding];
    if (!db) continue;
    // The worker test pool may preserve a prior run's local D1 file. CREATE TABLE
    // IF NOT EXISTS cannot add V1 columns to that file, so test setup must rebuild
    // only these disposable test tables before applying the current full schema.
    if (names.length) await db.batch(names.map((n) => db.prepare(`DROP TABLE IF EXISTS "${n}"`)));
    await db.batch(stmts.map((s) => db.prepare(s)));
  }
});
