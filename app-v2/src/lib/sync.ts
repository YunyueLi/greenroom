import { fnv1aBase36 } from "./hash";
import { mergeStoryImports } from "./story-reconcile";
import type { StoryImportDraft } from "../data/types";
/**
 * Cross-device cloud workspace sync (`CloudWorkspace` / `/api/workspace/*`).
 *
 * Stores workspace state across three record groups:
 * - `profile`: experiences, resumes, bullet decisions, and account preferences.
 * - `job`: one row per opportunity slug.
 * - `doc:*`: one row per chat thread, tailored resume, or job-search snapshot.
 *
 * Merge invariants: pristine local state adopts remote verbatim; deletions use
 * tombstones (`removed`); sync aborts immediately if `local-owner` changes mid-flight.
 */

import { useSyncExternalStore } from "react";
import { isEmbedded } from "./embed";
import { getCloud, freshToken, getSession, subscribe as subscribeAuth } from "./auth";
import { SyncSnapshot } from "./sync-snapshot";
import { CloudWorkspace, CloudWorkspaceError } from "./cloud-workspace";
import {
  getWorkspace,
  replaceWorkspace,
  markSynced,
  subscribe as subscribeStore,
  getUserVersion,
  SCHEMA_VERSION,
  JOB_SEARCH_RESULT_CONTRACT_VERSION,
  TAILOR_MARK,
  tailorRemovalMark,
  STORY_MARK,
  RESUME_VERSION_MARK,
  RESUME_SET_MARK,
  normalizeResumeVersion,
  compareResumeVersions,
  normalizeResumeState,
  normalizeResumePresentationState,
  durableOpportunity,
  settleInterruptedOpportunity,
  type Workspace,
  type BulletState,
  type TailoredDoc,
} from "../data/store";
import { capVersions } from "../data/store";
import type { ResumeVersion, ResumeTranslation, ResumeSet } from "../data/store";
import {
  getChat,
  replaceThreads,
  subscribe as subscribeChat,
  getVersion as getChatVersion,
  settleInterruptedThread,
  threadHasLiveState,
  mergeChatThreads,
  type ChatThread,
  type ChatState,
} from "../data/chat";
import { clearRemoteOperationContent } from "./gen";
import { markHydrated, ownsLocalCache } from "./local-owner";
import { sameCloudJson, stringifyCloudJson } from "./cloud-json";
import {
  takeAccountPrefs,
  saneAccountPrefs,
  mergeAccountPrefs,
  applyAccountPrefs,
  onAccountPrefsChange,
  type AccountPrefs,
} from "./account-prefs";
import type { Opportunity, Story, SheetStyle, ResumeAvatar, ResumeLanguage } from "../data/types";

/* ---- 状态 ------------------------------------------------------------------ */

export type SyncState = "off" | "idle" | "syncing" | "ok" | "error";
/** 界面按原因分别说话：没建表和网络不通是完全不同的处置 */
export type SyncFailure = "no-tables" | "no-session" | "offline" | "server" | "capacity";

export interface SyncStatus {
  state: SyncState;
  phase?: "pull" | "push";
  completed?: number;
  total?: number;
  at?: string;
  failure?: SyncFailure;
  detail?: string;
  /** 上一次同步动了多少条，报给用户看 */
  pushed?: number;
  pulled?: number;
  /**
   * gr_docs 那张表还没建：机会和简历照常同步，对话、定制简历、找岗位结果没接上。
   * 分开报是因为这两件的处置完全不同——整个同步坏了要让人别再往里填东西，
   * 少一张表只是我们这头还差一步，人该知道哪些东西暂时不会跟着走。
   */
  docs?: "missing";
}

let status: SyncStatus = { state: "off" };
const listeners = new Set<() => void>();
let statusVersion = 0;

function setStatus(s: SyncStatus) {
  status = s;
  statusVersion++;
  listeners.forEach((f) => f());
}

export function getSyncStatus(): SyncStatus {
  return status;
}
export function useSyncStatus(): SyncStatus {
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => statusVersion,
    () => statusVersion
  );
  return status;
}

export class SyncError extends Error {
  constructor(public kind: SyncFailure, message: string) {
    super(message);
  }
}

/* ---- 表访问 ---------------------------------------------------------------- */

interface JobRow {
  slug: string;
  data: Opportunity;
  updated_at?: string;
}
interface ProfileData {
  storyImports?: StoryImportDraft[];
  v: number;
  stories: Story[];
  bullets: Record<string, BulletState>;
  removed: Record<string, string>;
  /* 下面这几样原来不在云上，换台设备登录就得从头贴一遍简历、重填一次密钥。
     它们和经历一样是账号级的东西，没有天然主键，所以同样整包塞在这一行里。
     取舍规则：本地有就以本地为准，本地空着才用云端的——正在编辑的那台不该被
     另一台的旧版盖掉。简历版本按时间戳合并去重，两台各改各的都留得住。 */
  /** v2 兼容输入；v3 读取后只迁移进 resumeSets，不再写回。 */
  resumeText?: string;
  resumeUpdatedAt?: string;
  resumeLanguage?: ResumeLanguage;
  resumeVersions?: ResumeVersion[];
  /**
   * v3 的正文唯一事实源：一条 base，加若干独立 custom 副本。每条带 revision，
   * 两台从同一版同时编辑时保留冲突副本，不再用“最后时间赢”静默吞稿。
   *
   * `activeSetId` 有意**不上云**：当前在用哪一份，是这台设备此刻的视角。若随同步
   * 一起走，他在笔记本上切换方向，台式机上正打开的那份正文会当场被换掉——那会把
   * 「两台机器上各看一份」这件正常的事变成数据事故。
   */
  resumeSets?: ResumeSet[];
  resumeTranslations?: Record<string, ResumeTranslation>;
  /** 排版稿的版式档位，键是版本 */
  sheetStyles?: Record<string, SheetStyle>;
  /** 简历照片。已经缩到 300 像素的 WebP，见 lib/avatar-file.ts */
  avatar?: ResumeAvatar;
  /** 照片最后一次上传或删除的时间；照片缺失且有时间戳表示明确删除。 */
  avatarUpdatedAt?: string;
  /** 各版本藏起来的条目指纹 */
  hiddenEntries?: Record<string, string[]>;
  /** 各版本由用户关闭的院校事实标签（稳定 schoolId） */
  hiddenSchoolTags?: Record<string, string[]>;
  /** 显示名和头衔 */
  profile?: { name?: string; title?: string };
  /** 老版本云端可能仍有的 BYOK 配置；只为兼容旧行形状，绝不落到本机或再次上传 */
  backend?: unknown;
  /**
   * 账号级偏好整包：外观、他自己的头像、界面语言、各屏调出来的视图设置。
   * 整包带一个时间戳，新的赢——为什么不能沿用上面那套「当前设备有值就优先」，
   * 见 lib/account-prefs.ts 的文件头。
   */
  prefs?: AccountPrefs;
  /** 处理过的邮件 id。不带的话，这台确认过的邮件换台设备又被从头问一遍 */
  mailSeen?: Record<string, true>;
  /** 已读通知 id。不带的话，这台清完的小红点那台全是新的 */
  notifRead?: Record<string, true>;
  /** 删掉的对话线程：id → 删除时间。对话本体在 gr_docs，记号跟着这一行走 */
  chatRemoved?: Record<string, string>;
}

/**
 * PostgREST 返回的是 PostgreSQL jsonb 真正落库后的值，而请求体在发出前会经过
 * stringifyCloudJson：NUL 会被移除、不成对代理项会被替换、对象键顺序也可能改变。
 * 因此云端回执必须在同一条 JSON 边界上做语义比较，不能再对 resumeText 等字段做
 * 原始字符串比较；否则写入已经 200 成功，客户端仍会永久显示“同步待重试”。
 */
