#!/usr/bin/env node
// Exercise the production client with an in-memory, revision-checked cloud.
// No browser profile, credentials, production data, or external requests.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(new URL('../app-v2/package.json', import.meta.url));
const { build } = require('esbuild');
const bundled = await build({ entryPoints: [fileURLToPath(new URL('../app-v2/src/lib/cloud-workspace.ts', import.meta.url))], bundle: true, platform: 'node', format: 'esm', write: false });
const { CloudWorkspace } = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const config = { url: 'https://sync.invalid', token: 'fixture', owner: 'owner-a' };
const makeRow = (key, size = 100) => ({ kind: 'doc:chat', key, hash: 'hash-' + key, revision: 'revision-' + key, updated_at: '2026-09-01T00:00:00Z', size_bytes: size, data: { text: 'fixture ' + key } });
let rows, requests, failRead, failPull, deferRead;
const originalFetch = globalThis.fetch;
const reply = (value, status = 200) => new Response(JSON.stringify(value), { status });
function seed(next) { rows = next; requests = []; failRead = null; failPull = false; deferRead = null; }
globalThis.fetch = async (url, init) => {
  const path = new URL(url).pathname.split('/').at(-1), body = init.body ? JSON.parse(init.body) : null;
  requests.push({ path, body });
  if (path === 'manifest') return reply({ version: 1, rows: rows.map(({ data, ...head }) => head) });
  if (path === 'pull') {
    if (failPull) { failPull = false; return reply({}, 413); }
    return reply({ version: 1, rows: rows.map(({size_bytes,...row}) => { const { data, ...head } = row; return body?.[row.kind]?.[row.key] === row.hash ? head : row; }) });
  }
  if (path === 'read') {
    if (deferRead) await deferRead;
    if (body.key === failRead) return reply({}, 409);
    const row = rows.find(row => row.key === body.key && row.revision === body.revision);
    return row ? reply(row) : reply({}, 409);
  }
  if (path === 'delete') return reply({});
  throw new Error('Unexpected request: ' + path);
};
let checks = 0;
function pass(label) { checks++; console.log('PASS ' + label); }
try {
  seed(Array.from({ length: 77 }, (_, i) => makeRow(String(i))));
  const client = new CloudWorkspace();
  const snapshot = await client.pull(config, {});
  assert.equal(snapshot.rows.length, 77);
  assert.deepEqual(requests.map(r => r.path), ['manifest', 'pull']);
  pass('77-record cold start uses two requests, not 78 sequential requests');
  const known = { 'doc:chat': Object.fromEntries(rows.map(row => [row.key, row.hash])) };
  requests = [];
  assert((await client.pull(config, known)).rows.every(row => !Object.hasOwn(row, 'data')));
  assert.deepEqual(requests.map(r => r.path), ['manifest']);
  pass('unchanged delta downloads no document bodies');
  requests = [];
  await client.check(config);
  assert.deepEqual(requests.map(r => r.path), ['manifest']);
  pass('settings health probe reads only metadata');
  // A health probe must not advance CAS revisions behind an active sync.
  rows[0] = { ...rows[0], revision: 'remote-new-revision', hash: 'remote-new-hash' };
  await client.check(config);
  await client.delete(config, rows[0]);
  assert.equal(requests.at(-1).body.expectedRevision, 'revision-0');
  pass('health probe never changes the revisions used for writes');

  seed([makeRow('a', 2 * 1024 * 1024), makeRow('b', 2 * 1024 * 1024), makeRow('c', 2 * 1024 * 1024)]);
  const paged = new CloudWorkspace(); failRead = 'c';
  await assert.rejects(() => paged.pull(config, {}), e => e.status === 409);
  failRead = null; requests = [];
  assert.equal((await paged.pull(config, {})).rows.length, 3);
  assert.deepEqual(requests.filter(r => r.path === 'read').map(r => r.body.key), ['c']);
  pass('a failed paged snapshot reuses already confirmed bodies on retry');
  // Same content at a new revision can reuse its body, but writes need the new revision.
  rows[0] = { ...rows[0], revision: 'same-body-new-revision' }; requests = [];
  await paged.pull(config, {});
  assert.equal(requests.filter(r => r.path === 'read').length, 0);
  await paged.delete(config, rows[0]);
  assert.equal(requests.at(-1).body.expectedRevision, 'same-body-new-revision');
  pass('body reuse preserves current manifest revisions');
  requests = [];
  await paged.pull({ ...config, owner: 'owner-b' }, {});
  assert.equal(requests.filter(r => r.path === 'read').length, 3);
  pass('account changes discard all cached document bodies');

  seed(Array.from({length:5}, (_,i)=>makeRow('small-'+i))); failPull = true;
  assert.equal((await new CloudWorkspace().pull(config, {})).rows.length, 5);
  assert.deepEqual(requests.map(r => r.path), ['manifest', 'pull', 'manifest', 'read', 'read', 'read', 'read', 'read']);
  pass('growth past atomic snapshot limit falls back to a fresh paged manifest');

  seed([makeRow('slow', 5 * 1024 * 1024)]);
  let release, entered;
  const started = new Promise(resolve => { entered = resolve; });
  deferRead = { then: resolve => { release = resolve; entered(); } };
  const switching = new CloudWorkspace(), pending = switching.pull(config, {});
  await started; switching.reset('owner-b'); release();
  await assert.rejects(() => pending, /登录账号已改变/);
  deferRead = null; requests = [];
  await switching.pull({ ...config, owner: 'owner-b' }, {});
  assert.equal(requests.filter(r => r.path === 'read').length, 1);
  pass('in-flight old-account bodies cannot enter the new account cache');
  console.log(`${checks} cross-device sync checks passed`);
} finally { globalThis.fetch = originalFetch; }
