import { writeAccountCache } from "./local-owner";
/* 站点适配以数据表按需下载，执行代码始终随应用和浏览器扩展发布。
   数据存 IndexedDB，启用清单通过 account-prefs 同步；账户切换由 local-owner 清理。 */

import { MODULE_DB, MODULE_ON_KEY } from "./local-owner";

/* ---- 清单 ------------------------------------------------------------------ */

export type ModuleKind = "site-adapter" | "board-index" | "mail-rules";

export interface ModuleManifest {
  name: string;
  version: string;
  kind: ModuleKind;
  /** 前置条件。现在只有一条：浏览器助手的版本下限，写成 ">=0.2.0" */
  requires?: { extension?: string };
  /** 这份适配管哪些域名。执行器据此判断当前页该用哪一份 */
  matches?: string[];
  /** 给人看的那一半。和上面的机器字段分开，照 codex 的两分法 */
  interface: {
    displayName: string;
    shortDescription: string;
    /** 界面按它分区。用中文，直接显示 */
    category: string;
    /** 里面到底有几条规则。模块是数据，说清有多少才不像空壳 */
    contains?: Record<string, number>;
    /** 覆盖面。数据模块的价值在覆盖多少，不在功能多少 */
    coverage?: string;
    /** 最后一次在真实站点上实测通过的日期（ISO 的年月日）。
        站点适配会腐坏，这个日期要露在界面上 */
    verifiedAt?: string;
  };
}

export interface ModuleIndex {
  v: number;
  builtAt: string;
  modules: ModuleManifest[];
}

/* ---- 本机存放 --------------------------------------------------------------
   表存 IndexedDB：localStorage 已经被工作台那个大对象占着，而且它整份跟着账号同步，
   不该再往里塞几百 KB 的适配数据——那些数据从站上重下一份就有，不值得占同步带宽。
   「启用了哪几个」倒是该跟着账号走，所以那一份仍然写在 localStorage 里，
   由 lib/account-prefs.ts 一并同步。 */

/* 库名与启用清单的键名定在 lib/local-owner.ts：换账号时要清掉它们，而清理那一侧
   不能从这里引（会把这一整块拉进入口包，见那边的注释）。 */
const DB = MODULE_DB;
const STORE = "data";
const ON_KEY = MODULE_ON_KEY;

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE);
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error ?? new Error("打不开本机存储"));
  });
}

interface Stored {
  version: string;
  at: string;
  data: unknown;
}

async function put(name: string, v: Stored): Promise<void> {
  const db = await open();
  await new Promise<void>((res, rej) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(v, name);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error ?? new Error("写不进本机存储"));
  });
  db.close();
}

async function get(name: string): Promise<Stored | null> {
  const db = await open();
  const out = await new Promise<Stored | null>((res, rej) => {
    const tx = db.transaction(STORE, "readonly");
    const q = tx.objectStore(STORE).get(name);
    q.onsuccess = () => res((q.result as Stored) ?? null);
    q.onerror = () => rej(q.error ?? new Error("读不到本机存储"));
  });
  db.close();
  return out;
}

async function drop(name: string): Promise<void> {
  const db = await open();
  await new Promise<void>((res) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(name);
    tx.oncomplete = () => res();
    tx.onerror = () => res();
  });
  db.close();
}

/* ---- 启用了哪几个 ----------------------------------------------------------- */

function readOn(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(ON_KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeOn(names: string[]) {
  try {
    writeAccountCache(ON_KEY, JSON.stringify([...new Set(names)].sort()));
  } catch {
    /* 隐私模式下存不住。这一轮照常能用，下次进来要重开一次 */
  }
}

/* ---- 索引 ------------------------------------------------------------------ */

let indexOnce: Promise<ModuleIndex> | null = null;

/** 站上那份索引。一次会话取一次就够——它是随发布出去的，不会中途变 */
export function moduleIndex(): Promise<ModuleIndex> {
  if (!indexOnce) {
    indexOnce = fetch("/modules/index.json", { cache: "no-cache" })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<ModuleIndex>;
      })
      .catch((e) => {
        indexOnce = null; // 失败不留缓存，界面上的重试才有意义
        throw e;
      });
  }
  return indexOnce;
}

/* ---- 按需启用 ------------------------------------------------------------- */

const working = new Set<string>();

async function fetchData(m: ModuleManifest): Promise<unknown> {
  const r = await fetch(`/modules/${m.name}-${m.version}.json`, { cache: "force-cache" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/**
 * 把一个模块的表下到本机并记上启用。
 *
 * 失败要回到干净状态——下了一半的表留在本机、开关却打开了，是最难查的那种毛病：
 * 界面说已启用，执行器拿到半份数据，报的错跟模块八竿子打不着。
 */
async function enableModule(name: string): Promise<void> {
  if (working.has(name)) return;
  working.add(name);
  try {
    const idx = await moduleIndex();
    const m = idx.modules.find((x) => x.name === name);
    if (!m) throw new Error("索引里没有这个模块");
    const data = await fetchData(m);
    await put(name, { version: m.version, at: new Date().toISOString(), data });
    writeOn([...readOn(), name]);
  } catch (e) {
    await drop(name).catch(() => {});
    writeOn(readOn().filter((x) => x !== name));
    throw e;
  } finally {
    working.delete(name);
  }
}

/** 执行器取表用这个。没启用或者本机没有就回 null，调用方自己决定怎么说 */
export async function moduleData<T = unknown>(name: string): Promise<T | null> {
  if (!readOn().includes(name)) return null;
  const s = await get(name).catch(() => null);
  return (s?.data as T) ?? null;
}

/**
 * 要用的时候自己装上，不问。
 *
 * 投简历是这个产品默认就该有的能力，不是他要去设置里打开的开关——用户的原话是
 * 「这个能力根本不要封装为连接器，这是默认需要有的」。而一份适配就是几 KB 的一张表，
 * 为它弹一次「要不要启用」纯属给流程加一道门。所以：用到哪份就装哪份，装完接着走。
 *
 * 装不上（断网、索引取不到）就回 false，调用方照常报它自己那套原因，不在这里编话。
 */
export async function ensureModule(name: string): Promise<boolean> {
  if (readOn().includes(name)) return true;
  try {
    await enableModule(name);
    return true;
  } catch {
    return false;
  }
}