export function profileWriteConfirmed(written: unknown, expected: unknown): boolean {
  return !!written && sameCloudJson(written, expected);
}

/**
 * gr_docs 的一行。大件各自成行，只在自己变了的时候才推。
 *   chat   key = 线程 id，data = 一整条对话
 *   tailor key = 机会 id，data = 为那条机会改写出来的那版简历
 *   search key 固定是 last，data = 上一轮找岗位的搜索词与结果
 */
type DocKind = "chat" | "tailor" | "search";
interface DocRow {
  kind: DocKind;
  key: string;
  data: unknown;
  updated_at?: string;
}
/** 上一轮找岗位的结果，形状见 store.ts 的 Workspace["jobSearch"] */
type JobSearch = NonNullable<Workspace["jobSearch"]>;
const SEARCH_KEY = "last";

export interface RemoteState {
  jobs: JobRow[];
  profile: ProfileData | null;
  /** CAS 写入必须同时知道“有没有这一行”和拉取时精确的版本时间。 */
  profileExists?: boolean;
  profileUpdatedAt?: string | null;
  /** null = gr_docs 这张表还没建。这不是故障，是我们那头还差一步 */
  docs: DocRow[] | null;
}

// Account transitions invalidate both the confirmed cache and in-flight reads.
let snapshotOwner = getSession()?.user_id ?? "";
let snapshotGeneration = 0;
let snapshot = new SyncSnapshot();
const cloudWorkspace = new CloudWorkspace();
async function cloudConfig() {
  const cloud = getCloud(), owner = getSession()?.user_id;
  const token = await freshToken();
  if (!cloud || !owner || !token || getSession()?.user_id !== owner) throw new SyncError("no-session", "登录状态已失效");
  return { url: cloud.url, owner, token };
}
subscribeAuth(() => {
  const owner = getSession()?.user_id ?? "";
  if (owner === snapshotOwner) return;
  snapshotOwner = owner;
  snapshotGeneration++;
  snapshot = new SyncSnapshot();
  cloudWorkspace.reset(owner);
});

async function pull(): Promise<RemoteState> {
  const generation = snapshotGeneration;
  const payload: unknown = await cloudWorkspace.pull({
    ...await cloudConfig(),
    onProgress: (completed, total) => {
      if (generation === snapshotGeneration) setStatus({ ...status, state: "syncing", phase: "pull", completed, total });
    },
  }, snapshot.known());
  if (generation !== snapshotGeneration) throw new SyncError("no-session", "登录账号已改变");
  const rows = snapshot.accept(payload);
  const profile = rows.find((row) => row.kind === "profile");
  return {
    jobs: rows.filter((row) => row.kind === "job").map((row) => ({
      slug: row.key, data: row.data as Opportunity, updated_at: row.updated_at ?? undefined,
    })),
    profile: profile?.data as ProfileData ?? null,
    profileExists: !!profile,
    profileUpdatedAt: profile?.updated_at ?? null,
    docs: rows.filter((row) => row.kind.startsWith("doc:")).map((row) => ({
      kind: row.kind.slice(4) as DocKind, key: row.key, data: row.data, updated_at: row.updated_at ?? undefined,
    })),
  };
}

/* ---- 合并 ------------------------------------------------------------------ */

/** 没有 updatedAt 的是示例道具，按最早算，永远让位给真实改动。 */
function stamp(o?: Opportunity): number {
  const t = o?.updatedAt ? Date.parse(o.updatedAt) : NaN;
  return Number.isFinite(t) ? t : 0;
}

/** ISO 时间转毫秒；读不出来按最早算 */
function ms(s?: string): number {
  const t = s ? Date.parse(s) : NaN;
  return Number.isFinite(t) ? t : 0;
}

/** 收掉云端旧运行态，但保留这行原本的修改时间参与冲突判定。 */
function settleRemoteOpportunity(r: JobRow): Opportunity {
  const base = r.data.id ? r.data : { ...r.data, id: r.slug };
  const at = stamp(base) ? base.updatedAt! : ms(r.updated_at) ? r.updated_at! : new Date(0).toISOString();
  return settleInterruptedOpportunity(base, at);
}

export interface MergeResult {
  merged: Workspace;
  /** 要写回云端的机会（本地更新或云端没有的） */
  toPush: Opportunity[];
  /** 要从云端删掉的 */
  toDelete: string[];
  pulled: number;
  /** 合完之后的对话线程与删除记号。doSync 负责落到 data/chat.ts */
  chat: { threads: ChatThread[]; removed: Record<string, string> };
  /** gr_docs 里要写回去的行（本地这份比云端新，或云端还没有） */
  docsToPush: DocRow[];
  /** gr_docs 里要删掉的行 */
  docsToDelete: { kind: DocKind; key: string }[];
  /** 账号级偏好这一包最后谁赢了。赢的那份由 doSync 落地并推上去 */
  prefs: AccountPrefs;
}

function mergeDeletionMarks(...sources: (Record<string, string> | undefined)[]): Record<string, string> {
  const marks: Record<string, string> = Object.create(null);
  for (const source of sources) for (const [id, at] of Object.entries(source ?? {})) {
    if (ms(at) > ms(marks[id])) marks[id] = at;
  }
  return marks;
}

