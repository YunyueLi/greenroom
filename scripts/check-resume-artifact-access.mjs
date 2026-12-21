#!/usr/bin/env node

/* 简历成品权限卡口。
 *
 * 免费用户可以完整编辑、预览和导出，但成品必须保留品牌水印；只有服务端明确确认
 * 仍有效的付费权益才能生成无水印文件。余额接口尚未返回、网络失败、权益过期或返回
 * 无效日期时都失败关闭，避免页面加载瞬间或断网时短暂开放干净成品。
 */
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP = path.join(ROOT, "app-v2");
const viteUrl = pathToFileURL(path.join(APP, "node_modules/vite/dist/node/index.js")).href;
const { createServer } = await import(viteUrl);

const storage = new Map();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    get length() { return storage.size; },
    clear: () => storage.clear(),
    getItem: (key) => storage.get(String(key)) ?? null,
    key: (index) => [...storage.keys()][index] ?? null,
    removeItem: (key) => storage.delete(String(key)),
    setItem: (key, value) => storage.set(String(key), String(value)),
  },
});

const vite = await createServer({
  root: APP,
  configFile: false,
  appType: "custom",
  logLevel: "error",
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true },
});

const now = Date.parse("2026-08-30T12:00:00.000Z");
const entitlement = (expires) => ({
  tier: "month",
  expires,
  plan: "month",
  provider: "paddle",
  subscription_id: "test-subscription",
  cancel_at_period_end: 0,
});
const credits = (tier, ent = null) => ({
  balance: 0,
  tier,
  entitlement: ent,
  next_expiry: null,
  lots: [],
  student: { status: "none", verified: false },
  grant_new: 0,
  trial_days: 0,
  ledger: [],
});

try {
  const { hasCleanResumeArtifacts } = await vite.ssrLoadModule("/src/lib/resume-artifact-access.ts");
  assert.equal(hasCleanResumeArtifacts(null, now), false, "余额尚未返回时不得生成无水印成品");
  assert.equal(hasCleanResumeArtifacts(credits("free"), now), false, "免费用户不得生成无水印成品");
  assert.equal(hasCleanResumeArtifacts(credits("month"), now), false, "只有付费 tier、没有权益凭证时不得放行");
  assert.equal(
    hasCleanResumeArtifacts(credits("month", entitlement("2026-08-30T11:59:59.999Z")), now),
    false,
    "已过期权益不得放行"
  );
  assert.equal(
    hasCleanResumeArtifacts(credits("annual", entitlement("not-a-date")), now),
    false,
    "无效到期时间不得放行"
  );
  assert.equal(
    hasCleanResumeArtifacts(credits("month", entitlement("2026-08-30T12:00:00.001Z")), now),
    true,
    "仍有效的付费权益应生成无水印成品"
  );
  assert.equal(
    hasCleanResumeArtifacts(credits("pass", entitlement(null)), now),
    true,
    "明确无到期时间的有效通行权益应放行"
  );
  assert.equal(hasCleanResumeArtifacts(credits("unlimited"), now), true, "无限权益应放行");
  console.log("check-resume-artifact-access: PASS");
} finally {
  await vite.close();
}
