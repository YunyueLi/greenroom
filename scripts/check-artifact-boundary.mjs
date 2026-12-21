#!/usr/bin/env node

import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { artifactSpec, packageArtifact } from "./package-artifact.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TEMP = mkdtempSync(join(tmpdir(), "greenroom-artifact-check-"));
let checks = 0;

function materialize(kind, target) {
  const manifestSource = join(ROOT, "release/artifact-manifest.json");
  const manifestTarget = join(target, "release/artifact-manifest.json");
  mkdirSync(dirname(manifestTarget), { recursive: true });
  copyFileSync(manifestSource, manifestTarget);
  for (const { source } of artifactSpec(kind).files) {
    const destination = join(target, source);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(ROOT, source), destination);
  }
}

function mustReject(label, kind, mutate) {
  const fixture = join(TEMP, `fixture-${checks}`);
  materialize(kind, fixture);
  mutate(fixture);
  try {
    packageArtifact(kind, join(TEMP, `should-not-exist-${checks}.zip`), { root: fixture });
  } catch {
    checks += 1;
    console.log(`  ok   ${label}`);
    return;
  }
  throw new Error(`FAIL ${label}：变异后的文件树仍被打包`);
}

try {
  const extensionLocal = packageArtifact("extension-local", join(TEMP, "extension-local.zip"));
  const extensionStore = packageArtifact("extension-store", join(TEMP, "extension-store.zip"));
  const release = packageArtifact("release", join(TEMP, "release.zip"));
  console.log(`  ok   实际扩展本地包成员精确匹配（${extensionLocal.members.length}）`);
  console.log(`  ok   实际扩展商店包成员精确匹配（${extensionStore.members.length}）`);
  console.log(`  ok   实际 Release 包成员精确匹配（${release.members.length}）`);

  mustReject("扩展目录里的符号链接不能跟随进 ZIP", "extension-local", (fixture) => {
    mkdirSync(join(fixture, "security"), { recursive: true });
    writeFileSync(join(fixture, "security/audit.md"), "internal\n");
    symlinkSync("../security", join(fixture, "extension/security-copy"), "dir");
  });
  mustReject("skills 中未列名的普通文件不能进入 Release", "release", (fixture) => {
    writeFileSync(join(fixture, "skills/job-intel/team-plan.md"), "unmarked internal note\n");
  });
  mustReject("skills 中未列名的嵌套目录不能进入 Release", "release", (fixture) => {
    mkdirSync(join(fixture, "skills/job-intel/Internal"), { recursive: true });
    writeFileSync(join(fixture, "skills/job-intel/Internal/roadmap.md"), "roadmap\n");
  });
  mustReject("manual 中未列名的嵌套文件不能进入 Release", "release", (fixture) => {
    mkdirSync(join(fixture, "docs/manual/notes"), { recursive: true });
    writeFileSync(join(fixture, "docs/manual/notes/plan.md"), "plan\n");
  });
  console.log(`产物边界检查通过：3 个真实包 + ${checks} 个变异场景。`);
} finally {
  rmSync(TEMP, { recursive: true, force: true });
}