export function merge(
  local: Workspace,
  remote: Partial<RemoteState> & { profile: ProfileData | null },
  /* 对话存在自己那份存档里，不在 Workspace 上，所以默认从 data/chat.ts 现取。
     留成参数是给验收脚本用的：开发服务器热更新之后同一个模块会有两份实例，
     脚本那边改的对话状态这里根本看不见（2026.08.14 就是这么排了一小时的）。 */
  chatState: ChatState = getChat()
): MergeResult {
  const removed = mergeDeletionMarks(local.removed, remote.profile?.removed);
  const byId = new Map<string, Opportunity>();
  const remoteIds = new Set<string>();
  const repairedRemoteIds = new Set<string>();
  const toPush: Opportunity[] = [];
  const toDelete: string[] = [];
  let pulled = 0;

  /* 示例是随版本发的道具，永远不进云端，也永远不从云端拿回来。
     登录那一刻 dropSamples 把本地示例撤掉，但如果它们此前被推上去过，
     下一次同步又会原样拉回来——用户报的「登录以后还是一堆假示例」就是这样来的。
     两个方向都挡住，示例才真的只是本地的、登录前的东西。 */
  const real = <X extends { sample?: boolean }>(xs: X[]) => xs.filter((x) => !x.sample);

  for (const r of remote.jobs ?? []) {
    if (!r?.data || typeof r.data !== "object") continue;
    if ((r.data as Opportunity).sample) {
      // 老版本推上去过的示例：顺手从云端清掉，不然每台设备登录都要再滤一遍
      toDelete.push(r.slug);
      continue;
    }
    /* 云端不可能承载另一台设备的 Promise。旧版把 generating 连同机会一起推上去，
       那只是一个没有任务支撑的残留记号，拉回来就地收成可重试的中断态。 */
    const repaired = settleRemoteOpportunity(r);
    if (repaired !== r.data) repairedRemoteIds.add(r.slug);
    byId.set(r.slug, repaired);
    remoteIds.add(r.slug);
  }

  for (const mine of real(local.opportunities)) {
    const theirs = byId.get(mine.id);
    if (!theirs) {
      byId.set(mine.id, mine);
      toPush.push(mine);
    } else if (stamp(mine) > stamp(theirs)) {
      byId.set(mine.id, mine);
      toPush.push(mine);
    } else if (stamp(theirs) > stamp(mine)) {
      pulled++;
    } else {
      /* 相同时间戳是同一份持久化事实。这时要留本机对象：它可能还带着当前页面
         真正活着的 generating。原来远端先进 Map、平局不处理，会让每次同步都用云端
         副本覆盖这台机器的运行态。 */
      byId.set(mine.id, mine);
    }
  }

  // 删除记号对上号：删得比对方最后一次改还晚，才真删
  for (const [id, at] of Object.entries(removed)) {
    const cur = byId.get(id);
    if (!cur) continue;
    if (Date.parse(at) >= stamp(cur)) {
      byId.delete(id);
      if (remoteIds.has(id)) toDelete.push(id);
    } else {
      // 对方删完又改过，说明它还要用，撤掉记号
      delete removed[id];
    }
  }

  const localIds = new Set(local.opportunities.map((o) => o.id));
  for (const id of remoteIds) if (!localIds.has(id) && byId.has(id)) pulled++;

  /* 经历：两边都有同一条时按 updatedAt 取新的，只有一边有就直接收。
     无条件采用当前设备值会让另一台上没改过的旧版把这台刚改好的盖回去；老工作台里没有
     updatedAt，缺就当最旧，于是退回并集，一条也不会丢。 */
  const storyById = new Map<string, Story>();
  for (const s of real(local.stories)) if (s?.id) storyById.set(s.id, s);
  for (const s of real(remote.profile?.stories ?? [])) {
    if (!s?.id) continue;
    const mine = storyById.get(s.id);
    if (!mine || ms(s.updatedAt) > ms(mine.updatedAt)) storyById.set(s.id, s);
  }
  /* 删除记号对上号。删掉的那条不必单独推：经历是整份覆盖推上去的，从这个表里去掉
     就等于删了。对方改得比删除时刻更晚，说明它还要用，撤掉记号。 */
  for (const [mark, at] of Object.entries(removed)) {
    if (!mark.startsWith(STORY_MARK)) continue;
    const id = mark.slice(STORY_MARK.length);
    const cur = storyById.get(id);
    if (!cur) continue;
    if (ms(at) >= ms(cur.updatedAt)) storyById.delete(id);
    else delete removed[mark];
  }
  const stories = [...storyById.values()];

  /* v4 把旧顶层正文、译文 map 与 gr_docs/tailor 行都只当迁移输入。所有正文、语言、
     岗位身份和版本号从此由同一 ResumeSet 文档集合承载。 */
  const rp = remote.profile;
  const localResume = normalizeResumeState(local);
  const legacyRemoteTailored = Object.fromEntries(
    (remote.docs ?? [])
      .filter((row) => row.kind === "tailor" && row.data && typeof row.data === "object")
      .map((row) => [row.key, row.data as TailoredDoc])
  );
  const remoteResume = normalizeResumeState({
    ...(rp ?? {}),
    tailored: legacyRemoteTailored,
    activeSetId: rp?.resumeSets?.find((item) => item.kind === "base")?.id ?? rp?.resumeSets?.[0]?.id,
  });
  /* 版本历史按稳定 id 并起来去重，两台同一毫秒各改一份也都留得住。旧账号没有 id
     的快照先由 store 的统一规整规则生成内容指纹 id。封顶交给 store 的
     capVersions：有多份主档之后是「每份各留二十条」，一刀切二十条会把另一个方向的
     历史整段削掉。 */
  const seenVersion = new Set<string>();
  let resumeVersions = capVersions(
    [...localResume.resumeVersions, ...remoteResume.resumeVersions]
      .map(normalizeResumeVersion)
      .filter((version): version is ResumeVersion => !!version)
      .filter((version) => !seenVersion.has(version.id) && seenVersion.add(version.id))
      .filter((version) => {
        const mark = RESUME_VERSION_MARK + version.id;
        const removedAt = ms(removed[mark]);
        if (!removedAt) return true;
        if (removedAt >= ms(version.at)) return false;
        delete removed[mark];
        return true;
      })
      .sort(compareResumeVersions)
  );

  /* revision 只是“这台设备改了几次”，不是跨设备的因果时钟。只有版本历史明确包含
     另一边正文时，较高 revision 才能证明自己由它演进；否则无论数字是否相等，都按
     并发分叉保留冲突副本，绝不让“多改了一次”静默覆盖另一台的有效工作。 */
  const setById = new Map<string, ResumeSet>();
  for (const s of remoteResume.resumeSets) if (s?.id) setById.set(s.id, s);
  const revisionOf = (item: ResumeSet) => typeof item.revision === "number" && item.revision > 0 ? item.revision : 1;
  const conflictId = (item: ResumeSet) => {
    const raw = `${item.id}\u0000${item.text}\u0000${item.language ?? ""}`;
    return `${item.id}-conflict-${fnv1aBase36(raw)}`;
  };
  const mergeSameTextDocument = (mine: ResumeSet, theirs: ResumeSet): ResumeSet => {
    const newer = ms(mine.at) >= ms(theirs.at) ? mine : theirs;
    const older = newer === mine ? theirs : mine;
    const at = newer.at;
    const conflicts = new Map((newer.syncConflicts ?? []).filter(item => item.field.startsWith("tailoring.decisions.")).map((item) => [item.id, item]));
    for (const item of older.syncConflicts ?? []) if (item.field.startsWith("tailoring.decisions.") && !conflicts.has(item.id)) conflicts.set(item.id, item);
    const addConflict = (field: string, left: unknown, right: unknown) => {
      if (JSON.stringify(left) === JSON.stringify(right)) return;
      const mineText = typeof left === "string" ? left : JSON.stringify(left);
      const theirText = typeof right === "string" ? right : JSON.stringify(right);
      const id = `metadata-${field}-${conflictId({ ...mine, text: `${mineText}\u0000${theirText}` })}`;
      conflicts.set(id, { id, field, mine: mineText, theirs: theirText, at });
    };
    let tailoring = newer.tailoring;
    if (mine.tailoring && theirs.tailoring) {
      const newerTailoring = newer.tailoring!;
      const olderTailoring = older.tailoring!;
      const bullets = new Map<string, typeof newerTailoring.bullets[number]>();
      for (const [index, bullet] of newerTailoring.bullets.entries()) bullets.set(bullet.id ?? `newer:${index}`, bullet);
      for (const [index, bullet] of olderTailoring.bullets.entries()) {
        const key = bullet.id ?? `older:${index}`;
        if (!bullets.has(key)) bullets.set(key, bullet);
      }
      const decisions: Record<string, boolean> = {};
      const decisionConflicts = {
        ...(olderTailoring.decisionConflicts ?? {}),
        ...(newerTailoring.decisionConflicts ?? {}),
      };
      const decisionKeys = new Set([
        ...Object.keys(mine.tailoring.decisions),
        ...Object.keys(theirs.tailoring.decisions),
      ]);
      for (const key of decisionKeys) {
        const mineDecision = mine.tailoring.decisions[key];
        const theirDecision = theirs.tailoring.decisions[key];
        if (mineDecision === undefined) decisions[key] = theirDecision;
        else if (theirDecision === undefined || mineDecision === theirDecision) decisions[key] = mineDecision;
        else {
          decisionConflicts[key] = { mine: mineDecision, theirs: theirDecision, at };
          addConflict(`tailoring.decisions.${key}`, mineDecision, theirDecision);
        }
      }
      const pending = new Set([
        ...(mine.tailoring.pendingReviewSuggestionIds ?? []),
        ...(theirs.tailoring.pendingReviewSuggestionIds ?? []),
        ...[...bullets.values()].map((bullet, index) => bullet.id ?? String(index)).filter((id) => decisions[id] === undefined),
        ...(decisions.summary === undefined ? ["summary"] : []),
        ...Object.keys(decisionConflicts),
      ]);
      tailoring = {
        ...olderTailoring,
        ...newerTailoring,
        bullets: [...bullets.values()],
        cannotCover: [...new Set([...mine.tailoring.cannotCover, ...theirs.tailoring.cannotCover])],
        decisions,
        pendingReviewSuggestionIds: [...pending],
        decisionConflicts,
        editedNodeIds: [...new Set([
          ...(mine.tailoring.editedNodeIds ?? []),
          ...(theirs.tailoring.editedNodeIds ?? []),
        ])],
      };
    }
    let translation = newer.translation;
    if (mine.translation && theirs.translation) {
      const newerTranslation = newer.translation!;
      const olderTranslation = older.translation!;
      translation = {
        ...olderTranslation,
        ...newerTranslation,
        src: newerTranslation.src || olderTranslation.src,
        pendingReview: [...new Set([
          ...(mine.translation.pendingReview ?? []),
          ...(theirs.translation.pendingReview ?? []),
        ])],
        editedNodeIds: [...new Set([
          ...(mine.translation.editedNodeIds ?? []),
          ...(theirs.translation.editedNodeIds ?? []),
        ])],
      };
    }
    return {
      ...older,
      ...newer,
      ...(translation ? { translation } : {}),
      ...(tailoring ? { tailoring } : {}),
      syncConflicts: [...conflicts.values()],
    };
  };
  const preserveDocumentConflict = (winner: ResumeSet, loser: ResumeSet) => {
    const conflictVersion: ResumeVersion = {
      id: `rv-sync-${conflictId(loser)}`,
      at: loser.at,
      kind: "sync",
      text: loser.text,
      setId: winner.id,
    };
    if (!resumeVersions.some((version) => version.id === conflictVersion.id)) {
      resumeVersions = capVersions([conflictVersion, ...resumeVersions]);
    }
    const id = conflictId(loser);
    if (!setById.has(id)) {
      setById.set(id, {
        ...loser,
        id,
        name: `${loser.name}（${loser.language === "en" ? "conflict copy" : "冲突副本"}）`.slice(0, 24),
        kind: "custom",
        resumeFileId: winner.resumeFileId ?? winner.id,
        sourceSetId: winner.id,
        sourceRevision: revisionOf(winner),
        conflictOf: winner.id,
        archivedAt: undefined,
      });
    }
  };
  for (const s of localResume.resumeSets) {
    if (!s?.id) continue;
    const theirs = setById.get(s.id);
    if (!theirs) {
      setById.set(s.id, s);
      continue;
    }
    const localRevision = revisionOf(s);
    const remoteRevision = revisionOf(theirs);
    if (localRevision !== remoteRevision) {
      const winner = localRevision > remoteRevision ? s : theirs;
      const loser = winner === s ? theirs : s;
      if (s.text === theirs.text) {
        setById.set(s.id, { ...mergeSameTextDocument(s, theirs), revision: Math.max(localRevision, remoteRevision) });
        continue;
      }
      setById.set(s.id, winner);
      /* 祖先证据只能来自胜者自己带来的历史。先把两台历史并集再查会把 loser 当前稿
         本身当成“胜者祖先”，恰好吞掉真正的并发分叉。 */
      const winnerHistory = winner === s ? localResume.resumeVersions : remoteResume.resumeVersions;
      const loserIsKnownAncestor = winnerHistory.some((version) => version.setId === winner.id && version.text === loser.text);
      if (!loserIsKnownAncestor) preserveDocumentConflict(winner, loser);
      continue;
    }
    if (s.text === theirs.text) {
      setById.set(s.id, mergeSameTextDocument(s, theirs));
      continue;
    }
    const winner = ms(s.at) >= ms(theirs.at) ? s : theirs;
    const loser = winner === s ? theirs : s;
    setById.set(s.id, winner);
    preserveDocumentConflict(winner, loser);
  }
  for (const [id, resumeSet] of setById) {
    const marks = [
      RESUME_SET_MARK + id,
      ...(resumeSet.kind === "job" && resumeSet.opportunityId && resumeSet.sourceSetId
        ? [tailorRemovalMark(resumeSet.opportunityId, resumeSet.sourceSetId)]
        : []),
      ...(resumeSet.kind === "job" && resumeSet.opportunityId && resumeSet.id === `job-${resumeSet.opportunityId}`
        ? [TAILOR_MARK + resumeSet.opportunityId]
        : []),
    ];
    const removedAt = Math.max(...marks.map((mark) => ms(removed[mark])));
    if (!removedAt) continue;
    if (removedAt >= ms(resumeSet.at)) setById.delete(id);
    else for (const mark of marks) delete removed[mark];
  }
  const normalizedMergedResume = normalizeResumeState({
    resumeSets: [...setById.values()],
    activeSetId: localResume.activeSetId,
    resumeVersions,
  });
  const resumeSets = normalizedMergedResume.resumeSets;
  const activeSetId = normalizedMergedResume.activeSetId;
  resumeVersions = normalizedMergedResume.resumeVersions;

  /* 照片也按时间戳取整张。值为空且时间更新，表示用户明确删除；不能再用 `??`
     把云端旧照片“补齐”，那正是保存后数秒头像复活的根因。 */
  const localAvatarAt = ms(local.avatarUpdatedAt);
  const remoteAvatarAt = ms(rp?.avatarUpdatedAt);
  const stampedAvatar = localAvatarAt > 0 || remoteAvatarAt > 0;
  const avatar = stampedAvatar
    ? localAvatarAt >= remoteAvatarAt
      ? local.avatar
      : rp?.avatar
    : local.avatar ?? rp?.avatar;
  const avatarUpdatedAt = stampedAvatar
    ? localAvatarAt >= remoteAvatarAt
      ? local.avatarUpdatedAt
      : rp?.avatarUpdatedAt
    : undefined;

  /* 账号级偏好：整包比一个时间戳，新的赢。这一份读的是 localStorage，不在
     Workspace 里，所以从 account-prefs 那边取，落地也归它。 */
  const prefs = mergeAccountPrefs(takeAccountPrefs(), saneAccountPrefs(rp?.prefs)).prefs;

  /* 看过的邮件和已读通知取并集。只增不减的记号，没有「谁新」可言，并集就是对的。 */
  const mailSeen = { ...(rp?.mailSeen ?? {}), ...(local.mailSeen ?? {}) };
  const notifRead = { ...(rp?.notifRead ?? {}), ...(local.notifRead ?? {}) };
  const presentation = normalizeResumePresentationState({
    sheetStyles: { ...(rp?.sheetStyles ?? {}), ...(local.sheetStyles ?? {}) },
    hiddenEntries: { ...(rp?.hiddenEntries ?? {}), ...(local.hiddenEntries ?? {}) },
    hiddenSchoolTags: { ...(rp?.hiddenSchoolTags ?? {}), ...(local.hiddenSchoolTags ?? {}) },
  }, resumeSets.find((item) => item.kind === "base")?.id);

  /* ---- 大件：对话、定制简历、上一轮找岗位的结果 ---- */
  const docsToPush: DocRow[] = [];
  const docsToDelete: { kind: DocKind; key: string }[] = [];
  /* 这张表还没建：这一轮就当它不存在，别把本地的当成「云端删掉了」。 */
  const hasDocs = Array.isArray(remote.docs);
  const repairedRemoteThreads = new Set<string>();
  /* 和机会一样，云端对话里的 streaming / running 只是旧执行环境的快照。
     先收口再参与合并，避免把无主转圈拉到每台设备。这里先保留原 at 参与胜负，
     选出胜者后再拨新时间写回云端，不让「修转圈」凭空盖掉本机更新的正文。 */
  const rows = (remote.docs ?? []).map((r) => {
    if (r.kind !== "chat" || !r.data || typeof r.data !== "object") return r;
    const thread = r.data as ChatThread;
    if (!thread.id || !Array.isArray(thread.msgs)) return r;
    let repaired = settleInterruptedThread(thread, thread.at);
    /* 云端 running 通常是已经失去执行环境的旧快照，必须收口；唯一例外是当前页面
       仍在执行的同一条稳定消息。同步恰好撞在相同时间戳时，若先把云端副本改成
       interrupted，再做通用合并，synthetic 终态会压过本页真实 Promise，并把半截
       正文当成可持久事实。这里只恢复双方都仍标为 live、且 id 完全相同的消息；
       另一设备遗留的不同消息照常收口，真实 completed/failed/canceled 也不会被覆盖。 */
    const localThread = chatState.threads.find((candidate) => candidate.id === thread.id);
    if (localThread && threadHasLiveState(localThread) && repaired !== thread) {
      const localLiveIds = new Set(
        localThread.msgs
          .filter((msg) => msg.state === "running" || msg.steps?.some((step) => step.state === "running" || step.state === "pending"))
          .map((msg) => msg.id),
      );
      let stillRepaired = false;
      const msgs = repaired.msgs.map((msg, index) => {
        const original = thread.msgs[index];
        const originalLive = original?.state === "running"
          || original?.steps?.some((step) => step.state === "running" || step.state === "pending");
        if (original && originalLive && localLiveIds.has(original.id)) return original;
        if (msg !== original) stillRepaired = true;
        return msg;
      });
      repaired = stillRepaired ? { ...repaired, msgs } : thread;
    }
    if (repaired === thread) return r;
    repairedRemoteThreads.add(r.key);
    return { ...r, data: repaired };
  });
  const rowOf = (kind: DocKind, key: string) => rows.find((r) => r.kind === kind && r.key === key);

  /* 旧 tailor 行已经在上面的 normalizeResumeState 中迁进统一文档集合。统一 profile
     会在本轮落库；本机也已先保存 merged workspace，因此可以清掉旧行，避免以后每轮
     都把它当第二事实源重新参与合并。 */
  for (const row of rows) {
    if (row.kind === "tailor") docsToDelete.push({ kind: "tailor", key: row.key });
  }

  /* 上一轮找岗位的结果只有一行。搜一轮要跑几十秒、还要花模型的钱判六十条，
     不带走等于换台设备就白搜。收进看板的记号取并集——那是「我已经处理过这条」，
     两台各收各的都该留住。 */
  const remoteSearch = rowOf("search", SEARCH_KEY)?.data as JobSearch | undefined;
  const localSearch = local.jobSearch;
  const jobSearch = mergeSearch(localSearch, remoteSearch);
  if (jobSearch) {
    if (remoteSearch && (!localSearch || !sameCloudJson(jobSearch, localSearch))) pulled++;
    const cloudSearch = trimSearch(jobSearch);
    /* 时间与 taken 数量相同不代表搜索状态相同。旧云端行可能完全没有 plan、execution、
       receipts、sources；只比两个数字会让迁移后的可续跑状态永远推不上云端。 */
    const same = !!remoteSearch && sameCloudJson(cloudSearch, trimSearch(remoteSearch));
    if (!same) docsToPush.push({ kind: "search", key: SEARCH_KEY, data: cloudSearch, updated_at: searchUpdatedAt(jobSearch) });
  }

  /* 对话一条线程一行；线程内按稳定轮次/消息身份合并，线程时间只解决同一字段冲突。
     删除记号存在 chat 那份存档里，两边并起来，规矩和机会一样。 */
  const chatRemoved = mergeDeletionMarks(chatState.removed, rp?.chatRemoved);
  const threads = new Map<string, ChatThread>();
  for (const t of chatState.threads) threads.set(t.id, t);
  for (const r of rows) {
    if (r.kind !== "chat") continue;
    const theirs = r.data as ChatThread | undefined;
    if (!theirs?.id || !Array.isArray(theirs.msgs)) continue;
    const mine = threads.get(theirs.id);
    // Decide deletion against the actual edits, before a merge creates a newer
    // synthetic timestamp that could otherwise resurrect two deleted snapshots.
    if (chatRemoved[theirs.id] && ms(chatRemoved[theirs.id]) >= Math.max(ms(mine?.at), ms(theirs.at))) {
      threads.delete(theirs.id);
      docsToDelete.push({ kind: "chat", key: theirs.id });
      continue;
    }
    if (!mine) {
      threads.set(theirs.id, theirs);
      pulled++;
      continue;
    }
    const mergedThread = mergeChatThreads(mine, theirs);
    const changedMine = !sameCloudJson(mergedThread, mine);
    const changedTheirs = !sameCloudJson(mergedThread, theirs);
    if (changedMine) pulled++;
    if (changedTheirs) {
      /* 并集不是任何一边的旧快照，必须生成一个严格更新的版本写回云端。 */
      mergedThread.at = new Date(Math.max(Date.now(), ms(mine.at) + 1, ms(theirs.at) + 1)).toISOString();
    }
    threads.set(theirs.id, mergedThread);
  }
  for (const [id, at] of Object.entries(chatRemoved)) {
    const cur = threads.get(id);
    if (!cur) continue;
    if (ms(at) >= ms(cur.at)) {
      threads.delete(id);
      if (rowOf("chat", id)) docsToDelete.push({ kind: "chat", key: id });
    } else {
      delete chatRemoved[id];
    }
  }
  /* 对话合并和删除判定都完成后再拨时间。只有最终胜者还没有比云端旧行新、
     且不是这台机器真正在跑的任务时才拨，避免修转圈意外复活删除记号或改写新正文。 */
  for (const id of repairedRemoteThreads) {
    const cur = threads.get(id);
    const theirs = rowOf("chat", id)?.data as ChatThread | undefined;
    if (!cur || threadHasLiveState(cur) || ms(cur.at) > ms(theirs?.at)) continue;
    const at = new Date(Math.max(Date.now(), ms(cur.at) + 1)).toISOString();
    threads.set(id, { ...cur, at });
  }
  for (const t of threads.values()) {
    // 空线程不推：点了「新对话」什么都没问，不值得在云端占一行
    if (!t.msgs.length) continue;
    /* 流式正文和工具 running 都是这台机器的运行态。中途快照不上云：成功后推
       完整结果，页面中断则由下次本机读档收成失败后再推。 */
    if (threadHasLiveState(t)) continue;
    const theirs = rowOf("chat", t.id)?.data as ChatThread | undefined;
    if (ms(t.at) > ms(theirs?.at)) docsToPush.push({ kind: "chat", key: t.id, data: t, updated_at: t.at });
  }

  /* 合并里保留本机运行态，但 gr_jobs 的传输包必须只带业务事实。另外把本次
     从云端收口的旧记号明确写回，否则下次同步仍会看到同一个 true。 */
  const pushById = new Map<string, Opportunity>();
  for (const o of toPush) pushById.set(o.id, durableOpportunity(o));
  for (const id of repairedRemoteIds) {
    const current = byId.get(id);
    if (!current) continue;
    /* 最终胜者就是旧云端数据时，拨新时间让修复传播到其他设备。
       本机真在生成时不动它的内存对象，只把不带 generating 的业务快照上云。 */
    const alreadyNewer = pushById.has(id);
    const repaired =
      !current.generating && !alreadyNewer
        ? { ...current, updatedAt: new Date(Math.max(Date.now(), stamp(current) + 1)).toISOString() }
        : current;
    if (repaired !== current) byId.set(id, repaired);
    pushById.set(id, durableOpportunity(repaired));
  }

  const mergedWorkspace: Workspace = {
      ...local,
      v: SCHEMA_VERSION,
      opportunities: [...byId.values()].sort((a, b) => stamp(b) - stamp(a)),
      stories,
      storyImports: mergeStoryImports(local.storyImports, remote.profile?.storyImports),
      bullets: { ...(remote.profile?.bullets ?? {}), ...local.bullets },
      removed,
      ...(resumeVersions.length ? { resumeVersions } : {}),
      ...(resumeSets.length ? { resumeSets, activeSetId } : {}),
      ...presentation,
      /* 照片整张取一边；undefined + 新时间戳是删除墓碑。 */
      avatar,
      ...(avatarUpdatedAt ? { avatarUpdatedAt } : {}),
      profile: { ...(rp?.profile ?? {}), ...(local.profile ?? {}) },
      mailSeen,
      notifRead,
      ...(jobSearch ? { jobSearch } : {}),
  };
  delete mergedWorkspace.resumeText;
  delete mergedWorkspace.resumeUpdatedAt;
  delete mergedWorkspace.resumeLanguage;
  return {
    merged: mergedWorkspace,
    toPush: [...pushById.values()],
    toDelete,
    pulled,
    chat: { threads: [...threads.values()], removed: chatRemoved },
    docsToPush: hasDocs ? docsToPush : [],
    docsToDelete: hasDocs ? docsToDelete : [],
    prefs,
  };
}

