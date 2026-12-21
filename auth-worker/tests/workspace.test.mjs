import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { SyncSnapshot } from "../../app-v2/src/lib/sync-snapshot.ts";
import { CHUNK_BYTES, MAX_DOCUMENT_BYTES, pullRecords, putRecord } from "../src/store.ts";
import { client, startLab } from "../scripts/harness.mjs";

let lab, alice, bob, accountId;
const password = randomBytes(24).toString("base64url");
const timing = {};
const profile = { kind: "profile", key: "" };

before(async () => {
  lab = await startLab();
  alice = client(lab.mf);
  bob = client(lab.mf);
  for (const [name, person] of [["alice", alice], ["bob", bob]]) {
    const start = performance.now();
    const result = await person.request("/api/auth/sign-up/email", {
      body: { name: `Synthetic ${name}`, email: `${name}@example.test`, password },
    });
    assert.equal(result.response.status, 200, `Synthetic ${name} registration failed`);
    timing[`${name}SignupWallMs`] = Math.round(performance.now() - start);
    if (name === "alice") accountId = result.data.user.id;
  }
});

after(async () => {
  await lab?.mf.dispose();
  await mkdir(new URL("../test-results/", import.meta.url), { recursive: true });
  await writeFile(new URL("../test-results/metrics.json", import.meta.url), JSON.stringify({
    environment: "local workerd + emulated D1; no cloud quota enforcement",
    ...timing,
  }, null, 2) + "\n");
});

test("workspace requires a real session and rejects cross-origin writes", async () => {
  const anonymous = client(lab.mf);
  for (const [path, options] of [
    ["/api/workspace/pull", { body: {} }],
    ["/api/workspace/save", { body: { ...profile, expectedRevision: null, data: {} } }],
    ["/api/workspace/export", { method: "GET" }],
  ]) assert.equal((await anonymous.request(path, options)).response.status, 401);
  assert.equal((await alice.request("/api/workspace/save", {
    origin: "https://untrusted.example", body: { ...profile, expectedRevision: null, data: {} },
  })).response.status, 403);
  assert.equal((await lab.mf.dispatchFetch("https://public.example/api/workspace/export")).status, 403);
});

test("save and JSON export preserve content and isolate two accounts", async () => {
  const data = { name: "测试候选人", history: [{ company: "虚构公司", years: 2 }] };
  const saved = await alice.request("/api/workspace/save", { body: { ...profile, data, expectedRevision: null, user_id: "ignored" } });
  assert.equal(saved.response.status, 200);
  assert.equal(saved.data.changed, true);
  const exported = await alice.request("/api/workspace/export", { method: "GET" });
  assert.deepEqual(exported.data.rows[0].data, data);
  assert.match(exported.response.headers.get("content-disposition"), /attachment/);
  const other = await bob.request("/api/workspace/export", { method: "GET" });
  assert.deepEqual(other.data.rows, []);
  assert.equal((await bob.request("/api/workspace/delete", { body: { ...profile, expectedRevision: saved.data.revision, user_id: accountId } })).response.status, 409);
});

test("unchanged content and key reordering cause zero business writes and omit bodies", async () => {
  // SQLite total_changes() includes the D1 emulator's own bookkeeping. Probe
  // application tables directly so a no-op UPDATE still counts as a write.
  await lab.db.prepare("CREATE TABLE write_probe (n INTEGER NOT NULL)").run();
  await lab.db.prepare("INSERT INTO write_probe VALUES (0)").run();
  for (const table of ["workspace_record", "workspace_chunk", "session"]) {
    for (const operation of ["INSERT", "UPDATE", "DELETE"]) {
      await lab.db.prepare(`CREATE TRIGGER probe_${table}_${operation} AFTER ${operation} ON "${table}" BEGIN UPDATE write_probe SET n=n+1; END`).run();
    }
  }
  const snap = new SyncSnapshot();
  const initial = await alice.request("/api/workspace/pull", { body: {} });
  const rows = snap.accept(initial.data);
  const old = rows.find((row) => row.kind === "profile");
  const before = await lab.db.prepare("SELECT n FROM write_probe").first();
  for (let i = 0; i < 8; i++) {
    const saved = await alice.request("/api/workspace/save", { body: {
      ...profile, data: { history: [{ years: 2, company: "虚构公司" }], name: "测试候选人" },
      expectedRevision: initial.data.rows[0].revision,
    } });
    assert.equal(saved.data.changed, false);
    assert.equal(saved.data.rowsWritten, 0);
    const pulled = await alice.request("/api/workspace/pull", { body: snap.known() });
    assert(pulled.data.rows.every((row) => !Object.hasOwn(row, "data")));
    assert.equal(pulled.data.usage.rowsWritten, 0);
    assert.deepEqual(snap.accept(pulled.data).find((row) => row.kind === "profile").data, old.data);
  }
  const after = await lab.db.prepare("SELECT n FROM write_probe").first();
  assert.equal(after.n, before.n, "Unchanged sync must not write auth/session or workspace rows");
});

test("concurrent edits have one winner, stale edits conflict, deletion converges", async () => {
  const current = (await alice.request("/api/workspace/pull", { body: {} })).data.rows[0];
  const results = await Promise.all(["first", "second"].map((label) => alice.request("/api/workspace/save", {
    body: { ...profile, data: { label }, expectedRevision: current.revision },
  })));
  assert.deepEqual(results.map((row) => row.response.status).sort(), [200, 409]);
  const snap1 = new SyncSnapshot(), snap2 = new SyncSnapshot();
  const pulled = (await alice.request("/api/workspace/pull", { body: {} })).data;
  assert.deepEqual(snap1.accept(pulled), snap2.accept(pulled));
  const deleted = await alice.request("/api/workspace/delete", { body: { ...profile, expectedRevision: pulled.rows[0].revision } });
  assert.equal(deleted.response.status, 200);
  for (const snap of [snap1, snap2]) {
    const next = await alice.request("/api/workspace/pull", { body: snap.known() });
    assert.deepEqual(snap.accept(next.data), []);
  }
});

