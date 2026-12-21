import { readFileSync } from 'node:fs';

export const testGroups = JSON.parse(readFileSync(new URL('./test-catalog.json', import.meta.url), 'utf8'));
export const testCatalog = new Map();
export const isTestScript = path => /^scripts\/(check-|test-|lib\/check-)/.test(path);
for (const [group, entry] of Object.entries(testGroups)) {
  for (const path of entry.files) {
    if (testCatalog.has(path)) throw new Error(`Duplicate test classification: ${path}`);
    testCatalog.set(path, { group, ...entry });
  }
}

export function testClassification(path) {
  const entry = testCatalog.get(path);
  if (!entry) throw new Error(`Unclassified test: ${path}. Add its checks and execution mode to scripts/ci/test-catalog.json before running CI.`);
  return entry;
}

// Validate the whole tree, not only this PR's paths: additions cannot hide behind
// a docs-only change or workflow_dispatch's empty file list.
export function validateTestInventory(paths) {
  for (const path of paths.filter(isTestScript)) testClassification(path);
}