/**
 * 正式结果和检查点各自有独立的提交时间，不能拿正式 at 比较整包。
 * 检查点的计划、执行位置、回执和简历身份必须整份选择，不能按字段拼接。
 * 沿用应用拥有持久检查点的边界，不新增任务执行器或模型决策：
 * https://github.com/puristajs/harness/blob/75a715f4e3f4921fa6227a35831057bed85929ef/docs/guides/workflows.md
 */
function mergeSearch(local?: JobSearch, remote?: JobSearch): JobSearch | undefined {
  let base = !local ? remote : !remote ? local : ms(local.at) >= ms(remote.at) ? local : remote;
  if (!base) return undefined;
  /* 旧协议的正式岗位不能借新草稿的 resultContract 被标成已核验；也不能让旧协议
     整包挡住当前协议的首次草稿。不同协议沿用客户端的准入边界，取当前协议一侧。 */
  if (local?.resultContract !== remote?.resultContract) {
    if (local?.resultContract === JOB_SEARCH_RESULT_CONTRACT_VERSION) base = local;
    else if (remote?.resultContract === JOB_SEARCH_RESULT_CONTRACT_VERSION) base = remote;
  }
  const resultContract = base.resultContract;
  const resultAt = ms(base.at);
  const candidates = [local, remote].filter((search): search is JobSearch =>
    !!search?.draft && search.resultContract === resultContract
      && ms(search.draft.at) > resultAt);
  const draftOwner = candidates.reduce<JobSearch | undefined>((winner, search) =>
    !winner || ms(search.draft?.at) > ms(winner.draft?.at) ? search : winner, undefined);
  const { draft: previousDraft, pendingTerms: previousTerms, ...result } = base;
  const draft = draftOwner?.draft;
  /* 新正式提交已覆盖的草稿连同其待提交关键词一起退场。仍在运行的新草稿则保留
     自己一侧的输入；用户在该检查点之后改过关键词时，不强行回填 draft.terms。 */
  const pendingTerms = draft ? draftOwner?.pendingTerms ?? draft.terms : previousDraft ? undefined : previousTerms;
  return {
    ...result,
    ...(pendingTerms ? { pendingTerms } : {}),
    ...(draft ? { draft } : {}),
    taken: { ...(remote?.taken ?? {}), ...(local?.taken ?? {}) },
  };
}