test("large Unicode documents cross D1 row limits intact; unchanged pull stays small", async () => {
  const data = { messages: [{ text: "中文字符🙂".repeat(180_000) }], nested: JSON.parse('{"__proto__":{"safe":true}}') };
  assert(Buffer.byteLength(JSON.stringify(data)) > 2_000_000);
  const id = { kind: "doc:chat", key: "large-unicode-fixture" };
  const start = performance.now();
  const save = await alice.request("/api/workspace/save", { body: { ...id, data, expectedRevision: null } });
  timing.largeSaveWallMs = Math.round(performance.now() - start);
  assert.equal(save.response.status, 200);
  const sizes = await lab.db.prepare("SELECT MAX(LENGTH(body)) AS maximum, COUNT(*) AS parts FROM workspace_chunk WHERE user_id=? AND key=?").bind(accountId, id.key).first();
  assert(sizes.maximum <= Math.ceil(CHUNK_BYTES / 3) * 4 && sizes.parts > 1);
  const full = await alice.request("/api/workspace/pull", { body: {} });
  assert.deepEqual(full.data.rows[0].data, data);
  const snap = new SyncSnapshot();
  snap.accept(full.data);
  const incremental = await alice.request("/api/workspace/pull", { body: snap.known() });
  assert(incremental.bytes < 1500);
  assert(incremental.bytes < full.bytes / 1000);
  assert.deepEqual(snap.accept(incremental.data)[0].data, data);
  timing.fullPullBytes = full.bytes;
  timing.unchangedPullBytes = incremental.bytes;
  const tooLarge = await alice.request("/api/workspace/save", { body: { ...id, data: { text: "x".repeat(MAX_DOCUMENT_BYTES) }, expectedRevision: save.data.revision } });
  assert.equal(tooLarge.response.status, 413);
  assert.deepEqual((await alice.request("/api/workspace/export", { method: "GET" })).data.rows[0].data, data);
});

test("failed chunk writes roll back metadata and prior content", async () => {
  const id = { kind: "job", key: "rollback-fixture" };
  const first = await putRecord(lab.db, "synthetic-rollback", id, { stable: true }, null);
  await lab.db.prepare("CREATE TRIGGER reject_fixture BEFORE INSERT ON workspace_chunk WHEN NEW.key='rollback-fixture' AND NEW.part=1 BEGIN SELECT RAISE(ABORT,'synthetic fault'); END").run();
  await assert.rejects(putRecord(lab.db, "synthetic-rollback", id, { text: "x".repeat(CHUNK_BYTES + 20) }, first.revision), /synthetic fault/);
  const restored = await pullRecords(lab.db, "synthetic-rollback");
  assert.deepEqual(restored.rows[0].data, { stable: true });
  assert.equal(restored.rows[0].revision, first.revision);
});

test("incomplete or corrupted document bodies fail explicitly", async () => {
  const id = { kind: "doc:search", key: "integrity-fixture" };
  await putRecord(lab.db, "synthetic-integrity", id, { value: "safe" }, null);
  await lab.db.prepare("UPDATE workspace_chunk SET body=? WHERE user_id=?").bind(
    Buffer.from('{"value":"evil"}').toString("base64"), "synthetic-integrity",
  ).run();
  await assert.rejects(pullRecords(lab.db, "synthetic-integrity"), /checksum mismatch/);
  await lab.db.prepare("DELETE FROM workspace_chunk WHERE user_id=?").bind("synthetic-integrity").run();
  await assert.rejects(pullRecords(lab.db, "synthetic-integrity"), /body missing/);
});

test("10 MiB document saves and exports intact within the chunk query budget", async () => {
  const id = { kind: "doc:chat", key: "maximum-fixture" };
  const data = { text: "x".repeat(MAX_DOCUMENT_BYTES - Buffer.byteLength(JSON.stringify({ text: "" }))) };
  const saved = await bob.request("/api/workspace/save", { body: { ...id, data, expectedRevision: null } });
  assert.equal(saved.response.status, 200);
  const full = await bob.request("/api/workspace/export", { method: "GET" });
  assert.equal(full.response.status, 200);
  assert.deepEqual(full.data.rows[0].data, data);
  const chunks = await lab.db.prepare("SELECT COUNT(*) AS n FROM workspace_chunk WHERE key=?").bind(id.key).first();
  assert.equal(chunks.n, 20);
  timing.maximumDocumentBytes = MAX_DOCUMENT_BYTES;
  timing.maximumDocumentChunks = chunks.n;
});

test("password login works, wrong passwords fail, logout revokes the old cookie", async () => {
  const oldCookie = alice.cookie;
  const out = await alice.request("/api/auth/sign-out", { body: {} });
  assert.equal(out.response.status, 200);
  assert.equal((await alice.request("/api/workspace/export", { method: "GET", rawCookie: oldCookie })).response.status, 401);
  const wrong = await alice.request("/api/auth/sign-in/email", { body: { email: "alice@example.test", password: "a-wrong-password" } });
  assert.equal(wrong.response.status, 401);
  const start = performance.now();
  const login = await alice.request("/api/auth/sign-in/email", { body: { email: "alice@example.test", password } });
  timing.passwordLoginWallMs = Math.round(performance.now() - start);
  assert.equal(login.response.status, 200);
  assert.equal((await alice.request("/api/workspace/export", { method: "GET" })).response.status, 200);
});
