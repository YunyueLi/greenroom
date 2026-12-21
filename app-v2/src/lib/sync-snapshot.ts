/** A cache of server-confirmed rows, never a cache of local edits. The complete
 * manifest detects deletions; content fingerprints also catch same-timestamp
 * edits from older clients. Only changed row bodies cross the network. */
export interface SnapshotRow {
  kind: "profile" | "job" | "doc:chat" | "doc:tailor" | "doc:search";
  key: string;
  updated_at: string | null;
  hash: string;
  data?: unknown;
}
export class SyncSnapshot {
  private rows = new Map<string, SnapshotRow>();

  known(): Record<string, Record<string, string>> {
    const known: Record<string, Record<string, string>> = Object.create(null);
    for (const row of this.rows.values()) {
      known[row.kind] ??= Object.create(null);
      known[row.kind][row.key] = row.hash;
    }
    return known;
  }

  accept(input: unknown): SnapshotRow[] {
    if (!input || typeof input !== "object") throw new Error("Invalid sync snapshot");
    const snapshot = input as { version?: unknown; rows?: unknown };
    if (snapshot.version !== 1 || !Array.isArray(snapshot.rows)) throw new Error("Invalid sync snapshot");
    const next = new Map<string, SnapshotRow>();
    for (const value of snapshot.rows) {
      const row = value as SnapshotRow;
      if (!row || !["profile", "job", "doc:chat", "doc:tailor", "doc:search"].includes(row.kind)
        || typeof row.key !== "string" || typeof row.hash !== "string" || !row.hash
        || !(row.updated_at === null || typeof row.updated_at === "string")
        || (row.kind === "profile" && row.key !== "")) throw new Error("Invalid sync row");
      const id = JSON.stringify([row.kind, row.key]);
      if (next.has(id)) throw new Error("Duplicate sync row");
      const cached = this.rows.get(id);
      const hasBody = Object.prototype.hasOwnProperty.call(row, "data");
      if (!hasBody && (!cached || cached.hash !== row.hash)) throw new Error("Missing sync row body");
      next.set(id, { ...row, data: hasBody ? row.data : cached!.data });
    }
    // Neither callers nor merge/normalization may mutate our confirmed snapshot.
    const result = structuredClone([...next.values()]);
    this.rows = new Map([...next].map(([id, row]) => [id, structuredClone(row)]));
    return result;
  }
}