function searchUpdatedAt(search: JobSearch): string {
  /* at="" 表示尚无正式结果，不能作为 Postgres timestamptz 上传。时间来自持久
     状态而非本轮同步时钟；旧的无时间数据使用稳定 epoch，不制造反复上传。 */
  return new Date(Math.max(ms(search.at), ms(search.draft?.at))).toISOString();
}

/**
 * 一轮搜索结果太大时先把正式结果和草稿里的职位全文丢掉再推。
 *
 * 实测一轮中文岗 824 KB，其中八成是那六十条补进来的职位全文。全文丢了，另一台
 * 把某条收进看板时会重新抓一次（hydrateJds 本来就干这个）；整轮结果丢了，那是
 * 几十秒和一笔模型钱。两害相权，丢全文。
 */
const SEARCH_MAX = 700 * 1024;
function trimSearch(s: JobSearch): JobSearch {
  if (new TextEncoder().encode(JSON.stringify(s)).byteLength <= SEARCH_MAX) return s;
  const trimHits = (rows: unknown[]) => rows.map((h) => {
    if (!h || typeof h !== "object") return h;
    const { jd: _jd, ...rest } = h as Record<string, unknown>;
    void _jd;
    return rest;
  });
  /* 这是正文裁剪阈值，不是删除检查点的硬上限。即使回执本身很大也完整保留，
     不能截断 queue/receipts 以换取一个体积合格、却无法精确恢复的假快照。 */
  return { ...s, hits: trimHits(s.hits), ...(s.draft ? { draft: { ...s.draft, hits: trimHits(s.draft.hits) } } : {}) };
}

