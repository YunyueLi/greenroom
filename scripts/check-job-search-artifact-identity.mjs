#!/usr/bin/env node

/* 岗位搜索的计划、草稿、评分和登录续跑都属于一份精确的简历成品。
 * 本验收直接运行生产 store / plan / finalizer，验证编辑或切换简历之后：
 * 旧运行不能落盘、旧评分不能复用、旧登录意图不能恢复。全程使用本地夹具，不联网。 */
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync } from "node:fs";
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

const at = "2026-09-04T00:00:00.000Z";
const resumeAText = [
  "Alice Chen",
  "alice@example.com | Shanghai",
  "",
  "Experience",
  "Acme | Product Manager | Jan 2021 - Present",
  "- Led product discovery and delivery.",
].join("\n");

const initialWorkspace = {
  v: 6,
  savedAt: at,
  touched: true,
  opportunities: [],
  stories: [],
  bullets: {},
  activeSetId: "base-a",
  resumeSets: [{
    id: "base-a",
    resumeFileId: "base-a",
    name: "Product",
    text: resumeAText,
    at,
    kind: "base",
    language: "en",
    revision: 1,
  }],
  resumeVersions: [],
};

try {
  const store = await vite.ssrLoadModule("/src/data/store.ts");
  const match = await vite.ssrLoadModule("/src/lib/job-match.ts");
  const search = await vite.ssrLoadModule("/src/lib/job-search.ts");
  const contract = await vite.ssrLoadModule("/src/lib/job-search-contract.ts");

  store.replaceWorkspace(initialWorkspace);
  const artifactA = store.currentResumeArtifact(store.getWorkspace());
  assert.ok(artifactA, "fixture base resume must resolve to an artifact");
  const planA = match.compileJobSearchPlan(
    ["Product Manager"],
    ["ats"],
    { lang: "en" },
    {},
    false,
    artifactA.artifactId,
  );
  const executionA = search.createSearchExecution(planA);
  const hit = {
    id: "ats:acme:1",
    source: "ats",
    sourceLabel: "Acme careers",
    company: "Acme",
    role: "Product Manager",
    location: "Shanghai",
    url: "https://jobs.example.test/acme/1",
    tags: [],
    snippet: "Product Manager",
    jd: "Own product discovery and delivery with cross-functional teams.",
    jdQuality: "complete",
  };
  const assessedA = {
    ...hit,
    score: 88,
    why: "Direct product leadership evidence",
    gap: "",
    resumeArtifactId: artifactA.artifactId,
  };

  assert.equal(store.saveJobSearchDraft(["Product Manager"], [assessedA], {
    resumeArtifactId: artifactA.artifactId,
    plan: planA,
    execution: executionA,
  }), true, "current artifact may save its draft");
  assert.equal(store.getWorkspace().jobSearch?.draft?.resumeArtifactId, artifactA.artifactId);
  assert.equal(store.getWorkspace().jobSearch?.draft?.plan?.resumeArtifactId, artifactA.artifactId);
  const draftA = JSON.stringify(store.getWorkspace().jobSearch?.draft);

  store.setResumeText(`${resumeAText}\n- Added a new launch metric.\n`, "replace", "en");
  const artifactB = store.currentResumeArtifact(store.getWorkspace());
  assert.ok(artifactB && artifactB.artifactId !== artifactA.artifactId,
    "editing the resume must create a different artifact identity");

  assert.equal(store.saveJobSearchDraft(["Product Manager"], [assessedA], {
    resumeArtifactId: artifactA.artifactId,
    plan: planA,
    execution: executionA,
  }), false, "an old run cannot overwrite its draft after the resume changes");
  assert.equal(JSON.stringify(store.getWorkspace().jobSearch?.draft), draftA,
    "rejected stale draft save must be side-effect free");
  assert.equal(store.saveJobSearch(["Product Manager"], [assessedA], {
    resumeArtifactId: artifactA.artifactId,
    plan: planA,
    execution: executionA,
  }), false, "an old run cannot promote a formal result after the resume changes");
  assert.notEqual(store.getWorkspace().jobSearch?.resumeArtifactId, artifactA.artifactId,
    "rejected stale promotion must not bind the canonical result to the old artifact");

  const planB = match.compileJobSearchPlan(
    ["Product Manager"],
    ["ats"],
    { lang: "en" },
    {},
    false,
    artifactB.artifactId,
  );
  assert.notEqual(planA.id, planB.id, "resume identity is part of the resumable plan identity");
  assert.equal(contract.jobSearchResumeMatches(planA.resumeArtifactId, artifactB.artifactId), false);
  assert.equal(contract.jobSearchResumeMatches(undefined, artifactB.artifactId), false,
    "legacy unbound plans are never guessed compatible");

  const sameArtifact = await search.finalizeJobSearchHits(
    planA,
    [hit],
    { text: artifactA.text, artifactId: artifactA.artifactId },
    undefined,
    [assessedA],
    undefined,
    0,
  );
  assert.equal(sameArtifact.hits[0]?.score, 88,
    "same artifact and unchanged job facts may reuse an existing assessment");
  const changedArtifact = await search.finalizeJobSearchHits(
    planB,
    [hit],
    { text: artifactB.text, artifactId: artifactB.artifactId },
    undefined,
    [assessedA],
    undefined,
    0,
  );
  assert.equal(changedArtifact.hits[0]?.score, -1,
    "different artifact must not reuse an old assessment when no scoring budget remains");
  assert.equal(changedArtifact.hits[0]?.why, "");
  assert.equal(changedArtifact.hits[0]?.resumeArtifactId, artifactB.artifactId);

  const assessedB = {
    ...hit,
    score: 91,
    why: "Updated product impact evidence",
    gap: "",
    resumeArtifactId: artifactB.artifactId,
  };
  const executionB = search.createSearchExecution(planB);
  assert.equal(store.saveJobSearchDraft(["Product Manager"], [assessedB], {
    resumeArtifactId: artifactB.artifactId,
    plan: planB,
    execution: executionB,
  }), true, "new artifact starts a separately bound draft");
  assert.equal(store.saveJobSearch(["Product Manager"], [assessedB], {
    resumeArtifactId: artifactB.artifactId,
    plan: planB,
    execution: executionB,
  }), true, "new artifact may promote its own formal result");
  assert.equal(store.getWorkspace().jobSearch?.resumeArtifactId, artifactB.artifactId);
  assert.equal(store.getWorkspace().jobSearch?.plan?.resumeArtifactId, artifactB.artifactId);
  assert.equal(store.getWorkspace().jobSearch?.draft, undefined,
    "formal promotion clears only the completed run draft");
  const canonicalB = JSON.stringify(store.getWorkspace().jobSearch);
  assert.equal(store.saveJobSearch(["Product Manager"], [assessedB], {
    resumeArtifactId: artifactB.artifactId,
    plan: planA,
    execution: executionA,
  }), false, "a caller cannot relabel an old plan with the current artifact id");
  assert.equal(JSON.stringify(store.getWorkspace().jobSearch), canonicalB,
    "rejected mismatched-plan save must be side-effect free");

  const historicalOpportunity = store.newOpportunity({
    company: "Acme",
    role: "Product Manager",
    jd: hit.jd,
    justNow: "now",
    sourceLabel: "Acme careers",
    stageLabel: "Needs review",
  }, {
    fit: assessedA.score,
    fitFactors: [{ label: "Search match", score: assessedA.score, note: assessedA.why }],
    jobMatch: {
      score: assessedA.score,
      label: "Search match",
      note: assessedA.why,
      assessedAt: at,
      resumeArtifactId: artifactA.artifactId,
    },
  });
  assert.equal(store.opportunityCurrentFit(historicalOpportunity), null,
    "a score bound to the prior resume is unknown after the resume changes");
  assert.equal(historicalOpportunity.jobMatch.resumeArtifactId, artifactA.artifactId,
    "stale score provenance is retained for audit instead of being overwritten");
  const currentOpportunity = {
    ...historicalOpportunity,
    jobMatch: { ...historicalOpportunity.jobMatch, resumeArtifactId: artifactB.artifactId },
  };
  assert.equal(store.opportunityCurrentFit(currentOpportunity), assessedA.score,
    "a score is visible only when its artifact identity matches the current resume");

  const loginIntent = search.createSearchLoginContinuation(
    planB,
    executionB,
    "continue",
    artifactB.artifactId,
  );
  assert.ok(loginIntent, "current resume run can create a login continuation");
  assert.ok(search.resolveSearchLoginContinuation(loginIntent, planB, executionB, artifactB.artifactId));
  assert.equal(search.resolveSearchLoginContinuation(loginIntent, planB, executionB, artifactA.artifactId), null,
    "login return cannot resume under a different artifact");
  assert.equal(search.resolveSearchLoginContinuation({
    version: "job-search-login-continuation-v1",
    action: "continue",
    planId: planB.id,
    executionId: executionB.id,
  }, planB, executionB, artifactB.artifactId), null,
  "legacy continuation without resume identity is rejected");

  const second = store.createResumeSet("Second profile", false);
  assert.ok(second, "fixture can create and switch to a second resume file");
  const artifactC = store.currentResumeArtifact(store.getWorkspace());
  assert.ok(artifactC && artifactC.artifactId !== artifactB.artifactId);
  const canonicalBeforeStaleSwitchSave = JSON.stringify(store.getWorkspace().jobSearch);
  assert.equal(store.saveJobSearch(["Product Manager"], [assessedB], {
    resumeArtifactId: artifactB.artifactId,
    plan: planB,
    execution: executionB,
  }), false, "switching resume files also invalidates the old run");
  assert.equal(JSON.stringify(store.getWorkspace().jobSearch), canonicalBeforeStaleSwitchSave,
    "rejected cross-file save must be side-effect free");

  const planC = match.compileJobSearchPlan(["Product Manager"], ["ats"], {lang: "en"}, {}, false, artifactC.artifactId);
  const contextC = {resumeArtifactId: artifactC.artifactId, plan: planC, execution: search.createSearchExecution(planC)};
  const unscored = {...hit, score: -1, why: "", gap: "", resumeArtifactId: artifactC.artifactId};
  assert.equal(store.saveJobSearchCheckpoint(["Product Manager"], [unscored], contextC), true);
  assert.equal(store.getWorkspace().jobSearch.hits[0].score, -1,
    "admitted jobs are canonical before any matching request");
  assert.equal(store.getWorkspace().jobSearch.draft, undefined);
  assert.equal(store.saveJobSearchCheckpoint(["Product Manager"], [], contextC), true);
  assert.equal(store.getWorkspace().jobSearch.hits[0].id, hit.id,
    "an incomplete empty checkpoint cannot erase already delivered jobs");
  const beforeStaleCheckpoint = JSON.stringify(store.getWorkspace().jobSearch);
  assert.equal(store.saveJobSearchCheckpoint(["Product Manager"], [assessedB], {
    resumeArtifactId: artifactB.artifactId, plan: planB, execution: executionB,
  }), false);
  assert.equal(JSON.stringify(store.getWorkspace().jobSearch), beforeStaleCheckpoint,
    "early publication preserves the same resume ownership boundary");
  const pendingHits = Array.from({length: 25}, (_, index) => ({...hit, id: `pending-${index}`}));
  const observed = [];
  const incompleteAssessment = await search.finalizeJobSearchHits(planB, pendingHits,
    {text: artifactB.text, artifactId: artifactB.artifactId}, undefined, [],
    (_done, _total, rows) => observed.push(rows), 0);
  assert.ok(observed.length > 1, "fixture exercises multiple batches");
  assert.ok(observed.every(rows => rows.length === 25 && new Set(rows.map(hit => hit.id)).size === 25),
    "each assessment update retains all waiting jobs instead of publishing only a finished batch");
  assert.equal(incompleteAssessment.scoredCount, 0, "unprocessed jobs are not reported as successfully scored");
  assert.equal(incompleteAssessment.hits.length, 25);

  const discoverSource = readFileSync(path.join(APP, "src", "screens", "Discover.tsx"), "utf8");
  const agentSource = readFileSync(path.join(APP, "src", "lib", "agent-tools.ts"), "utf8");
  assert.match(discoverSource, /jobSearchResumeMatches\(storedDraft\?\.resumeArtifactId, frozenResume\.artifactId\)/);
  assert.match(discoverSource, /jobSearchResumeMatches\(draftPlan\.resumeArtifactId, frozenResume\.artifactId\)/);
  assert.match(agentSource, /jobSearchResumeMatches\(savedDraft\?\.resumeArtifactId, frozenResume\.artifactId\)/);
  assert.match(agentSource, /jobSearchResumeMatches\(draftPlan\.resumeArtifactId, frozenResume\.artifactId\)/);
  assert.match(agentSource, /currentResumeArtifact\(getWorkspace\(\)\)\?\.artifactId \?\? null/,
    "agent search rechecks the current artifact before completing");

  const jobMatchSource = readFileSync(path.join(APP, "src", "lib", "job-match.ts"), "utf8");
  const resumeTranslateSource = readFileSync(path.join(APP, "src", "lib", "resume-translate.ts"), "utf8");
  assert.match(jobMatchSource, /"job\.translate_queries"/,
    "job query bilingual expansion keeps its own prompt domain");
  assert.match(resumeTranslateSource, /resume\.zh2en/);
  assert.match(resumeTranslateSource, /resume\.en2zh/);
  assert.doesNotMatch(resumeTranslateSource, /job\.translate_queries/,
    "resume translation is not conflated with job query expansion");

  console.log("check-job-search-artifact-identity: PASS");
} finally {
  await vite.close();
}
