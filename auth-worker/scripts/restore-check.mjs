import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { canonicalJson, CHUNK_BYTES, pullRecords, putRecord } from "../src/store.ts";
import { startLab } from "./harness.mjs";

const filename = process.argv[2];
if (!filename || process.argv.length !== 3) throw new Error("Usage: npm run restore:check -- /private/path/business-snapshot.json");
const sourcePath = resolve(filename);
if (((await stat(sourcePath)).mode & 0o077) !== 0) throw new Error("Backup must be private (chmod 600)");
const source = await readFile(sourcePath);
const manifest = JSON.parse(await readFile(resolve(dirname(sourcePath), "manifest.json"), "utf8"));
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
assert.equal(sha256(source), manifest.sha256, "Backup checksum mismatch");
const backup = JSON.parse(source);
const accounts = new Set(backup.account_map.map((row) => row.id));
assert.equal(accounts.size, backup.account_map.length, "Duplicate account IDs");
const normalized = [
  ...backup.tables.gr_profile.map((row) => ({ user_id: row.user_id, kind: "profile", key: "", updated_at: row.updated_at, data: row.data })),
  ...backup.tables.gr_jobs.map((row) => ({ user_id: row.user_id, kind: "job", key: row.slug, updated_at: row.updated_at, data: row.data })),
  ...backup.tables.gr_docs.map((row) => ({ user_id: row.user_id, kind: `doc:${row.kind}`, key: row.key, updated_at: row.updated_at, data: row.data })),
];
const identities = normalized.map((row) => JSON.stringify([row.user_id, row.kind, row.key]));
assert.equal(new Set(identities).size, normalized.length, "Duplicate business record IDs");
assert(normalized.every((row) => accounts.has(row.user_id)), "Unknown business record owner");
const comparable = (rows) => rows.map((row) => canonicalJson(row)).sort();
let lab;
try {
  lab = await startLab({ withAuth: false });
  // Private live data is imported through the exact store module under test;
  // it is never served through a logged-in browser or uploaded to Cloudflare.
  for (const row of normalized) {
    const saved = await putRecord(lab.db, row.user_id, row, row.data, null, row.updated_at);
    assert.equal(saved.changed, true, "Restore did not create a record");
  }
  const restored = [];
  for (const user_id of accounts) {
    const snapshot = await pullRecords(lab.db, user_id);
    for (const row of snapshot.rows) {
      assert(Object.hasOwn(row, "data"), "Restored body missing");
      restored.push({ user_id, kind: row.kind, key: row.key, updated_at: row.updated_at, data: row.data });
    }
  }
  // Hash comparisons expose no resume text, addresses, emails or user IDs.
  const sourceHash = sha256(JSON.stringify(comparable(normalized)));
  const restoredHash = sha256(JSON.stringify(comparable(restored)));
  assert.equal(restored.length, normalized.length, "Restored row count mismatch");
  assert.equal(restoredHash, sourceHash, "Restored business data differs");

  await lab.db.prepare("CREATE TABLE migration_aux (key TEXT PRIMARY KEY, value TEXT NOT NULL)").run();
  for (const [key, value] of Object.entries({ account_map: backup.account_map, gr_keepalive: backup.tables.gr_keepalive })) {
    const serialized = canonicalJson(value);
    await lab.db.prepare("INSERT INTO migration_aux(key,value) VALUES(?,?)").bind(key, serialized).run();
    const row = await lab.db.prepare("SELECT value FROM migration_aux WHERE key=?").bind(key).first();
    assert.equal(sha256(row.value), sha256(serialized), "Auxiliary data restore mismatch");
  }
  const sizes = await lab.db.prepare("SELECT MAX(LENGTH(body)) AS maxChunkBytes, COUNT(*) AS chunkCount FROM workspace_chunk").first();
  assert(sizes.maxChunkBytes <= Math.ceil(CHUNK_BYTES / 3) * 4);
  const report = {
    checkedAt: new Date().toISOString(),
    environment: "local workerd + emulated D1; no external network; database disposed after check",
    backupSha256: manifest.sha256,
    businessRecords: restored.length,
    tableCounts: manifest.counts,
    accountMappings: accounts.size,
    originalCanonicalSha256: sourceHash,
    restoredCanonicalSha256: restoredHash,
    exactBusinessDataMatch: true,
    ...sizes,
    excluded: backup.exclusions,
    authenticationMigrated: false,
  };
  await mkdir(new URL("../test-results/", import.meta.url), { recursive: true });
  await writeFile(new URL("../test-results/restore.json", import.meta.url), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
} finally {
  await lab?.mf.dispose();
}