/**
 * 云端那份原样当成本地的起点。只在「本地还没动过、云端有东西」时用——那台设备上
 * 现在摆着的全是随版本发的示例道具，不是谁的资料。
 *
 * 云端如果混进过示例（老版本推上去的），这里也要滤掉：这条路正是新设备第一次登录
 * 走的，把示例拉回来就前功尽弃了。
 */
function adoptCloud(remote: RemoteState): Workspace {
  const at = new Date().toISOString();
  const p = remote.profile;
  const resume = normalizeResumeState({
    ...(p ?? {}),
    tailored: Object.fromEntries(
      (remote.docs ?? [])
        .filter((row) => row.kind === "tailor" && row.data && typeof row.data === "object")
        .map((row) => [row.key, row.data as TailoredDoc])
    ),
    activeSetId: p?.resumeSets?.find((item) => item.kind === "base")?.id ?? p?.resumeSets?.[0]?.id,
  });
  return {
    v: SCHEMA_VERSION,
    savedAt: at,
    /* 刚登录的新设备也不能把云端快照里的 generating 当成本机活任务。
       这条路径会先 adopt 再 merge，两边必须用同一套收口规则。 */
    opportunities: remote.jobs.map(settleRemoteOpportunity).filter((o) => !o?.sample).sort((a, b) => stamp(b) - stamp(a)),
    stories: (p?.stories ?? []).filter((s) => !s?.sample),
    storyImports: mergeStoryImports(p?.storyImports),
    bullets: p?.bullets ?? {},
    removed: p?.removed ?? {},
    /* 旧顶层正文只在 normalizeResumeState 里迁移一次；新设备直接拿到各档案的基础版
       和独立派生文档，不会重新制造 resumeText 镜像。 */
    ...resume,
    sheetStyles: p?.sheetStyles ?? {},
    ...(p?.avatar ? { avatar: p.avatar } : {}),
    ...(p?.avatarUpdatedAt ? { avatarUpdatedAt: p.avatarUpdatedAt } : {}),
    hiddenEntries: p?.hiddenEntries ?? {},
    hiddenSchoolTags: p?.hiddenSchoolTags ?? {},
    profile: p?.profile ?? {},
    mailSeen: p?.mailSeen ?? {},
    notifRead: p?.notifRead ?? {},
    touched: true,
    syncedAt: at,
  };
}

