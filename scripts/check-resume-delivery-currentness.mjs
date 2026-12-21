#!/usr/bin/env node

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const policy = await import(pathToFileURL(join(
  ROOT,
  "app-v2",
  "src",
  "lib",
  "resume-delivery-policy.mjs",
)).href);

const artifact = {
  resumeFileId: "file-1",
  documentId: "base-1",
  versionId: "version-7",
  revision: 7,
  textHash: "body-current",
  language: "zh",
};
const currentPaperHash = "paper-current";
const savedLink = {
  code: "ABC123",
  url: "https://s.example/ABC123",
  hash: currentPaperHash,
  resumeFileId: artifact.resumeFileId,
  documentId: artifact.documentId,
  versionId: artifact.versionId,
  revision: artifact.revision,
  contentHash: artifact.textHash,
  language: artifact.language,
};

assert.equal(
  policy.isShareSnapshotCurrent(savedLink, artifact, currentPaperHash),
  true,
  "an unchanged paper snapshot may reuse its existing public link",
);
for (const [visibleChange, changedHash] of [
  ["hidden entry", "paper-hidden-entry"],
  ["hidden school tags", "paper-hidden-school-tags"],
  ["sheet style", "paper-sheet-style"],
  ["watermark", "paper-watermark"],
]) {
  assert.equal(
    policy.isShareSnapshotCurrent(savedLink, artifact, changedHash),
    false,
    `${visibleChange} must invalidate a share even when resume text is unchanged`,
  );
}
assert.equal(
  policy.isShareSnapshotCurrent({ ...savedLink, hash: undefined }, artifact, currentPaperHash),
  false,
  "legacy links without a paper snapshot hash are never guessed current",
);
for (const [field, value] of [
  ["resumeFileId", "file-2"],
  ["documentId", "base-2"],
  ["versionId", "version-8"],
  ["revision", 8],
  ["contentHash", "body-old"],
  ["language", "en"],
]) {
  assert.equal(
    policy.isShareSnapshotCurrent({ ...savedLink, [field]: value }, artifact, currentPaperHash),
    false,
    `share artifact field ${field} must match exactly`,
  );
}

const studioSource = readFileSync(join(ROOT, "app-v2", "src", "screens", "ResumeStudio.tsx"), "utf8");
assert.match(studioSource, /parseResumeWithSkeleton\(frozenSource\.text\)/);
const shareSource = readFileSync(join(ROOT, "app-v2", "src", "components", "ResumeShare.tsx"), "utf8");
assert.match(shareSource, /savedShares\(\)\.find\(\(item\) => shareMatchesArtifact\(item,\s*artifact\)\)/);
assert.match(shareSource, /candidate && isShareSnapshotCurrent\(candidate,\s*artifact,\s*snapshot\.hash\)/);
assert.match(shareSource, /captureVisibleSnapshot\(artifact\.language\)/);

console.log("check-resume-delivery-currentness: PASS");
