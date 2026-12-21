import { writeAccountCache, isLocalCacheCurrent } from "./local-owner";

/**
 * Account-scoped UI preference sync.
 *
 * Syncs opaque localStorage preference values as a single timestamped bundle
 * across devices so individual screens retain ownership of their own schemas.
 */

/** Account-scoped storage keys synced across devices (device-only keys like session tokens and panel widths are excluded). */
const SYNCED_KEYS = [
  "gr_assistant_memory",
  /* 外观与自己的头像：主题、纸面色温、头像风格、meAvatar/mePhoto/meSeed、
     执行过程与流式开关。mePhoto 是 data URI，但 avatar-file.ts 里硬封顶 24 KB，
     塞在这一包里不会把同步拖垮。 */
  "gr_prefs",
  /** 界面语言。中英文这件事跟人走，不跟机器走 */
  "gr_lang",
  /** 自定义快捷键 */
  "gr_keys",
  /** 管线表格：排序、分组、列序、列宽、隐藏列、筛选条件 */
  "gr_pipe_table",
  /** 他存下来并起了名的表格视图——起了名的东西就是他的东西 */
  "gr_pipe_views",
  /** 简历工作室默认看哪一面 */
  "gr_studio_view",
  /** 找岗位那屏的语种档。「我要看英文岗」是求职取向，不是机器属性 */
  "gr_disc_lang",
  /** 岗位地图上次看的行业 */
  "gr_atlas_ind2",
  /** 简历编辑器里哪几段展开着 */
  "gr_editor_open",
  /** 练了几场、上一场多少分。练习准备屏上那句「上一场 78 分」靠它 */
  "gr_mock_runs",
  "gr_mock_last",
  /** 实战助手：手动出词还是静音自动出词 */
  "gr_lv_mode",
  /** 实战助手浮窗的两栏比例 */
  "gr_pip_split",
  /** 自己发出去过哪些简历分享链接（链接本体在服务端，这份只是为了不联网也能列） */
  "gr_resume_share",
  /** 浏览器助手启用了哪几个站点适配。lib/modules.ts 的文件头一直写着「由这里一并
      同步」，而它从来没进过这张表——换台设备登录，启用过的适配一个都不在。 */
  "gr_modules_on",
] as const;

/** 这一包最后一次被改的时间（ISO）。没有 = 这台从没经手过，让位给云端 */
const AT_KEY = "gr_prefs_at";
/** 上次看到的样子，用来判断「自那以后有没有被改过」 */
const SEEN_KEY = "gr_prefs_seen";

export interface AccountPrefs {
  /** 键就是本机那个 localStorage 键，值原样搬 */
  keys: Record<string, string>;
  /** ISO。没有就是来路不明，比不过任何有戳的那一份 */
  at?: string;
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, v: string): void {
  try {
    writeAccountCache(key, v);
  } catch {
    /* 配额满或无痕模式禁写：这一台这一轮照常用，只是记不住 */
  }
}
function remove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* 无痕/配额异常：这一轮内存里已经不认它了，够了 */
  }
}

function snapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of SYNCED_KEYS) {
    const v = read(k);
    if (v !== null) out[k] = v;
  }
  return out;
}

/**
 * 取这台的那一包，顺便认领「自上次以来被改过」并补上时间戳。
 *
 * 有副作用（会写 gr_prefs_seen / gr_prefs_at），所以只该由同步层调。要纯粹地比较
 * 两包，用下面的 mergeAccountPrefs。
 */
export function takeAccountPrefs(): AccountPrefs {
  if (!isLocalCacheCurrent()) return { keys: {} };
  const keys = snapshot();
  const now = JSON.stringify(keys);
  const seen = read(SEEN_KEY);
  if (seen === null) {
    // 这台第一次走到这儿。记下长什么样，但不给戳——见文件头
    write(SEEN_KEY, now);
    return { keys };
  }
  if (seen !== now) {
    const at = new Date().toISOString();
    write(SEEN_KEY, now);
    write(AT_KEY, at);
    return { keys, at };
  }
  return { keys, at: read(AT_KEY) ?? undefined };
}

/** 云端那一包读出来的东西不能假定合法：不是这个形状就当没有。 */
export function saneAccountPrefs(x: unknown): AccountPrefs | null {
  if (!x || typeof x !== "object") return null;
  const p = x as Partial<AccountPrefs>;
  if (!p.keys || typeof p.keys !== "object") return null;
  const keys: Record<string, string> = {};
  for (const k of SYNCED_KEYS) {
    const v = (p.keys as Record<string, unknown>)[k];
    if (typeof v === "string") keys[k] = v;
  }
  return { keys, ...(typeof p.at === "string" ? { at: p.at } : {}) };
}

const ms = (s?: string) => {
  const t = s ? Date.parse(s) : NaN;
  return Number.isFinite(t) ? t : -1;
};

/**
 * 两包比一个时间戳，新的赢，整包一起赢——不逐字段挑。
 *
 * 逐字段挑在这儿没有意义：主题和纸面色温是一起看的，头像风格和种子是一起看的，
 * 拆开合并合出来的是两台设备都没选过的第三种样子。
 */
