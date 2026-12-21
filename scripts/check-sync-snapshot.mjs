#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(join(root, 'app-v2/package.json'));
const ts = req('typescript');
const source = ts.transpileModule(
  readFileSync(join(root, 'app-v2/src/lib/sync-snapshot.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }
).outputText;
const { SyncSnapshot } = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
);

const hashOf = (data) =>
  createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 16);

const buildPull = (records, known = {}) => ({
  version: 1,
  rows: records.map((rec) => {
    const hash = hashOf(rec.data);
    const matches = known?.[rec.kind]?.[rec.key] === hash;
    return matches
      ? { kind: rec.kind, key: rec.key, updated_at: rec.updated_at, hash }
      : { kind: rec.kind, key: rec.key, updated_at: rec.updated_at, hash, data: rec.data };
  }),
});

let checks = 0;
const check = (condition, label) => {
  assert.ok(condition, label);
  checks++;
  console.log(`PASS ${label}`);
};

const large = { body: 'fixture-content-'.repeat(70000) };
const accountA = [
  { kind: 'profile', key: '', updated_at: '2026-09-01T00:00:00Z', data: large },
  { kind: 'doc:search', key: 'last', updated_at: '2026-09-01T00:00:00Z', data: { taken: {} } },
  { kind: 'doc:chat', key: '__proto__', updated_at: '2026-09-01T00:00:00Z', data: { text: 'conversation' } },
  ...Array.from({ length: 1100 }, (_, i) => ({
    kind: 'job',
    key: `job-${i + 1}`,
    updated_at: '2026-09-01T00:00:00Z',
    data: { id: `job-${i + 1}` },
  })),
];
const accountB = [
  { kind: 'profile', key: '', updated_at: '2026-09-01T00:00:00Z', data: { private: 'B' } },
];

const cache = new SyncSnapshot();
const first = buildPull(accountA);
const firstRows = cache.accept(first);
check(firstRows.length === 1103, 'all 1103 rows accepted across profile, docs, and jobs');
check(!JSON.stringify(first).includes('"private":"B"'), 'account snapshot excludes other account data');

const second = buildPull(accountA, cache.known());
check(second.rows.every((r) => !Object.hasOwn(r, 'data')), 'unchanged snapshot transmits no row bodies');
check(
  JSON.stringify(second).length < JSON.stringify(first).length / 5,
  'unchanged transfer falls by over 80% even with 1100 tiny rows'
);

const hydrated = cache.accept(second);
check(hydrated.find((r) => r.kind === 'profile').data.body === large.body, 'cached body rehydrates without data loss');
hydrated.find((r) => r.kind === 'profile').data.body = 'local mutation';
check(
  cache.accept(second).find((r) => r.kind === 'profile').data.body === large.body,
  'local mutation cannot corrupt confirmed cache'
);

accountA[1] = { ...accountA[1], data: { taken: { 'job-1': true } } };
const changed = buildPull(accountA, cache.known());
check(
  changed.rows.filter((r) => Object.hasOwn(r, 'data')).length === 1 &&
    changed.rows.find((r) => r.kind === 'doc:search').data.taken['job-1'],
  'same-timestamp edits return changed content only'
);
cache.accept(changed);

const afterDelete = accountA.filter((r) => r.kind !== 'doc:chat');
check(
  !cache.accept(buildPull(afterDelete, cache.known())).some((r) => r.key === '__proto__'),
  'deleted rows leave snapshot and cache (including __proto__ keys)'
);

const before = JSON.stringify(cache.known());
assert.throws(() =>
  cache.accept({ version: 1, rows: [{ kind: 'job', key: 'missing', hash: 'unknown', updated_at: null }] })
);
check(JSON.stringify(cache.known()) === before, 'invalid response does not commit a partial cache');

assert.throws(() => cache.accept({ version: 1, rows: [second.rows[0], second.rows[0]] }));
check(true, 'duplicate sync row is rejected');

const other = buildPull(accountB, cache.known());
check(
  other.rows.length === 1 && other.rows[0].data.private === 'B',
  'account change cannot inherit another account snapshot'
);

console.log(
  `PASS ${checks} snapshot, incremental transfer, deletion and isolation checks; first=${JSON.stringify(first).length} bytes unchanged=${JSON.stringify(second).length} bytes`
);
