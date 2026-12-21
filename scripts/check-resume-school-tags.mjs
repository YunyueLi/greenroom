#!/usr/bin/env node

/* 院校事实标签回归。
 *
 * 守住三条产品边界：学校名精确命中后自动给事实，未知学校不猜；排名届次是显式
 * 数据版本；用户关闭后，纸面和导出共用的稳定 schoolId 会按版本保存。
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

try {
  const tags = await vite.ssrLoadModule("/src/lib/resume-school-tags.ts");
  const { matchSchoolTags, normalizeSchoolName, SCHOOL_TAG_REGISTRY } = tags;
  const labels = (name, language = "zh") => matchSchoolTags(name, language)?.tags.map((tag) => tag.label) ?? [];

  assert.equal(SCHOOL_TAG_REGISTRY.version, "2026-08-30.1");
  assert.equal(SCHOOL_TAG_REGISTRY.qsEdition, 2027);
  assert.deepEqual(labels("清华大学"), ["QS 2027 Top 20", "C9"]);
  assert.deepEqual(labels("山东大学"), ["985"]);
  assert.deepEqual(labels("复旦大学"), ["C9", "985"]);
  assert.deepEqual(labels("北京外国语大学"), ["211"]);
  assert.deepEqual(labels("南方科技大学"), ["双一流"]);
  assert.deepEqual(labels("Cornell University", "en"), ["QS 2027 Top 20", "Ivy League"]);
  assert.deepEqual(labels("Imperial College London", "en"), ["QS 2027 Top 20", "G5"]);
  assert.deepEqual(labels("国防科技大学"), ["985"]);
  assert.equal(matchSchoolTags("远屿大学"), null);
  assert.equal(matchSchoolTags("北京大学经济学院"), null, "不得用子串把院系猜成学校");
  assert.equal(normalizeSchoolName("  University of Oxford  "), "universityofoxford");

  const store = await vite.ssrLoadModule("/src/data/store.ts");
  const variant = "master:school-tags-check";
  const schoolId = matchSchoolTags("山东大学").schoolId;
  store.setSchoolTagsHidden(variant, schoolId, true);
  assert.deepEqual(store.getWorkspace().hiddenSchoolTags?.[variant], [schoolId]);
  store.setSchoolTagsHidden(variant, schoolId, false);
  assert.equal(store.getWorkspace().hiddenSchoolTags?.[variant], undefined);

  console.log("check-resume-school-tags: PASS");
} finally {
  await vite.close();
}