export function mergeAccountPrefs(
  local: AccountPrefs,
  remote: AccountPrefs | null
): { prefs: AccountPrefs; take: "local" | "remote" } {
  const selected = !remote || (local.at && (!remote.at || ms(local.at) >= ms(remote.at)))
    ? { prefs: local, take: "local" as const }
    : { prefs: remote, take: "remote" as const };
  // Memory has its own edit clock: changing theme on an old device must not restore deleted memory.
  const memory = [local.keys[ASSISTANT_MEMORY_KEY], remote?.keys[ASSISTANT_MEMORY_KEY]]
    .filter((value): value is string => !!value && !!parseSavedMemory(value))
    .sort((a, b) => ms(parseSavedMemory(b)!.at) - ms(parseSavedMemory(a)!.at) || b.localeCompare(a))[0];
  return { ...selected, prefs: { ...selected.prefs, keys: {
    ...selected.prefs.keys, ...(memory ? { [ASSISTANT_MEMORY_KEY]: memory } : {}),
  } } };
}

/**
 * 把云端赢的那一包落到本机。
 *
 * 只写云端记过的键，云端没有的键留着不动：整包比时间是为了定「谁挑的算数」，
 * 不是为了把对方压根没记过的东西清空——那是拿「没记录」当「他选了空」。
 */
export function applyAccountPrefs(p: AccountPrefs): boolean {
  if (!isLocalCacheCurrent()) return false;
  let changed = false;
  for (const [k, v] of Object.entries(p.keys)) {
    if (!(SYNCED_KEYS as readonly string[]).includes(k)) continue;
    if (read(k) === v) continue;
    write(k, v);
    changed = true;
  }
  // 认下云端那个戳，否则下一次 take 会以为「本地又改了」，把刚拉下来的原样推回去
  write(SEEN_KEY, JSON.stringify(snapshot()));
  if (p.at) write(AT_KEY, p.at);
  if (changed) notify();
  return changed;
}

/* ---- 变更广播 ---------------------------------------------------------------
   同步层写完 localStorage，界面不会自己知道。壳层那两处（外观、语言）挂在这儿，
   拉下来立刻就变；各屏自己的视图设置在下次进那一屏时读到，不再单独通知——那几屏
   一进一出就重读，为它们各铺一条订阅不值当。 */

const listeners = new Set<() => void>();
function notify() {
  listeners.forEach((f) => f());
}
export function onAccountPrefsChange(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** 他刚在这台上改了外观或语言：叫一声让自动同步早点开工。 */
export function touchAccountPrefs(): void {
  notify();
}

/**
 * 退出登录时把这个人在本机留下的那一包全抹掉：头像、语言、各屏视图、练习分数、
 * 简历分享记录这些「跟着账号走的」东西，连同判断改没改过的两个记号一起清。
 * 机器/屏幕相关的键（侧栏开合与宽度、选中的录音设备）不在 SYNCED_KEYS 上，不动。
 * 清完叫一声，壳层订阅这条的地方（外观、头像）当场回到默认，不必等刷新。
 */
export function clearAccountPrefs(): void {
  if (!isLocalCacheCurrent()) return;
  for (const k of SYNCED_KEYS) remove(k);
  remove(AT_KEY);
  remove(SEEN_KEY);
  notify();
}

const RESUME_DRAFT_PREFIX = "gr_resume_studio_draft_v1";

/**
 * 清除本机缓存的简历工作室草稿（含账号分域键与旧全局键），防止退出登录或切换账号后
 * 上一位用户未提交的简历正文残留在同一台浏览器的本地存储中。
 */
export function clearResumeStudioDrafts(): void {
  if (!isLocalCacheCurrent()) return;
  remove(RESUME_DRAFT_PREFIX);
  try {
    const keys: string[] = [];
    if (typeof localStorage.length === "number" && typeof localStorage.key === "function") {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k === RESUME_DRAFT_PREFIX || k.startsWith(`${RESUME_DRAFT_PREFIX}:`))) keys.push(k);
      }
    }
    for (const k of keys) localStorage.removeItem(k);
  } catch {
    /* 无痕或受限存储环境忽略 */
  }
}

/** User-edited memory uses the existing preference document and account cleanup. */
export const ASSISTANT_MEMORY_KEY = "gr_assistant_memory";
export const MEMORY_CHARS = 6_000;
interface SavedMemory { text: string; at: string }
function parseSavedMemory(raw: string | null): SavedMemory | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value.text === "string" && value.text.length <= MEMORY_CHARS
      && typeof value.at === "string" && ms(value.at) >= 0 ? { text: value.text, at: value.at } : null;
  } catch { return null; }
}
export function readSavedMemory(): string {
  return parseSavedMemory(read(ASSISTANT_MEMORY_KEY))?.text ?? "";
}
export function writeSavedMemory(before: string, after: string): void {
  if (!isLocalCacheCurrent()) throw new Error("Account changed; reload before editing");
  if (after.length > MEMORY_CHARS) throw new Error("Memory is too long");
  const previous = parseSavedMemory(read(ASSISTANT_MEMORY_KEY));
  if ((previous?.text ?? "") !== before) throw new Error("Memory changed; read it again before editing");
  takeAccountPrefs();
  const at = new Date(Math.max(Date.now(), ms(previous?.at) + 1)).toISOString();
  // Unlike cosmetic settings, a failed memory save must be reported to the user.
  writeAccountCache(ASSISTANT_MEMORY_KEY, JSON.stringify({ text: after.trim(), at }));
  takeAccountPrefs();
  notify();
}