/* ---- 一次同步 --------------------------------------------------------------- */

let running: Promise<SyncStatus> | null = null;
let latestDrain: Promise<SyncStatus> | null = null;
let latestRequestedVersion = 0;
let applyingRemote = false;

/**
 * 拉、合、推，一次做完。并发调用共用同一次——界面上多处都会触发（登录后、改完
 * 数据、手点按钮），重复跑既浪费又可能互相覆盖。
 */
export function syncNow(): Promise<SyncStatus> {
  if (running) return running;
  running = doSync()
    .then((result) => {
      settleAutoRetry(result);
      return result;
    })
    .finally(() => {
      running = null;
    });
  return running;
}

/**
 * 保证“调用这一刻之后的工作区”至少完整同步一轮。
 *
 * syncNow 的并发复用适合普通页面拉取，但不适合保存按钮：若按钮恰好撞上一轮已经
 * 在飞的旧同步，直接复用只会等旧快照写完，刚保存的内容没有进入那一轮。这里把
 * 后到的保存请求排到当前同步之后；排队那轮执行期间若又有用户改动，再追加一轮，
 * 直到没有更新请求。所有调用共享同一条队列，不会并发覆盖。
 */
export function syncLatest(): Promise<SyncStatus> {
  latestRequestedVersion++;
  if (latestDrain) return latestDrain;
  latestDrain = (async () => {
    let result = status;
    while (true) {
      /* 已经在飞的那轮可能早于本次保存开始，先让它收尾，再明确跑一轮当前数据。 */
      if (running) await running;
      /* 一次合并多笔待同步请求；对话、偏好没有工作区 userVersion，也必须推进
         请求序号，否则它们在补同步期间的修改仍可能漏掉。 */
      const targetVersion = latestRequestedVersion;
      result = await syncNow();
      if (result.state !== "ok" || latestRequestedVersion <= targetVersion) break;
    }
    return result;
  })().finally(() => {
    latestDrain = null;
  });
  return latestDrain;
}

async function doSync(): Promise<SyncStatus> {
  if (isEmbedded() || !getCloud() || !getSession()?.access_token || !ownsLocalCache(getSession()?.user_id ?? "")) {
    setStatus({ state: "off" });
    return status;
  }
  setStatus({ state: "syncing", phase: "pull" });
  /* 这一轮结束时记上「这个账号在这台机器上拉过了」，成功和失败都记。
     失败也记是因为界面那道加载态挡在这一件上：断网时不记，整个应用就停在加载态。
     错误照旧由 setStatus 报出去，设置里看得到。 */
  const uid = getSession()?.user_id ?? "";
  /* 这一轮从头到尾还是同一个人吗。
     拉取要几秒，这几秒里他可能退出登录、也可能在另一个标签页登进别的账号。开头取
     一次身份，之后每要往云端写点什么就核一次：不是同一个人就一行都不推。少了这一道，
     换账号那一瞬间正好有一轮同步在飞，上一个账号的机会和简历就会带着新账号的令牌
     写进新账号的行里——那是不可逆的。 */
  const generation = snapshotGeneration;
  const sameUser = () => ownsLocalCache(uid) && getSession()?.user_id === uid && generation === snapshotGeneration;
  try {
    const remote = await pull();
    if (!sameUser()) {
      setStatus({ state: "off" });
      return status;
    }
    const stored = getWorkspace();

    /* 本地还没动过、云端有东西 → 先把这份示例道具整个换成云端那份，再照常合并。
       不换的话，合并会把示例混进真数据——第二台设备一登录就是这个下场。
       换完仍然走合并那条路，是为了让大件（对话、定制简历、找岗位结果）和账号级
       偏好也一并带下来：新设备最需要的正是这几样。

       和 store.refreshSamples 的关系：那一道在读存档时把上一版的示例换成这一版的，
       同样只在 touched 为 false 时动手。两条路不打架——判据都是 touched，而这里
       adoptCloud 把整份换掉、merge 又把示例从两个方向都滤掉，所以换没换成新示例，
       登录用户拿到的都只是他自己的东西。refreshSamples 那边另有一条「存档里没有
       示例就不塞回去」，挡的正是这条路的产物：同步过一次的存档示例已经没了，
       下次开页面不该又冒出来。 */
    const fresh = !stored.touched && remote.jobs.length > 0;
    const local = fresh ? adoptCloud(remote) : stored;

    const { merged, toPush, toDelete, pulled, chat, docsToPush, docsToDelete, prefs } = merge(local, remote);
    applyingRemote = true;
    try {
      replaceWorkspace(merged);
      replaceThreads(chat.threads, chat.removed);
      applyAccountPrefs(prefs);
    } finally {
      applyingRemote = false;
    }

    /* Skip any malformed opportunity missing an id so one bad record cannot block sync. */
    const jobRows = toPush.filter((o) => o.id);
    setStatus({ state: "syncing", phase: "push" });
    if (jobRows.length && sameUser()) {
      for (const row of jobRows) {
        if (!sameUser()) throw new SyncError("no-session", "登录账号已改变");
        await cloudWorkspace.save(await cloudConfig(), { kind: "job", key: row.id }, row);
      }
    }
    for (const id of toDelete) {
      if (!sameUser()) break;
      await cloudWorkspace.delete(await cloudConfig(), { kind: "job", key: id });
    }

    if (docsToPush.length && sameUser()) {
      for (const row of docsToPush) {
        if (!sameUser()) throw new SyncError("no-session", "登录账号已改变");
        await cloudWorkspace.save(await cloudConfig(), { kind: `doc:${row.kind}`, key: row.key }, row.data);
      }
    }
    for (const d of docsToDelete) {
      if (!sameUser()) break;
      await cloudWorkspace.delete(await cloudConfig(), { kind: `doc:${d.kind}`, key: d.key });
    }

    const profile: ProfileData = {
      v: SCHEMA_VERSION,
      stories: merged.stories,
      ...(merged.storyImports?.length ? { storyImports: merged.storyImports } : {}),
      bullets: merged.bullets,
      removed: merged.removed ?? {},
      ...(merged.resumeVersions?.length ? { resumeVersions: merged.resumeVersions } : {}),
      /* v4 只推统一文档集合，不再推顶层正文、译文 map 或独立岗位正文。 */
      ...(merged.resumeSets?.length ? { resumeSets: merged.resumeSets } : {}),
      ...(merged.sheetStyles ? { sheetStyles: merged.sheetStyles } : {}),
      ...(merged.avatar ? { avatar: merged.avatar } : {}),
      ...(merged.avatarUpdatedAt ? { avatarUpdatedAt: merged.avatarUpdatedAt } : {}),
      ...(merged.hiddenEntries ? { hiddenEntries: merged.hiddenEntries } : {}),
      ...(merged.hiddenSchoolTags ? { hiddenSchoolTags: merged.hiddenSchoolTags } : {}),
      ...(merged.profile ? { profile: merged.profile } : {}),
      /* 账号级偏好（外观、他自己的头像、界面语言、各屏视图设置）跟着上云。
         不带它的话，换台设备登录进来长相全是默认的——他挑过的一样都不在。 */
      prefs,
      ...(Object.keys(merged.mailSeen ?? {}).length ? { mailSeen: merged.mailSeen } : {}),
      ...(Object.keys(merged.notifRead ?? {}).length ? { notifRead: merged.notifRead } : {}),
      ...(Object.keys(chat.removed).length ? { chatRemoved: chat.removed } : {}),
    };
    if (!sameUser()) {
      setStatus({ state: "off" });
      return status;
    }
    if (!remote.profileExists || !sameCloudJson(profile, remote.profile)) {
      await cloudWorkspace.save(await cloudConfig(), { kind: "profile", key: "" }, profile);
    }

    const at = new Date().toISOString();
    markSynced(at);
    setStatus({
      state: "ok",
      at,
      pushed: jobRows.length + toDelete.length + docsToPush.length + docsToDelete.length,
      pulled: fresh ? pulled + remote.jobs.length : pulled,
      ...(remote.docs === null ? { docs: "missing" as const } : {}),
    });
    return status;
  } catch (e) {
    const err = e instanceof SyncError ? e : new SyncError(e instanceof CloudWorkspaceError && [401,403].includes(e.status) ? "no-session" : e instanceof CloudWorkspaceError && e.status === 413 ? "capacity" : "server", e instanceof Error ? e.message : String(e));
    setStatus({ state: "error", failure: err.kind, detail: err.message });
    return status;
  } finally {
    markHydrated(uid);
  }
}

