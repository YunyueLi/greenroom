import type { Attachment } from "./attach";
import type { ChatMsg } from "../data/chat";

/*
 * 图片原件不能进入云端对话存档，但补额、刷新与失败重试又必须继续使用同一份附件。
 * 这里把原件按 turnId 仅保存在本机 IndexedDB；聊天同步仍只携带缩略图和文件名。
 * 内存副本让当前页面即使遇到浏览器存储故障也能继续，IndexedDB 才负责刷新恢复。
 */
const DB_NAME = "greenroom-private-attachments";
const STORE_NAME = "turns";
const DB_VERSION = 1;
const KEEP_TURNS = 120;

interface VaultRow {
  turnId: string;
  savedAt: string;
  files: Attachment[];
  reads: Record<string, string>;
}

const memory = new Map<string, VaultRow>();

function cloneFiles(files: Attachment[]): Attachment[] {
  return files.map((file) => ({ ...file }));
}

function openVault(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "turnId" });
        store.createIndex("savedAt", "savedAt");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T | null> {
  return new Promise((resolve) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

async function readRow(turnId: string): Promise<VaultRow | null> {
  const cached = memory.get(turnId);
  if (cached) return { ...cached, files: cloneFiles(cached.files), reads: { ...cached.reads } };
  const db = await openVault();
  if (!db) return null;
  try {
    const row = await requestResult(db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(turnId));
    if (!row || typeof row !== "object") return null;
    const value = row as VaultRow;
    if (value.turnId !== turnId || !Array.isArray(value.files)) return null;
    const normalized = { ...value, files: cloneFiles(value.files), reads: { ...(value.reads ?? {}) } };
    memory.set(turnId, normalized);
    return normalized;
  } finally {
    db.close();
  }
}

async function writeRow(row: VaultRow): Promise<boolean> {
  memory.set(row.turnId, { ...row, files: cloneFiles(row.files), reads: { ...row.reads } });
  const db = await openVault();
  if (!db) return false;
  try {
    const stored = await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(row);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
    if (!stored) return false;
    const all = await requestResult(db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAll());
    if (Array.isArray(all) && all.length > KEEP_TURNS) {
      const stale = (all as VaultRow[])
        .sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))
        .slice(KEEP_TURNS)
        .map((item) => item.turnId);
      if (stale.length) {
        await new Promise<void>((resolve) => {
          const tx = db.transaction(STORE_NAME, "readwrite");
          for (const id of stale) tx.objectStore(STORE_NAME).delete(id);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        });
        for (const id of stale) memory.delete(id);
      }
    }
    return true;
  } finally {
    db.close();
  }
}

/** 保存这一轮的完整附件。返回 false 表示只有当前页面内存副本，刷新恢复不可保证。 */
export async function saveTurnAttachments(turnId: string, files: Attachment[]): Promise<boolean> {
  if (!files.length) return true;
  return writeRow({ turnId, savedAt: new Date().toISOString(), files: cloneFiles(files), reads: {} });
}

/** OCR 完成后立即保存完整识别结果，避免刷新重试重复读图或丢失上下文。 */
export async function saveTurnAttachmentRead(turnId: string, name: string, text: string): Promise<boolean> {
  const current = await readRow(turnId);
  if (!current) return false;
  return writeRow({
    ...current,
    savedAt: new Date().toISOString(),
    reads: { ...current.reads, [name]: text },
  });
}

export async function loadTurnAttachmentReads(turnId: string): Promise<Record<string, string>> {
  return { ...((await readRow(turnId))?.reads ?? {}) };
}

/**
 * 本机原件优先；没有原件时只恢复云端允许持久化的完整文本。缩略图不能冒充原图，
 * 因此不会被提升为可执行图片附件。
 */
export async function recoverTurnAttachments(turnId: string, files: ChatMsg["files"]): Promise<Attachment[]> {
  const local = await readRow(turnId);
  if (local?.files.length) return cloneFiles(local.files);
  return (files ?? []).flatMap((file) => {
    if (typeof file === "string" || file.text == null) return [];
    return [{ name: file.name, text: file.text, ...(file.thumbnail ? { preview: file.thumbnail } : {}) }];
  });
}

export async function removeTurnAttachments(turnIds: string[]): Promise<void> {
  const ids = [...new Set(turnIds.filter(Boolean))];
  for (const id of ids) memory.delete(id);
  if (!ids.length) return;
  const db = await openVault();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      for (const id of ids) tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } finally {
    db.close();
  }
}

export async function clearAttachmentVault(): Promise<void> {
  memory.clear();
  const db = await openVault();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } finally {
    db.close();
  }
}
