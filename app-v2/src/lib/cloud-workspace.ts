import type { SnapshotRow } from "./sync-snapshot";
import { stringifyCloudJson } from "./cloud-json";

type Head = SnapshotRow & { revision: string; size_bytes: number };
type Identity = { kind: SnapshotRow["kind"]; key: string };
type Config = { url: string; token: string; owner: string; onProgress?: (completed: number, total: number) => void };
type Requester = (path: string, body?: unknown) => Promise<Response>;
export class CloudWorkspaceError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const key = (id: Identity) => JSON.stringify([id.kind, id.key]);
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  const result: Record<string, unknown> = Object.create(null);
  for (const key of Object.keys(value).sort()) result[key] = canonical((value as Record<string, unknown>)[key]);
  return result;
}

/** Server-confirmed revisions for one account. A switch invalidates all pending
 * responses before they can become the basis of a write for the next account. */
export class CloudWorkspace {
  private owner = "";
  private generation = 0;
  private heads = new Map<string, Head>();
  // Keep successfully read bodies across a failed paged pull, without letting
  // partial snapshots become writable revisions or leaking across accounts.
  private bodies = new Map<string, Head>();
  private bodyBytes = 0;
  reset(owner: string) {
    if (this.owner === owner) return;
    this.owner = owner; this.generation++; this.heads.clear(); this.bodies.clear(); this.bodyBytes = 0;
  }
  private request(config: Config): Requester {
    this.reset(config.owner);
    const generation = this.generation;
    return async (path, body) => {
      if (generation !== this.generation) throw new Error("登录账号已改变");
      const response = await fetch(`${config.url}/api/workspace/${path}`, {
        method: body === undefined ? "GET" : "POST", credentials: "include",
        headers: { Authorization: `Bearer ${config.token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(30_000),
      });
      if (generation !== this.generation) throw new Error("登录账号已改变");
      if (!response.ok) throw new CloudWorkspaceError(response.status, response.status === 409 ? "云端内容已更新，请重试同步" : [401,403].includes(response.status) ? "登录状态已失效" : response.status === 413 ? "云端保存空间已满，请先导出并整理资料" : "云端服务暂时不可用");
      return response;
    };
  }
  /** Health checks must never download user documents or update write revisions. */
  async check(config: Config) {
    const manifest = await (await this.request(config)("manifest")).json();
    this.validateManifest(manifest);
  }
  private validateManifest(value: { version: number; rows: Head[] }, requireSize = true) {
    if (value?.version !== 1 || !Array.isArray(value.rows)) throw new Error("云端目录不完整");
    const ids = new Set<string>();
    for (const head of value.rows) {
      if (!head || typeof head.kind !== "string" || typeof head.key !== "string" ||
          typeof head.revision !== "string" || !head.revision || typeof head.hash !== "string" || !head.hash ||
          (requireSize && (!Number.isSafeInteger(head.size_bytes) || head.size_bytes < 0)) ||
          ids.has(key(head))) throw new Error("云端目录无效");
      ids.add(key(head));
    }
  }
  private remember(row: Head) {
    const id = key(row), previous = this.bodies.get(id);
    if (previous) this.bodyBytes -= previous.size_bytes;
    this.bodies.delete(id);
    if (row.size_bytes > 8 * 1024 * 1024) return;
    this.bodies.set(id, row); this.bodyBytes += row.size_bytes;
    while (this.bodyBytes > 8 * 1024 * 1024) {
      const [oldId, old] = this.bodies.entries().next().value!;
      this.bodies.delete(oldId); this.bodyBytes -= old.size_bytes;
    }
  }
  async pull(config: Config, known: Record<string, Record<string, string>>) {
    const request = this.request(config);
    const generation = this.generation;
    let manifest = await (await request("manifest")).json() as { version: number; rows: Head[] };
    this.validateManifest(manifest);
    config.onProgress?.(0, manifest.rows.length);
    const changed = manifest.rows.filter(row => known[row.kind]?.[row.key] !== row.hash);
    if (!changed.length) {
      if (generation !== this.generation) throw new Error("登录账号已改变");
      this.heads = new Map(manifest.rows.map(row => [key(row), row]));
      config.onProgress?.(manifest.rows.length, manifest.rows.length);
      return manifest;
    }
    // A normal workspace fits in one atomic delta response. Do not serialize
    // dozens of network round trips before showing any cross-device updates.
    if (changed.length > 4 && manifest.rows.length <= 500 && manifest.rows.every(row => Number.isFinite(row.size_bytes) && row.size_bytes >= 0) &&
        manifest.rows.reduce((sum, row) => sum + row.size_bytes, 0) <= 4 * 1024 * 1024) {
      try {
        const snapshot = await (await request("pull", known)).json() as { version: number; rows: Head[] };
        // The atomic snapshot protocol omits size_bytes after reconstructing
        // its bodies. Only the metadata endpoint promises document sizes.
        this.validateManifest(snapshot, false);
        if (generation !== this.generation) throw new Error("登录账号已改变");
        this.heads = new Map(snapshot.rows.map(row => [key(row), row]));
        config.onProgress?.(snapshot.rows.length, snapshot.rows.length);
        return snapshot;
      } catch (error) {
        if (!(error instanceof CloudWorkspaceError) || error.status !== 413) throw error;
        // The account may have grown after the manifest read. Fetch its current
        // complete manifest before falling back to bounded individual reads.
        manifest = await (await request("manifest")).json();
        this.validateManifest(manifest);
      }
    }
    const rows: Head[] = [], next = new Map<string, Head>();
    for (const head of manifest.rows) {
      const cached = this.bodies.get(key(head));
      const row = known[head.kind]?.[head.key] === head.hash ? head : cached?.hash === head.hash
        ? { ...head, data: cached.data }
        : await (await request("read", { kind: head.kind, key: head.key, revision: head.revision })).json() as Head;
      if (generation !== this.generation) throw new Error("登录账号已改变");
      if (row.revision !== head.revision || row.hash !== head.hash || row.kind !== head.kind || row.key !== head.key) throw new Error("云端内容已更新，请重试同步");
      if (Object.hasOwn(row, "data")) this.remember({ ...row, size_bytes: head.size_bytes });
      rows.push(row); next.set(key(head), head);
      config.onProgress?.(rows.length, manifest.rows.length);
    }
    if (generation !== this.generation) throw new Error("登录账号已改变");
    this.heads = next;
    for (const [id, row] of this.bodies) if (!next.has(id)) {
      this.bodies.delete(id); this.bodyBytes -= row.size_bytes;
    }
    return { version: 1, rows };
  }
  async save(config: Config, id: Identity, data: unknown) {
    const request = this.request(config), previous = this.heads.get(key(id));
    const generation = this.generation;
    const clean = JSON.parse(stringifyCloudJson(data));
    const expectedHash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(canonical(clean)))))].map(byte => byte.toString(16).padStart(2, "0")).join("");
    const result = await (await request("save", { ...id, data: clean, expectedRevision: previous?.revision ?? null })).json() as { revision: string; hash: string; changed: boolean };
    if (generation !== this.generation) throw new Error("登录账号已改变");
    if (typeof result.revision !== "string" || !result.revision || typeof result.hash !== "string") throw new Error("保存结果尚未确认");
    if (result.hash !== expectedHash) throw new Error("保存内容校验失败");
    this.heads.set(key(id), { ...id, revision: result.revision, hash: result.hash, size_bytes: 0, updated_at: null });
    return result;
  }
  async delete(config: Config, id: Identity) {
    const request = this.request(config), previous = this.heads.get(key(id));
    const generation = this.generation;
    if (!previous) return;
    await request("delete", { ...id, expectedRevision: previous.revision });
    if (generation !== this.generation) throw new Error("登录账号已改变");
    this.heads.delete(key(id));
  }
  async clear(config: Config) {
    const request = this.request(config), generation = this.generation;
    const manifest = await (await request("manifest")).json() as { version: number; rows: Head[] };
    if (generation !== this.generation) throw new CloudWorkspaceError(401,"登录账号已改变");
    if (manifest.version !== 1 || !Array.isArray(manifest.rows)) throw new Error("云端目录不完整");
    this.heads = new Map(manifest.rows.map(head => [key(head),head]));
    for (const head of [...this.heads.values()]) await this.delete(config, head);
    const result = await (await request("manifest")).json();
    if (result.rows?.length !== 0) throw new Error("另一台设备写入了新资料，请重试删除");
  }
}
