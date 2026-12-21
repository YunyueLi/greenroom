import { Buffer } from "node:buffer";

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const CHUNK_BYTES = 512 * 1024;
export const MAX_ACCOUNT_BYTES = 64 * 1024 * 1024;
export const MAX_DATABASE_CONTENT_BYTES = 256 * 1024 * 1024;
const MAX_SNAPSHOT_BYTES = 24 * 1024 * 1024;
const MAX_RECORDS = 500;
const KINDS = new Set(["profile", "job", "doc:chat", "doc:tailor", "doc:search"]);

export class InputError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export type RecordId = { kind: string; key: string };
type Head = RecordId & { revision: string; hash: string; updated_at: string | null; size_bytes: number };
type ChunkRow = RecordId & { part: number; body: string };

/** Complete, body-free manifest. Bodies are fetched individually at an exact
 * revision so a large workspace does not require one huge response. */
export async function manifestRecords(db: D1Database, userId: string) {
  const result = await db.prepare("SELECT kind,key,revision,hash,updated_at,size_bytes FROM workspace_record WHERE user_id=? ORDER BY kind,key LIMIT 10001").bind(userId).all<Head>();
  if (result.results.length > 10000) throw new InputError("Workspace record capacity exceeded", 413);
  return { version: 1, rows: result.results };
}

export async function readRecord(db: D1Database, userId: string, id: RecordId, revision: string) {
  recordId(id);
  const result = await db.batch<Head | ChunkRow>([
    db.prepare("SELECT kind,key,revision,hash,updated_at,size_bytes FROM workspace_record WHERE user_id=? AND kind=? AND key=? AND revision=?").bind(userId,id.kind,id.key,revision),
    db.prepare("SELECT c.kind,c.key,c.part,c.body FROM workspace_chunk c JOIN workspace_record r USING(user_id,kind,key) WHERE c.user_id=? AND c.kind=? AND c.key=? AND r.revision=? ORDER BY c.part").bind(userId,id.kind,id.key,revision),
  ]);
  const head = result[0].results[0];
  if (!head || !("revision" in head)) throw new InputError("Snapshot changed; reload manifest",409);
  const bytes = new Uint8Array(head.size_bytes);
  let offset=0,part=0;
  for(const chunk of result[1].results) {
    if (!("part" in chunk) || chunk.part!==part++) throw new Error("Incomplete document chunks");
    const decoded=Buffer.from(chunk.body,"base64");bytes.set(decoded,offset);offset+=decoded.length;
  }
  if(offset!==head.size_bytes || await fingerprint(bytes)!==head.hash) throw new Error("Document checksum mismatch");
  const {size_bytes,...row}=head;
  return {...row,data:JSON.parse(new TextDecoder("utf-8",{fatal:true,ignoreBOM:false}).decode(bytes))};
}

/** Stream one checked document at a time. A concurrent edit aborts the download
 * before the closing JSON delimiter, so a partial export cannot pass validation. */
export async function exportRecords(db: D1Database, userId: string) {
  const manifest = await manifestRecords(db,userId);
  const encoder = new TextEncoder();
  let index = 0;
  return new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(encoder.encode('{"version":1,"rows":[')); },
    async pull(controller) {
      try {
        if (index < manifest.rows.length) {
          const head = manifest.rows[index];
          const row = await readRecord(db,userId,head,head.revision);
          controller.enqueue(encoder.encode((index++ ? "," : "") + JSON.stringify(row)));
          return;
        }
        const latest = await manifestRecords(db,userId);
        if (JSON.stringify(latest) !== JSON.stringify(manifest)) throw new InputError("Workspace changed during export; retry",409);
        controller.enqueue(encoder.encode("]}")); controller.close();
      } catch (error) { controller.error(error); }
    },
  });
}

export function recordId(input: unknown): RecordId {
  if (!input || typeof input !== "object") throw new InputError("Invalid record");
  const { kind, key } = input as RecordId;
  if (!KINDS.has(kind) || typeof key !== "string" || key.length > 512 ||
      (kind === "profile" && key !== "")) throw new InputError("Invalid record identity");
  return { kind, key };
}

function canonicalValue(value: unknown, depth = 0): unknown {
  if (depth > 128) throw new InputError("Document nesting limit exceeded");
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map((item) => canonicalValue(item, depth + 1));
  if (!value || typeof value !== "object" ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new InputError("JSON data required");
  const sorted: Record<string, unknown> = Object.create(null);
  for (const key of Object.keys(value).sort()) {
    sorted[key] = canonicalValue((value as Record<string, unknown>)[key], depth + 1);
  }
  return sorted;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalValue(value));
}

