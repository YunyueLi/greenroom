#!/usr/bin/env node
// Run the actual sync/store/chat modules in isolated JS contexts with a virtual
// clock and a local Cloudflare protocol fixture. No browser or network is used.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { webcrypto, createHash, randomUUID } from 'node:crypto';
const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(new URL('../app-v2/package.json', import.meta.url));
const { build } = require('esbuild');
const code = (await build({
  stdin: { contents: `import * as sync from './src/lib/sync'; import * as chat from './src/data/chat'; import * as store from './src/data/store'; globalThis.h={sync,chat,store};`, resolveDir: root + 'app-v2' },
  bundle: true, write: false, format: 'iife', platform: 'browser',
  define: { 'import.meta.env': JSON.stringify({ VITE_CLOUD_AUTH_URL: 'https://sync-fixture.invalid', MODE: 'test', DEV: false }), 'process.env.NODE_ENV': '"test"' },
})).outputFiles[0].text;
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const hash = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
let now = Date.parse('2026-09-20T00:00:00Z'), timerId = 0;
const timers = new Map(), storageEvents = [], rows = new Map(), requests = [], writes = [];
let holdWrite = null, holdManifest = null, failure = 0;
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const pauseWrite = () => { const hold = { entered: deferred(), release: deferred() }; holdWrite = hold; return hold; };
async function until(predicate) {
  for (let n = 0; n < 1000; n++) { if (predicate()) return; await settle(); }
  assert.fail('fixture operation did not settle');
}
class ClockDate extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } }
const schedule = (fn, delay, interval = 0) => { const id = ++timerId; timers.set(id, { fn, at: now + delay, interval }); return id; };
async function settle() {
  // crypto.subtle and promise continuations finish on the event loop. The bound
  // detects feedback instead of silently waiting for it to finish.
  for (let n = 0; n < 30; n++) {
    while (storageEvents.length) { const event = storageEvents.shift(); event(); }
    await new Promise(resolve => setImmediate(resolve));
  }
}
async function advance(duration) {
  const until = now + duration;
  for (let turns = 0;; turns++) {
    assert(turns < 20000, 'timer feedback loop');
    await settle();
    const next = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
    if (!next) { now = until; await settle(); return; }
    const [id, timer] = next; now = timer.at; timers.delete(id);
    if (timer.interval) timers.set(id, { ...timer, at: now + timer.interval });
    timer.fn();
  }
}
function open(group = { data: new Map(), clients: [] }) {
  const events = new Map();
  const emit = (type, event) => { for (const fn of events.get(type) ?? []) fn(event); };
  const storage = {
    getItem: key => group.data.get(key) ?? null,
    setItem(key, value) {
      value = String(value); const oldValue = group.data.get(key) ?? null;
      if (oldValue === value) return;
      group.data.set(key, value);
      for (const other of group.clients) if (other !== emit) storageEvents.push(() => other('storage', { key, newValue: value, oldValue }));
    },
    removeItem(key) {
      if (!group.data.has(key)) return;
      const oldValue = group.data.get(key); group.data.delete(key);
      for (const other of group.clients) if (other !== emit) storageEvents.push(() => other('storage', { key, newValue: null, oldValue }));
    },
  };
  storage.setItem('gr_session', JSON.stringify({ provider: 'cloudflare', access_token: 'fixture-token', user_id: 'fixture-owner', expires_at: now / 1000 + 7 * 86400 }));
  storage.setItem('gr_owner', JSON.stringify({ uid: 'fixture-owner', hydrated: true }));
  const context = {
    console, Date: ClockDate, crypto: webcrypto, TextEncoder, TextDecoder, URL, URLSearchParams, Response, Request, Headers, AbortSignal, AbortController, structuredClone, atob, btoa, Blob, performance,
    localStorage: storage, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, navigator: { onLine: true },
    location: { search: '', origin: 'https://sync-fixture.invalid', hostname: 'sync-fixture.invalid', pathname: '/app', reload() { throw Error('Unexpected reload'); } },
    document: { visibilityState: 'visible',
      addEventListener(type, fn) { if (!events.has(type)) events.set(type, new Set()); events.get(type).add(fn); },
      removeEventListener(type, fn) { events.get(type)?.delete(fn); },
    },
    addEventListener(type, fn) { if (!events.has(type)) events.set(type, new Set()); events.get(type).add(fn); },
    removeEventListener(type, fn) { events.get(type)?.delete(fn); },
    setTimeout: (fn, delay, ...args) => schedule(() => fn(...args), delay), clearTimeout: id => timers.delete(id),
    setInterval: (fn, delay) => schedule(fn, delay, delay), clearInterval: id => timers.delete(id),
    fetch: async (url, options = {}) => {
      assert.equal(new URL(url).origin, 'https://sync-fixture.invalid', 'real network forbidden');
      const path = new URL(url).pathname.split('/').at(-1), body = JSON.parse(options.body || '{}'), id = JSON.stringify([body.kind, body.key]);
      requests.push({ path, at: now }); assert(requests.length < 5000, 'request storm');
      const reply = (status, data = {}) => new Response(JSON.stringify(data), { status });
      if (failure) return reply(failure);
      if (path === 'manifest') {
        const response = reply(200, { version: 1, rows: [...rows.values()].map(({ data, ...head }) => head) });
        if (holdManifest) { const held = holdManifest; holdManifest = null; held.entered.resolve(); await held.release.promise; }
        return response;
      }
      if (path === 'pull') return reply(200, { version: 1, rows: [...rows.values()].map(({ size_bytes, ...row }) => { const { data, ...head } = row; return body[row.kind]?.[row.key] === row.hash ? head : row; }) });
      if (path === 'read') { const row = rows.get(id); return reply(row?.revision === body.revision ? 200 : 409, row ?? {}); }
      if (path === 'save') {
        const previous = rows.get(id), fingerprint = hash(body.data);
        if (previous?.hash === fingerprint) return reply(200, { revision: previous.revision, hash: fingerprint, changed: false });
        if ((previous?.revision ?? null) !== body.expectedRevision) return reply(409);
        const revision = randomUUID(); writes.push({ kind: body.kind, data: body.data });
        rows.set(id, { kind: body.kind, key: body.key, data: body.data, hash: fingerprint, revision, updated_at: new ClockDate().toISOString(), size_bytes: JSON.stringify(body.data).length });
        if (body.kind === 'doc:chat' && holdWrite) {
          const held = holdWrite; holdWrite = null; held.entered.resolve(); await held.release.promise;
        }
        return reply(200, { revision, hash: fingerprint, changed: true });
      }
      if (path === 'delete') { rows.delete(id); return reply(200); }
      throw Error('Unexpected fixture endpoint: ' + path);
    },
  };
  context.window = context; vm.runInContext(code, vm.createContext(context)); group.clients.push(emit);
  return { ...context.h, group, emit };
}
const a = open(); a.store.dropSamples();
const at = '2026-09-01T00:00:00.000Z';
const versions = Array.from({ length: 4 }, (_, i) => ({ id: 'history-' + i, at, text: 'Fictional revision ' + i, kind: 'replace', setId: 'fixture-base' }));
a.store.replaceWorkspace({ ...a.store.getWorkspace(), resumeSets: [{ id: 'fixture-base', kind: 'base', name: 'Fixture', text: 'Fictional current resume', at, revision: 1 }], resumeVersions: versions, activeSetId: 'fixture-base', touched: true });
const sync = async client => assert.equal((await client.sync.syncNow()).state, 'ok');
await sync(a); a.store.flushSave();
const b = open(a.group), c = open(); c.store.dropSamples();
await sync(b); await sync(c); await settle();
const before = writes.length;
for (let round = 0; round < 4; round++) for (const client of [a, b, c]) await sync(client);
assert.equal(writes.length, before, 'unchanged same-timestamp resume history must not be rewritten');
assert.equal(new Set(rows.get('["profile",""]').data.resumeVersions.map(v => v.id)).size, 4, 'same-time versions must all survive');
console.log('PASS same-time resume histories converge across two tabs and a separate device with zero repeated writes');
for (const client of [a, b, c]) client.sync.startAutoSync();
const idleRequests = requests.length, idleWrites = writes.length;
await advance(24 * 60 * 60 * 1000);
assert.equal(writes.length, idleWrites, '24-hour idle must not write business data');
assert(requests.length - idleRequests <= 3 * 288 + 6, 'idle requests must remain within the five-minute polling budget');
console.log(JSON.stringify({ pass: true, scenario: '24-hour virtual idle, three clients', requests: requests.length - idleRequests, writes: writes.length - idleWrites }));
const thread = a.chat.newThread(); a.chat.addMsg(thread, { role: 'user', text: 'A real edit after the idle window' });
await advance(10000); await sync(c);
assert(c.chat.getChat().threads.some(t => t.msgs.some(m => m.text === 'A real edit after the idle window')), 'a real edit still reaches the second device');
console.log('PASS a real edit is saved and restored after the long idle window');
const otherThread = a.chat.newThread();
a.chat.addMsg(otherThread, { role: 'user', text: 'Another saved conversation' });
await advance(10000); await sync(b); await sync(c); await advance(10000);
const beforeSelection = requests.length;
for (let i = 0; i < 12; i++) {
  a.chat.openThread(i % 2 ? thread : otherThread);
  await advance(5000);
}
assert.equal(requests.length, beforeSelection, 'switching saved conversations is tab-local and must not schedule cloud sync');
console.log('PASS switching saved conversations causes zero cloud requests');
await sync(a);
const beforeFocus = requests.length;
for (let i = 0; i < 12; i++) { a.emit('visibilitychange', {}); await advance(5000); }
assert(requests.length - beforeFocus <= 2, 'repeated focus events must not bypass the refresh cooldown');
console.log('PASS repeated tab focus is bounded without delaying real edits');
for (const client of [b, c]) client.sync.startAutoSync()();
const first = pauseWrite();
a.chat.addMsg(thread, { role: 'user', text: 'before pending upload' });
const inFlight = a.sync.syncNow();
await first.entered.promise;
a.chat.addMsg(thread, { role: 'user', text: 'during pending upload' });
const second = pauseWrite(); first.release.resolve();
await second.entered.promise;
a.chat.addMsg(thread, { role: 'user', text: 'during follow-up upload' });
second.release.resolve(); await inFlight;
await until(() => rows.get(JSON.stringify(['doc:chat', thread]))?.data.msgs.some(m => m.text === 'during follow-up upload'));
await a.sync.syncLatest(); await sync(c);
for (const text of ['before pending upload', 'during pending upload', 'during follow-up upload']) {
  assert(c.chat.getChat().threads.some(t => t.msgs.some(m => m.text === text)), 'queued edit lost: ' + text);
}
console.log('PASS edits during both the original and follow-up upload reach a separate device');
await advance(10000);
failure = 409; const beforeConflict = requests.length;
assert.equal((await a.sync.syncNow()).state, 'error');
await advance(120000);
assert.equal(requests.length - beforeConflict, 5, 'persistent conflict must stop after four retries');
failure = 0;
a.chat.addMsg(thread, { role: 'user', text: 'edit after conflict recovery' });
await advance(10000); await sync(c);
assert(c.chat.getChat().threads.some(t => t.msgs.some(m => m.text === 'edit after conflict recovery')));
console.log('PASS persistent conflicts stop retrying; a later real edit still saves');
for (const client of [a, b, c]) client.sync.startAutoSync()();
const switched = { entered: deferred(), release: deferred() }; holdManifest = switched;
const beforeSwitch = writes.length, oldAccountRead = c.sync.syncNow();
await switched.entered.promise;
c.group.data.set('gr_session', JSON.stringify({ provider: 'cloudflare', access_token: 'other-fixture-token', user_id: 'other-fixture-owner', expires_at: now / 1000 + 86400 }));
c.emit('storage', { key: 'gr_session' });
switched.release.resolve(); await oldAccountRead;
assert.equal(writes.length, beforeSwitch, 'a late old-account response must never be uploaded for the new account');
assert(!c.store.getWorkspace().resumeSets?.some(set => set.id === 'fixture-base'), 'old resume data leaked after account switch');
assert.equal(c.chat.getChat().threads.length, 0, 'old conversations leaked after account switch');
console.log('PASS switching accounts clears private state and rejects an in-flight old-account response');
