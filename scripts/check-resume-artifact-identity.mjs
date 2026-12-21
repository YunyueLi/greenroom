#!/usr/bin/env node

/* One adopted resume artifact must be the body seen by every downstream
 * consumer. This runs the production store/export modules instead of a test
 * replica and covers live, historical, copied and missing-derived boundaries. */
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
  server: { middlewareMode: true },
});

const baseText = [
  "Alice Chen",
  "alice@example.com　Shanghai",
  "",
  "Summary",
  "Base summary",
  "",
  "Experience",
  "Harbor Systems | Product Manager | Jan 2022 - Present",
  "- Original bullet",
  "",
].join("\n");
const historicalText = [
  "Alice Chen",
  "alice@example.com　Shanghai",
  "",
  "Summary",
  "Historical summary",
  "",
].join("\n");
const at = "2026-09-04T00:00:00.000Z";

function legacyHash32(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

const workspace = (activeSetId = "job-1") => ({
  v: 6,
  savedAt: at,
  touched: true,
  opportunities: [],
  stories: [],
  bullets: {},
  activeSetId,
  resumeSets: [
    {
      id: "base-1",
      resumeFileId: "base-1",
      name: "Product",
      text: baseText,
      at,
      kind: "base",
      language: "en",
      revision: 3,
    },
    {
      id: "job-1",
      resumeFileId: "base-1",
      sourceSetId: "base-1",
      sourceRevision: 3,
      opportunityId: "opp-1",
      name: "Target role",
      text: baseText,
      generatedSnapshotText: baseText,
      at,
      kind: "job",
      language: "en",
      revision: 2,
      tailoring: {
        summary: "Adopted summary",
        summaryWhy: "Closer to the role",
        bullets: [{
          id: "accepted-bullet",
          from: "Original bullet",
          to: "Accepted bullet with 42% impact",
          why: "Specific evidence",
          requirement: "impact",
        }],
        cannotCover: [],
        decisions: { summary: true, "accepted-bullet": true },
        src: "source-hash",
      },
    },
  ],
  resumeVersions: [{
    id: "history-1",
    setId: "job-1",
    at: "2026-09-03T00:00:00.000Z",
    kind: "edited",
    text: historicalText,
    language: "en",
  }],
});

try {
  const store = await vite.ssrLoadModule("/src/data/store.ts");
  const exporter = await vite.ssrLoadModule("/src/lib/resume-export.ts");
  const serializer = await vite.ssrLoadModule("/src/lib/resume-serialize.ts");

  store.replaceWorkspace(workspace());
  const live = store.currentResumeArtifact(store.getWorkspace());
  assert.ok(live, "active job artifact must resolve");
  assert.match(live.text, /Adopted summary/);
  assert.match(live.text, /Accepted bullet with 42% impact/);
  assert.doesNotMatch(live.text, /Base summary/);
  assert.equal(store.currentResumeText(store.getWorkspace()), live.text);
  assert.equal(store.resumeDigest(), live.text);
  assert.equal(live.textHash, serializer.textHash(live.text), "artifact must use the canonical serializer hash");
  const exported = exporter.buildResumeExport(store.getWorkspace(), "opp-1");
  assert.ok(exported);
  assert.equal(serializer.serializeResume(exported.doc), live.text);
  assert.equal(exported.artifact.artifactId, live.artifactId);
  const activeBaseWorkspace = workspace("base-1");
  const targetedJobExport = exporter.buildResumeExport(
    activeBaseWorkspace,
    "opp-1",
    { documentId: "job-1" },
  );
  assert.equal(targetedJobExport.artifact.documentId, "job-1", "targeted export must not fall back to the active base resume");
  assert.match(serializer.serializeResume(targetedJobExport.doc), /Accepted bullet with 42% impact/);

  const beforeSave = live.text;
  assert.equal(store.setTailoredText("opp-1", `${beforeSave.trim()}\n- Manual edit\n`, 2, "base-1"), true);
  const saved = store.getWorkspace();
  assert.equal(saved.resumeVersions[0].text, beforeSave, "job history must snapshot the adopted deliverable");
  assert.equal(saved.resumeVersions[0].revision, 2, "job history keeps its own immutable revision");
  assert.equal(saved.resumeVersions[0].language, "en", "job history keeps its own language");

  store.replaceWorkspace(workspace());
  store.setTailoredDecision("opp-1", "accepted-bullet", false, "base-1");
  const afterDecision = store.getWorkspace();
  assert.equal(
    afterDecision.resumeVersions[0].text,
    live.text,
    "changing one tailoring decision must snapshot the prior final deliverable",
  );
  assert.match(store.currentResumeArtifact(afterDecision).text, /Original bullet/);
  const decisionHistoryCount = afterDecision.resumeVersions.length;
  store.setTailoredDecision("opp-1", "accepted-bullet", false, "base-1");
  assert.equal(
    store.getWorkspace().resumeVersions.length,
    decisionHistoryCount,
    "repeating an already-set decision must not create duplicate history",
  );

  store.replaceWorkspace(workspace());
  assert.equal(store.setTailored("opp-1", {
    summary: "A newly generated summary",
    summaryWhy: "New role evidence",
    bullets: [{
      from: "Original bullet",
      to: "A newly generated bullet",
      why: "New role evidence",
      requirement: "new requirement",
    }],
    cannotCover: [],
  }, { id: "base-1", revision: 3 }, baseText, 2), true);
  assert.equal(
    store.getWorkspace().resumeVersions[0].text,
    live.text,
    "regenerating a job version must retain the previous final deliverable in history",
  );

  store.replaceWorkspace(workspace());
  const copiedLive = store.copyResumeArtifactToNewFile({ documentId: "job-1" }, "Copied target");
  assert.equal(copiedLive.ok, true);
  const liveCopy = store.getWorkspace().resumeSets.find((item) => item.id === copiedLive.identity.id);
  assert.equal(liveCopy.kind, "base");
  assert.equal(liveCopy.resumeFileId, liveCopy.id);
  assert.equal(liveCopy.text, live.text);
  store.setTailoredDecision("opp-1", "accepted-bullet", false, "base-1");
  assert.equal(
    store.getWorkspace().resumeSets.find((item) => item.id === liveCopy.id).text,
    live.text,
    "a copied final artifact must remain independent when its source job version changes",
  );

  store.replaceWorkspace(workspace());
  const historical = store.resolveResumeArtifact(store.getWorkspace(), { documentId: "job-1", versionId: "history-1" });
  assert.ok(historical?.historical);
  assert.equal(historical.text, historicalText);
  const historicalExport = exporter.buildResumeExport(
    store.getWorkspace(),
    "opp-1",
    { documentId: "job-1", versionId: "history-1" }
  );
  assert.equal(serializer.serializeResume(historicalExport.doc), historicalText);
  assert.notEqual(historicalExport.artifact.artifactId, live.artifactId);
  const editedLatestWorkspace = workspace();
  editedLatestWorkspace.resumeSets.find((item) => item.id === "job-1").revision = 9;
  const historicalAfterLatestEdit = store.resolveResumeArtifact(editedLatestWorkspace, { documentId: "job-1", versionId: "history-1" });
  assert.equal(historicalAfterLatestEdit.revision, historical.revision, "historical identity must not inherit the live document revision");
  assert.equal(historicalAfterLatestEdit.artifactId, historical.artifactId, "historical artifact id remains stable after editing latest");
  const copiedHistory = store.copyResumeArtifactToNewFile(
    { documentId: "job-1", versionId: "history-1" },
    "Copied history"
  );
  const historyCopy = store.getWorkspace().resumeSets.find((item) => item.id === copiedHistory.identity.id);
  assert.equal(historyCopy.text, historicalText);
  assert.equal(historyCopy.kind, "base");

  /* 旧历史没有 language 时，语言只由该快照正文决定，不能继承后来已经改变的当前稿。
     否则英文历史会套中文字体，并把同一错误带进 PDF / Word。 */
  const chineseCurrentText = ["陈晓", "chen@example.com", "", "工作经历", "当前中文稿"].join("\n");
  const legacyLanguageWorkspace = workspace("base-1");
  const legacyLanguageBase = legacyLanguageWorkspace.resumeSets.find((item) => item.id === "base-1");
  legacyLanguageBase.text = chineseCurrentText;
  legacyLanguageBase.language = "zh";
  legacyLanguageWorkspace.resumeVersions = [{
    id: "legacy-english-history",
    setId: "base-1",
    at: "2026-09-02T00:00:00.000Z",
    kind: "replace",
    text: historicalText,
  }];
  const legacyEnglishArtifact = store.resolveResumeArtifact(legacyLanguageWorkspace, {
    documentId: "base-1",
    versionId: "legacy-english-history",
  });
  assert.equal(legacyEnglishArtifact.language, "en", "legacy history language must not drift with current document.language");
  assert.equal(
    exporter.buildResumeExport(
      legacyLanguageWorkspace,
      undefined,
      { documentId: "base-1", versionId: "legacy-english-history" },
    ).artifact.language,
    "en",
    "historical export must use the snapshot language",
  );
  store.replaceWorkspace(legacyLanguageWorkspace);
  assert.equal(store.restoreResumeVersion("base-1", "legacy-english-history", 3), true);
  const restoredBaseWorkspace = store.getWorkspace();
  assert.equal(restoredBaseWorkspace.resumeSets.find((item) => item.id === "base-1").text, historicalText);
  assert.equal(restoredBaseWorkspace.resumeSets.find((item) => item.id === "base-1").language, "en");
  assert.ok(
    restoredBaseWorkspace.resumeVersions.some((item) => item.setId === "base-1" && item.text === chineseCurrentText),
    "base restore must also retain the pre-restore current body",
  );

  const translationText = baseText.replace("Base summary", "Translated summary");
  const derivedWorkspace = workspace("tr-1");
  derivedWorkspace.resumeSets.push({
    id: "tr-1",
    resumeFileId: "base-1",
    sourceSetId: "base-1",
    sourceRevision: 3,
    name: "English version",
    text: translationText,
    at,
    kind: "translation",
    language: "en",
    revision: 2,
    translationLanguage: "en",
    translation: { src: "base-hash" },
  });
  store.replaceWorkspace(derivedWorkspace);
  assert.equal(
    store.resolveTailorBaseArtifact(store.getWorkspace(), "tr-1")?.documentId,
    "base-1",
    "tailoring from an active translation must resolve directly to the owning base",
  );
  assert.equal(
    store.resolveTailorBaseArtifact(store.getWorkspace(), "job-1")?.documentId,
    "base-1",
    "tailoring from an active job document must resolve directly to the owning base",
  );
  const nestedAttempt = store.setTailored("opp-nested", {
    summary: "Nested",
    summaryWhy: "test",
    bullets: [{ from: "Original bullet", to: "Nested bullet", why: "test", requirement: "test" }],
    cannotCover: [],
  }, { id: "tr-1", revision: 2 }, translationText, null);
  assert.equal(nestedAttempt, false, "store must reject translation→job and job→job nesting even if a caller bypasses the UI");
  const mismatchedBaseBody = store.setTailored("opp-mismatched", {
    summary: "Mismatched",
    summaryWhy: "test",
    bullets: [{ from: "Original bullet", to: "Mismatched bullet", why: "test", requirement: "test" }],
    cannotCover: [],
  }, { id: "base-1", revision: 3 }, translationText, null);
  assert.equal(mismatchedBaseBody, false, "a base identity paired with another document body must be rejected");

  /* 恢复语言版历史必须锁定 translation 文档。恢复前的手工稿先进入同一文档的
     不可变历史，基础版正文和翻译来源元数据均保持不变。 */
  const translationHistoryText = translationText.replace("Translated summary", "Earlier translated summary");
  const translationCurrentText = translationText.replace("Translated summary", "My manually refined translation");
  const translationRestoreWorkspace = structuredClone(derivedWorkspace);
  const translationRestoreDocument = translationRestoreWorkspace.resumeSets.find((item) => item.id === "tr-1");
  translationRestoreDocument.text = translationCurrentText;
  translationRestoreDocument.revision = 3;
  translationRestoreDocument.translation = {
    src: "base-hash",
    generatedAt: "2026-09-01T00:00:00.000Z",
    editedAt: "2026-09-03T00:00:00.000Z",
    pendingReview: [],
    sourceNodeHashes: { source: "hash" },
    generatedNodeHashes: { generated: "hash" },
    editedNodeIds: ["manual-node"],
  };
  translationRestoreWorkspace.resumeVersions.unshift({
    id: "translation-history",
    setId: "tr-1",
    at: "2026-09-02T00:00:00.000Z",
    kind: "edited",
    text: translationHistoryText,
    language: "en",
    revision: 2,
    sourceSetId: "base-1",
    sourceRevision: 3,
    src: "base-hash",
  });
  const baseBeforeTranslationRestore = translationRestoreWorkspace.resumeSets.find((item) => item.id === "base-1").text;
  store.replaceWorkspace(translationRestoreWorkspace);
  assert.equal(store.restoreResumeVersion("tr-1", "translation-history", 3), true);
  const afterTranslationRestore = store.getWorkspace();
  const restoredTranslation = afterTranslationRestore.resumeSets.find((item) => item.id === "tr-1");
  assert.equal(restoredTranslation.text, translationHistoryText);
  assert.equal(restoredTranslation.kind, "translation");
  assert.equal(restoredTranslation.translationLanguage, "en");
  assert.equal(restoredTranslation.sourceSetId, "base-1");
  assert.equal(restoredTranslation.translation.src, "base-hash");
  assert.equal(restoredTranslation.sourceRevision, 3);
  assert.equal(restoredTranslation.translation.generatedAt, "2026-09-01T00:00:00.000Z");
  assert.deepEqual(restoredTranslation.translation.pendingReview, []);
  assert.equal(
    afterTranslationRestore.resumeSets.find((item) => item.id === "base-1").text,
    baseBeforeTranslationRestore,
    "restoring translation history must never write into the base document",
  );
  const preRestoreSnapshot = afterTranslationRestore.resumeVersions.find(
    (item) => item.setId === "tr-1" && item.text === translationCurrentText,
  );
  assert.ok(preRestoreSnapshot, "the current manual translation must be snapshotted before restore");
  assert.equal(preRestoreSnapshot.revision, 3);
  assert.equal(preRestoreSnapshot.language, "en");
  assert.equal(preRestoreSnapshot.sourceSetId, "base-1");
  assert.equal(preRestoreSnapshot.sourceRevision, 3);
  assert.equal(preRestoreSnapshot.src, "base-hash");


  /* 迁移前的历史没有来源身份，恢复时也不借用当前版本的来源记录。 */
  const legacyTranslationWorkspace = structuredClone(afterTranslationRestore);
  legacyTranslationWorkspace.resumeVersions.unshift({
    id: "legacy-translation-history",
    setId: "tr-1",
    at: "2026-08-01T00:00:00.000Z",
    kind: "edited",
    text: translationHistoryText.replace("Earlier", "Legacy"),
    language: "en",
    revision: 1,
  });
  store.replaceWorkspace(legacyTranslationWorkspace);
  assert.equal(store.restoreResumeVersion("tr-1", "legacy-translation-history", restoredTranslation.revision), true);
  const legacyRestored = store.getWorkspace().resumeSets.find((item) => item.id === "tr-1");
  assert.equal(legacyRestored.sourceRevision, undefined, "legacy translation history stays unbound");
  assert.equal(legacyRestored.translation.src, "", "legacy translation history does not invent source provenance");


  /* 两份旧派生历史在原 32 位 FNV id 上真实碰撞；迁移后必须得到两个独立的 128 位 id。 */
  const collisionAt = "2026-01-01T00:00:00.000Z";
  const collisionTextA = "legacy-xbsd1v-hkbo0m";
  const collisionTextB = "legacy-9jrttx-15u30ww";
  assert.equal(
    legacyHash32(`${collisionAt}\u0000edited\u0000${collisionTextA}`),
    legacyHash32(`${collisionAt}\u0000edited\u0000${collisionTextB}`),
    "fixture must remain a real 32-bit collision",
  );
  const collisionState = store.normalizeResumeState({
    savedAt: at,
    activeSetId: "base-1",
    resumeSets: [structuredClone(derivedWorkspace.resumeSets.find((item) => item.id === "base-1"))],
    resumeVersions: [],
    resumeTranslations: {
      "set:base-1:en": {
        text: translationText,
        at,
        src: "base-hash",
        versions: [
          { text: collisionTextA, at: collisionAt, kind: "edited" },
          { text: collisionTextB, at: collisionAt, kind: "edited" },
        ],
      },
    },
  });
  const collisionTranslation = collisionState.resumeSets.find((item) => item.kind === "translation");
  const collisionVersions = collisionState.resumeVersions.filter((item) => item.setId === collisionTranslation.id);
  assert.equal(collisionVersions.length, 2, "a 32-bit collision must not swallow a distinct legacy history body");
  assert.equal(new Set(collisionVersions.map((item) => item.id)).size, 2);
  assert.ok(collisionVersions.every((item) => /^dv-[0-9a-f]{32}$/.test(item.id)));

  const secondFile = workspace("base-2");
  secondFile.resumeSets.push({
    id: "base-2",
    resumeFileId: "base-2",
    name: "Research",
    text: baseText.replace("Product Manager", "Researcher"),
    at,
    kind: "base",
    language: "en",
    revision: 1,
  });
  store.replaceWorkspace(secondFile);
  assert.equal(
    store.getTailored("opp-1", store.getWorkspace()),
    undefined,
    "an active second file must never borrow the first file's only job version",
  );
  assert.equal(
    store.baseResumeSet(store.getWorkspace(), "missing-file"),
    null,
    "a missing file id must never fall back to another file's base resume",
  );
  const orphanWorkspace = structuredClone(secondFile);
  orphanWorkspace.resumeSets.push({
    id: "orphan-translation",
    resumeFileId: "missing-file",
    sourceSetId: "missing-base",
    sourceRevision: 1,
    name: "Orphan English",
    text: translationText,
    at,
    kind: "translation",
    language: "en",
    revision: 1,
    translationLanguage: "en",
    translation: { src: "missing" },
  });
  assert.equal(
    store.resolveTailorBaseArtifact(orphanWorkspace, "orphan-translation"),
    null,
    "an orphan derived document must stop instead of borrowing another file's base",
  );

  const restoreWorkspace = workspace();
  restoreWorkspace.resumeVersions.unshift({
    id: "accepted-history",
    setId: "job-1",
    at: "2026-09-03T12:00:00.000Z",
    kind: "edited",
    text: live.text,
    language: "en",
    revision: 2,
  });
  store.replaceWorkspace(restoreWorkspace);
  store.setTailoredDecision("opp-1", "accepted-bullet", false, "base-1");
  assert.match(store.currentResumeArtifact(store.getWorkspace()).text, /Original bullet/);
  const rejectedRevision = store.getWorkspace().resumeSets.find((item) => item.id === "job-1").revision;
  assert.equal(store.restoreTailoredVersion("opp-1", "accepted-history", rejectedRevision, "base-1"), true);
  const restoredArtifact = store.currentResumeArtifact(store.getWorkspace());
  assert.equal(restoredArtifact.text, live.text, "restored job history must equal the exact historical deliverable");
  assert.equal(
    Object.values(store.getWorkspace().resumeSets.find((item) => item.id === "job-1").tailoring.decisions).length,
    0,
    "current tailoring decisions must not be reapplied over restored historical text",
  );

  const missingDerived = workspace("missing-derived");
  assert.equal(store.currentResumeArtifact(missingDerived), null, "missing active derived document must not fall back to base");
  assert.equal(exporter.buildResumeExport(missingDerived, undefined), null);

  const realStory = {
    id: "real-story",
    title: "Real customer launch",
    org: "Northstar",
    period: "2025",
    bestFor: ["Product"],
    facts: ["Launched the real workflow"],
    metrics: [{ value: "42%", label: "faster" }],
    tellAs: "Lead with the verified result",
    avoid: "",
    traps: [],
  };
  const sampleStory = { ...realStory, id: "sample-story", sample: true, title: "Sample-only fiction" };
  const emptyArtifact = workspace("base-1");
  emptyArtifact.resumeSets.find((item) => item.id === "base-1").text = "";
  emptyArtifact.stories = [realStory, sampleStory];
  store.replaceWorkspace(emptyArtifact);
  assert.ok(store.currentResumeArtifact(store.getWorkspace()), "an explicitly selected empty resume is still an artifact");
  assert.equal(
    store.resumeDigest(),
    "",
    "an empty active artifact must stay empty instead of silently borrowing story-bank facts",
  );

  const mockSession = await vite.ssrLoadModule("/src/lib/mock-session.ts");
  assert.equal(mockSession.captureMockResume().text, "", "mock interview reads the same empty artifact body");
  assert.ok(mockSession.captureMockResume().artifact, "mock interview preserves the empty artifact identity");

  const noArtifact = workspace("missing-derived");
  noArtifact.activeSetId = undefined;
  noArtifact.resumeSets = [];
  noArtifact.resumeVersions = [];
  noArtifact.stories = [realStory, sampleStory];
  store.replaceWorkspace(noArtifact);
  assert.match(store.resumeDigest(), /Real customer launch/);
  assert.doesNotMatch(store.resumeDigest(), /Sample-only fiction/);
  assert.equal(mockSession.captureMockResume().artifact, null);
  assert.equal(
    mockSession.captureMockResume().text,
    "",
    "mock interviews require an actual resume artifact; story fallback remains a separate assistant-only material source",
  );

  const requiredConsumers = [
    "src/lib/agent-tools.ts",
    "src/lib/assistant.ts",
    "src/lib/agent.ts",
    "src/lib/generate.ts",
    "src/lib/parse-run.ts",
    "src/lib/mock-session.ts",
    "src/screens/CommandHome.tsx",
    "src/screens/MockSetup.tsx",
    "src/screens/LiveSetup.tsx",
    "src/live/LiveOverlay.tsx",
    "src/lib/auto-apply.ts",
    "src/lib/resume-export.ts",
  ];
  for (const relative of requiredConsumers) {
    const source = readFileSync(path.join(APP, relative), "utf8");
    assert.match(
      source,
      /currentResumeArtifact|currentResumeText|useResumeText|resumeDigest|buildResumeExport/,
      `${relative} must consume the unified artifact boundary`
    );
  }
  for (const relative of [
    "src/lib/agent.ts",
    "src/lib/agent-tools.ts",
    "src/lib/generate.ts",
    "src/lib/parse-run.ts",
  ]) {
    const source = readFileSync(path.join(APP, relative), "utf8");
    assert.match(source, /resumeDigest\(\)/, `${relative} must share the centralized resume/story resolver`);
  }
  const autoApplySource = readFileSync(path.join(APP, "src/lib/auto-apply.ts"), "utf8");
  assert.match(autoApplySource, /const text = currentResumeText\(workspace\)/);
  assert.doesNotMatch(autoApplySource, /artifact\?\.text\.trim\(\)\s*\?/);
  const mockSource = readFileSync(path.join(APP, "src/lib/mock-session.ts"), "utf8");
  assert.match(mockSource, /text: currentResumeText\(workspace\)/);
  const liveSource = readFileSync(path.join(APP, "src/live/LiveOverlay.tsx"), "utf8");
  assert.match(liveSource, /text: currentResumeText\(workspace\)/);
  const studioSource = readFileSync(path.join(APP, "src/screens/ResumeStudio.tsx"), "utf8");
  assert.match(
    studioSource,
    /const resumeLanguage: ResumeLanguage = viewedArtifact\?\.language\s*\?\?/,
    "historical preview and delivery must prefer the viewed artifact language",
  );
  assert.doesNotMatch(studioSource, /setResumeText\(realVer\.text,\s*"restore"/);

  console.log("check-resume-artifact-identity: PASS");
} finally {
  await vite.close();
}