async function fingerprint(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function putRecord(
  db: D1Database, userId: string, id: RecordId, data: unknown,
  expectedRevision: string | null, updatedAt: string | null = new Date().toISOString(),
) {
  recordId(id);
  const encoded = new TextEncoder().encode(canonicalJson(data));
  if (encoded.length > MAX_DOCUMENT_BYTES) throw new InputError("Document exceeds 10 MiB", 413);
  const hash = await fingerprint(encoded);
  const current = await db.prepare(
    "SELECT revision, hash, size_bytes FROM workspace_record WHERE user_id=? AND kind=? AND key=?",
  ).bind(userId, id.kind, id.key).first<{ revision: string; hash: string; size_bytes: number }>();
  if (current?.hash === hash) return { changed: false, revision: current.revision, hash, rowsWritten: 0 };
  if ((current?.revision ?? null) !== expectedRevision) throw new InputError("Newer content exists; pull before saving", 409);

  const revision = crypto.randomUUID();
  // Indexed counters and trigger updates share the CAS transaction. Capacity
  // enforcement must not scan every user document for every changed record.
  // Reserve storage atomically in the same metadata statement as the CAS.
  // The raw-content ceiling leaves room for base64 expansion, indexes and Auth
  // inside the Free plan's per-database capacity. No paid expansion is attempted.
  const capacity = "COALESCE((SELECT bytes FROM workspace_usage WHERE scope='account' AND owner=?),0) + ? <= ? AND (SELECT bytes FROM workspace_usage WHERE scope='global' AND owner='') + ? <= ?";
  const growth = encoded.length - (current?.size_bytes ?? 0);
  const capacityValues = [userId, growth, MAX_ACCOUNT_BYTES, growth, MAX_DATABASE_CONTENT_BYTES];
  // Every statement after the CAS checks the winning revision. A losing writer
  // cannot delete or insert another writer's chunks. D1 batch rolls back as one.
  const write = current
    ? db.prepare(`UPDATE workspace_record SET revision=?, hash=?, updated_at=?, size_bytes=? WHERE user_id=? AND kind=? AND key=? AND revision=? AND ${capacity}`)
      .bind(revision, hash, updatedAt, encoded.length, userId, id.kind, id.key, expectedRevision, ...capacityValues)
    : db.prepare(`INSERT INTO workspace_record(user_id,kind,key,revision,hash,updated_at,size_bytes) SELECT ?,?,?,?,?,?,? WHERE ${capacity} AND COALESCE((SELECT records FROM workspace_usage WHERE scope='account' AND owner=?),0) < 10000 ON CONFLICT(user_id,kind,key) DO NOTHING`)
      .bind(userId, id.kind, id.key, revision, hash, updatedAt, encoded.length, ...capacityValues, userId);
  const guard = "EXISTS(SELECT 1 FROM workspace_record WHERE user_id=? AND kind=? AND key=? AND revision=?)";
  const guardValues = [userId, id.kind, id.key, revision];
  const statements = [write, db.prepare(
    `DELETE FROM workspace_chunk WHERE user_id=? AND kind=? AND key=? AND ${guard}`,
  ).bind(userId, id.kind, id.key, ...guardValues)];
  for (let offset = 0, part = 0; offset < encoded.length; offset += CHUNK_BYTES, part++) {
    statements.push(db.prepare(
      `INSERT INTO workspace_chunk(user_id,kind,key,part,body) SELECT ?,?,?,?,? WHERE ${guard}`,
    ).bind(userId, id.kind, id.key, part, Buffer.from(encoded.subarray(offset, offset + CHUNK_BYTES)).toString("base64"), ...guardValues));
  }
  const results = await db.batch(statements);
  if (!results[0].meta.changes) {
    const latest = await db.prepare("SELECT revision FROM workspace_record WHERE user_id=? AND kind=? AND key=?").bind(userId,id.kind,id.key).first<{revision:string}>();
    if ((latest?.revision ?? null) === expectedRevision) throw new InputError("Free storage capacity reached; export and remove unused content",413);
    throw new InputError("Concurrent edit; pull before saving",409);
  }
  return { changed: true, revision, hash, rowsWritten: results.reduce((sum, row) => sum + row.meta.rows_written, 0) };
}

export async function deleteRecord(db: D1Database, userId: string, id: RecordId, expectedRevision: string) {
  const result = await db.prepare(
    "DELETE FROM workspace_record WHERE user_id=? AND kind=? AND key=? AND revision=?",
  ).bind(userId, id.kind, id.key, expectedRevision).run();
  if (!result.meta.changes) throw new InputError("Missing record or concurrent edit", 409);
  return { changed: true, rowsWritten: result.meta.rows_written };
}

function knownRows(input: unknown): string {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new InputError("Invalid sync manifest");
  const rows: [string, string, string][] = [];
  for (const [kind, keys] of Object.entries(input)) {
    if (!KINDS.has(kind) || !keys || typeof keys !== "object" || Array.isArray(keys)) throw new InputError("Invalid sync manifest");
    for (const [key, hash] of Object.entries(keys)) {
      recordId({ kind, key });
      if (typeof hash !== "string" || hash.length > 128) throw new InputError("Invalid sync fingerprint");
      rows.push([kind, key, hash]);
      if (rows.length > MAX_RECORDS) throw new InputError("Manifest exceeds workspace record limit", 413);
    }
  }
  return JSON.stringify(rows);
}

export async function pullRecords(db: D1Database, userId: string, known: unknown = {}) {
  const manifest = knownRows(known);
  // A single transaction prevents a manifest/body mismatch during a concurrent
  // edit. The size guard avoids materializing an unbounded snapshot in memory.
  const results = await db.batch<Head | ChunkRow>([
    db.prepare("SELECT kind,key,revision,hash,updated_at,size_bytes FROM workspace_record WHERE user_id=? ORDER BY kind,key LIMIT ?")
      .bind(userId, MAX_RECORDS + 1),
    db.prepare(`SELECT c.kind,c.key,c.part,c.body FROM workspace_chunk c
      JOIN workspace_record r USING(user_id,kind,key)
      WHERE c.user_id=?
      AND COALESCE((SELECT bytes FROM workspace_usage WHERE scope='account' AND owner=?),0)<=?
      AND COALESCE((SELECT records FROM workspace_usage WHERE scope='account' AND owner=?),0)<=?
      AND (r.kind,r.key,r.hash) NOT IN (
        SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]')
        FROM json_each(?))
      ORDER BY c.kind,c.key,c.part`)
      .bind(userId, userId, MAX_SNAPSHOT_BYTES, userId, MAX_RECORDS, manifest),
  ]);
  const heads = results[0].results.map((row) => {
    if (!("revision" in row)) throw new Error("Invalid record metadata");
    return row;
  });
  if (heads.length > MAX_RECORDS || heads.reduce((sum, row) => sum + row.size_bytes, 0) > MAX_SNAPSHOT_BYTES) {
    throw new InputError("Workspace exceeds snapshot limit; pagination required", 413);
  }
  const chunks = new Map<string, Uint8Array[]>();
  for (const row of results[1].results) {
    if (!("part" in row)) throw new Error("Invalid document chunk");
    const key = JSON.stringify([row.kind, row.key]);
    const parts = chunks.get(key) ?? [];
    if (row.part !== parts.length) throw new Error("Incomplete document chunks");
    parts.push(Buffer.from(row.body, "base64"));
    chunks.set(key, parts);
  }
  const knownSet = new Set(JSON.parse(manifest).map((row: [string, string, string]) => JSON.stringify(row)));
  const rows: (Omit<Head, "size_bytes"> & { data?: unknown })[] = [];
  for (const head of heads) {
    const { size_bytes, ...row } = head;
    const parts = chunks.get(JSON.stringify([row.kind, row.key]));
    if (!parts) {
      if (!knownSet.has(JSON.stringify([row.kind, row.key, row.hash]))) throw new Error("Document body missing");
      rows.push(row);
      continue;
    }
    const bytes = new Uint8Array(size_bytes);
    let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.length; }
    if (offset !== size_bytes) throw new Error("Document size mismatch");
    if (await fingerprint(bytes) !== row.hash) throw new Error("Document checksum mismatch");
    rows.push({ ...row, data: JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes)) });
  }
  return { version: 1, rows, usage: { rowsRead: results.reduce((sum, result) => sum + result.meta.rows_read, 0), rowsWritten: 0 } };
}