/** 云端两张表在不在。设置界面用来决定是显示同步状态还是显示建表指引。 */
export async function checkTables(): Promise<"ok" | "no-tables" | "no-session" | "error"> {
  try {
    await cloudWorkspace.check(await cloudConfig());
    return "ok";
  } catch (e) {
    if (e instanceof CloudWorkspaceError && [401,403].includes(e.status)) return "no-session";
    if (e instanceof SyncError) return e.kind === "no-tables" ? "no-tables" : e.kind === "no-session" ? "no-session" : "error";
    return "error";
  }
}

/* ---- 自动同步 --------------------------------------------------------------- */

let autoStop: (() => void) | null = null;
let debounce: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
let lastSeen = -1;
const RETRY_DELAYS = [5_000, 15_000, 30_000, 60_000] as const;

function clearAutoRetry(resetAttempt = true) {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  if (resetAttempt) retryAttempt = 0;
}

/** 一次临时失败不能在设置页挂五分钟红字。请求内重试仍失败时，在后台继续以有界
 *  退避恢复；没有新编辑、也不要求用户点“立即同步”。鉴权/建表错误需要真正处理，
 *  不能用网络重试掩盖。 */
function settleAutoRetry(result: SyncStatus) {
  if (result.state === "ok" || result.state === "off") {
    clearAutoRetry();
    return;
  }
  if (
    !autoStop ||
    result.state !== "error" ||
    (result.failure !== "offline" && result.failure !== "server") ||
    retryTimer || retryAttempt >= RETRY_DELAYS.length ||
    (typeof navigator !== "undefined" && !navigator.onLine)
  ) return;
  // Bounded retries with jitter avoid synchronized retry storms across devices.
  const delay = RETRY_DELAYS[retryAttempt] * (0.5 + Math.random() * 0.5);
  retryAttempt++;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void syncNow();
  }, delay);
}

/**
 * 登录期间开着：改完数据静置几秒自动推上去，另外每五分钟拉一次看看别的设备有没有改。
 * 只有真的动过内容才推——同步自己写回工作区也会让版本号跳，那次不能再触发一轮。
 */
/**
 * 把这个账号在云端的东西删干净：两张表里属于他的行全部删掉。
 *
 * 登录账号本身删不掉。删账号要服务端的管理员密钥，浏览器里只有公开的那把，
 * 行级安全只允许你动自己的行。所以设置里写的是「删除云端数据」，不写「删除账号」
 * ——原来那颗按钮承诺永久删除账号，点了只弹一句提示，什么都没删。
 */
export async function deleteCloudData(): Promise<void> {
  const uid = getSession()?.user_id;
  if (!uid || !ownsLocalCache(uid)) throw new SyncError("no-session", "还没登录");
  await cloudWorkspace.clear(await cloudConfig());
  await clearRemoteOperationContent();
  snapshot = new SyncSnapshot();
  setStatus({ state: "off" });
}

export function startAutoSync(): () => void {
  // 嵌入态一步都不同步：拉一次就把云端的真数据灌进这份示例了
  if (isEmbedded()) return () => {};
  if (autoStop) return autoStop;
  lastSeen = getUserVersion();
  const kick = () => {
    if (applyingRemote) return;
    if (status.state === "syncing") {
      void syncLatest();
      return;
    }
    if (debounce) clearTimeout(debounce);
    clearAutoRetry();
    setStatus({ state: "idle", at: status.at });
    debounce = setTimeout(() => {
      debounce = null;
      lastSeen = getUserVersion();
      void syncNow();
    }, 4000);
  };
  const unsub = subscribeStore(() => {
    const v = getUserVersion();
    if (v === lastSeen) return;
    lastSeen = v;
    /* 用户在同步期间继续编辑时，当前那轮拿的是旧快照。排一轮最新数据，不能因为
       status=syncing 就把这次变更丢掉。同步模块自己的 replace/markSynced 不推进
       userVersion，因此不会自激。 */
    if (status.state === "syncing") {
      void syncLatest();
      return;
    }
    kick();
  });
  /* 只忽略同步自己应用远端内容的通知。真正的对话或偏好修改即使发生在上传
     期间也要排下一轮，不能一概被 syncing 状态吞掉。 */
  let lastChat = getChatVersion();
  // Selection and live token updates notify the UI, but are not durable cloud
  // edits. Compare only the content that doSync can actually upload. Retain
  // references so switching tabs/streaming tokens does not stringify history.
  const chatContent = () => {
    const state = getChat();
    return { threads: state.threads.filter(t => t.msgs.length && !threadHasLiveState(t)), removed: state.removed };
  };
  let lastChatContent = chatContent();
  const unsubChat = subscribeChat(() => {
    const v = getChatVersion();
    if (v === lastChat) return;
    lastChat = v;
    const next = chatContent();
    const sameReferences = next.removed === lastChatContent.removed
      && next.threads.length === lastChatContent.threads.length
      && next.threads.every((thread, index) => thread === lastChatContent.threads[index]);
    const changed = !sameReferences && !sameCloudJson(next, lastChatContent);
    lastChatContent = next;
    if (!changed) return;
    kick();
  });
  const unsubPrefs = onAccountPrefsChange(kick);
  let lastRefreshAttempt = 0;
  const refresh = () => {
    if (document.visibilityState === "hidden" || status.state === "syncing") return;
    // Repeated focus events must not turn tab switching into a polling loop.
    // Actual edits and explicit saves keep their own immediate/debounced path.
    const lastSuccess = Date.parse(status.at ?? "") || 0;
    const elapsed = Date.now() - Math.max(lastSuccess, lastRefreshAttempt);
    if (elapsed >= 0 && elapsed < 30_000) return;
    lastRefreshAttempt = Date.now();
    void syncNow();
  };
  const timer = setInterval(refresh, 300_000);
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("online", refresh);
  autoStop = () => {
    unsub();
    unsubChat();
    unsubPrefs();
    clearInterval(timer);
    document.removeEventListener("visibilitychange", refresh);
    window.removeEventListener("online", refresh);
    if (debounce) clearTimeout(debounce);
    clearAutoRetry();
    debounce = null;
    autoStop = null;
    setStatus({ state: "off" });
  };
  return autoStop;
}
