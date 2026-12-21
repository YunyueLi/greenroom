#!/usr/bin/env node

/* 助手、代填、模拟面试和实时助手必须读取同一个当前简历 artifact。
 * 这条回归使用真实 store 与四个真实消费者；经历库故意有内容，当前简历正文故意为空，
 * 用来防止任何一条链路再次把经历库静默冒充成简历正文。 */
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";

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
  server: { middlewareMode: true, hmr: false },
});

const at = "2026-09-04T00:00:00.000Z";
const story = {
  id: "story-1",
  title: "经历库里的项目",
  org: "示例公司",
  period: "2024",
  facts: ["经历库事实不得冒充简历正文"],
  metrics: [],
  bestFor: [],
  tellAs: "",
  avoid: "",
  traps: [],
  risk: "",
  sample: false,
};

function workspace(text, activeSetId = "base-empty") {
  return {
    v: 6,
    savedAt: at,
    touched: true,
    opportunities: [],
    stories: [story],
    bullets: {},
    profile: { name: "林一帆" },
    activeSetId,
    resumeSets: [{
      id: "base-empty",
      resumeFileId: "base-empty",
      name: "主简历",
      text,
      at,
      kind: "base",
      language: "zh",
      revision: 4,
    }],
    resumeVersions: [],
  };
}

try {
  const store = await vite.ssrLoadModule("/src/data/store.ts");
  const assistantModule = await vite.ssrLoadModule("/src/lib/assistant.ts");
  const applyModule = await vite.ssrLoadModule("/src/lib/auto-apply.ts");
  const mockModule = await vite.ssrLoadModule("/src/lib/mock-session.ts");

  store.replaceWorkspace(workspace(""));
  const artifact = store.currentResumeArtifact(store.getWorkspace());
  assert.ok(artifact, "空正文仍必须解析为当前 artifact");
  assert.equal(artifact.text, "");
  assert.equal(store.currentResumeText(store.getWorkspace()), artifact.text);
  assert.equal(store.resumeDigest(), artifact.text, "活动 artifact 为空时统一解析层也必须保持为空");
  const t = (key, vars) => vars ? `${key}:${Object.values(vars).join(",")}` : key;
  const emptyBrief = assistantModule.workspaceBrief(t);
  assert.doesNotMatch(emptyBrief.text, /# 候选人材料\n/);
  assert.match(emptyBrief.text, /# 经历库（独立补充材料，不是当前简历正文）/);
  assert.equal(applyModule.captureApplyResume().text, artifact.text);
  assert.equal(mockModule.captureMockResume().text, artifact.text);

  const exact = "  林一帆\n\n工作经历\n- 保留末尾空格  \n";
  store.replaceWorkspace(workspace(exact));
  const exactArtifact = store.currentResumeArtifact(store.getWorkspace());
  assert.equal(exactArtifact.text, exact);
  assert.equal(applyModule.captureApplyResume().text, exactArtifact.text);
  assert.equal(mockModule.captureMockResume().text, exactArtifact.text);
  assert.match(assistantModule.workspaceBrief(t).text, /# 候选人材料\n  林一帆/);

  const assistant = readFileSync(path.join(APP, "src/lib/assistant.ts"), "utf8");
  const apply = readFileSync(path.join(APP, "src/lib/auto-apply.ts"), "utf8");
  const mock = readFileSync(path.join(APP, "src/lib/mock-session.ts"), "utf8");
  const live = readFileSync(path.join(APP, "src/live/LiveOverlay.tsx"), "utf8");
  for (const [relative, source] of [
    ["src/lib/assistant.ts", assistant],
    ["src/lib/auto-apply.ts", apply],
    ["src/lib/mock-session.ts", mock],
    ["src/live/LiveOverlay.tsx", live],
  ]) {
    assert.doesNotMatch(source, /\bresumeDigest\b/, `${relative} 不得自行回退经历库`);
    assert.match(source, /currentResumeText|useResumeText/, `${relative} 必须读取统一正文边界`);
  }
  assert.match(assistant, /const resume = currentResumeText\(w\);/);
  assert.doesNotMatch(assistant, /currentResumeText\(w\)\.slice|resume\.slice/);
  assert.match(assistant, /# 经历库（独立补充材料，不是当前简历正文）/);
  assert.match(apply, /const text = currentResumeText\(workspace\);/);
  assert.match(apply, /slotsFromResume\(resumeSnapshot\.text, resumeSnapshot\.profileName\)/);
  assert.match(apply, /applicationResumeFacts\(resumeSnapshot\.text\)/);
  assert.match(apply, /resumePdf\(resumeSnapshot\)/);
  assert.match(mock, /text: currentResumeText\(workspace\)/);
  assert.match(mock, /resume: cfg\.resume\.text/);
  assert.match(live, /text: currentResumeText\(workspace\)/);
  assert.match(live, /frozenResume\.current = captureLiveResume\(\)/);
  assert.match(live, /stories: storiesOf\(stories\)/, "经历库只能通过独立 stories 字段传递");

  console.log("check-resume-consumer-source: PASS");
} finally {
  await vite.close();
}
