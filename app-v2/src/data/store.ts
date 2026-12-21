import { useSyncExternalStore } from "react";
import { mergeStoryImports, mergeStoryEvidence, planStory, storyFingerprint, storyNeedsReview, storySource } from "../lib/story-reconcile";
import type { StoryImportDraft } from "./types";
import { secureRandomUuid } from "../lib/secure-id";
import { fnv1aBase36 } from "../lib/hash";
import * as demo from "./demo";
import { isEmbedded } from "../lib/embed";
import { isLocalCacheCurrent } from "../lib/local-owner";
import { isResumeSkeletonTitle } from "../lib/resume-skeletons";
import { canonicalCompanyName, identifyCompany } from "../lib/company-identity";
import { INTERRUPTED_RUN_ERROR } from "../lib/interrupted";
import { detectResumeLanguage } from "../lib/resume-fonts";
import { parseResumeWithSkeleton } from "../lib/resume-skeletons";
import { serializeResume, textHash } from "../lib/resume-serialize";
import { kindOf } from "../lib/resume-modules";
import { entryKey, resolveTailoredDocument } from "../lib/resume-doc";
import {
  JOB_SEARCH_RESULT_CONTRACT_VERSION,
  jobSearchResumeMatches,
  type JobSearchResumeArtifactId,
} from "../lib/job-search-contract";
import type { Opportunity, Story, Stage, RoundEntry, SheetStyle, ResumeAvatar, ResumeLanguage } from "./types";

export { JOB_SEARCH_RESULT_CONTRACT_VERSION } from "../lib/job-search-contract";

/* ============================================================================
   工作区 —— 应用里唯一可写、可留存的那份数据
   ----------------------------------------------------------------------------
   在这之前所有内容都写死在 demo.ts 里，关掉页面什么都不留：新建的机会被扔掉、
   简历上的采纳一离开页面就没了。这里把「用户自己的东西」和「示例场景道具」
   分开：

   · 会存的（下面 Workspace 里的）——机会、经历、简历改动的取舍。这几样是用户
     产生的，改了要留住。
   · 不存的（照旧从 demo.ts 直接读）——运行中的任务卡、实时面试的对白与答案卡、
     输入框上的示例按钮。那些是演示场景的道具，不是谁的资料。

   存法按 2026.07.08 定的路子：先落浏览器本地，结构留好版本号，后面接云端同步
   时是加一层而不是推倒。写入不做任何网络请求，也不上报。
   ============================================================================ */

const KEY = "gr_workspace";
/* 本地嵌入验收与真实工作区必须完全隔离。`?embed=1` 不能读写 KEY，否则落地页
   展示台会暴露或污染用户资料；但 loopback 上的开发验收又必须能验证“改版式—刷新—
   仍保留”。因此只给本机嵌入态一只独立沙盒，生产域名上的展示台仍然纯内存。 */
const LOCAL_PREVIEW_KEY = "gr_workspace_local_preview";

function workspaceStorageKey(): string | null {
  if (!isEmbedded()) return KEY;
  if (typeof location !== "undefined" && /^(?:localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    return LOCAL_PREVIEW_KEY;
  }
  return null;
}

/** 结构版本。改了字段含义就 +1，旧数据读不动时安全回到示例，不留半截状态。 */
export const SCHEMA_VERSION = 4;
/** 每份文档各留多少份历史快照。必须在首次读档前初始化：读旧存档时会立即规整
 * 历史版本，把它留在文件后部会触发暂时性死区并让整份工作区错误回退为示例。 */
const VERSIONS_PER_SET = 20;
/* 公司标记用的颜色。取自示例里已在用的那几支，保证新建的机会和原有的看着是一家的。
   放在这儿而不是挨着用它的 hue()：读存档那一道（normOpp → companyMark → hue）在
   模块求值时就跑，const 声明在它后面的话那时候还没初始化，读档整个失败、静默退回
   示例——用户看到的是「我的东西全没了」。 */
const HUES = ["#0ea972", "#2e6ee6", "#7358f6", "#c9820f", "#dc3b34", "#565d62"];

/**
 * 原始品牌名与规范雇主一起落库。previousSource 用于读已经归一过的存档：不能下一次
 * normWorkspace 又把「微信」这条来源抹掉。
 */
function companyFields(raw: string, url?: string, previousSource?: string): Pick<Opportunity, "company" | "companySourceName" | "companyShort" | "markHue"> {
  const current = identifyCompany(raw, url);
  const previous = previousSource?.trim() ? identifyCompany(previousSource, url) : null;
  const sourceName =
    previous && previous.name === current.name && previous.sourceName !== current.name
      ? previous.sourceName
      : current.resolved
        ? current.sourceName
        : undefined;
  return { company: current.name, companySourceName: sourceName, ...companyMark(current.name) };
}

/** 简历某一条的取舍。现在只记决定，将来要存改后的正文时加 text 字段即可。 */
export interface BulletState {
  /** true = 采纳了 AI 的改写，false = 保留原句；没有这条记录就是还没决定 */
  accepted?: boolean;
}

/** 主档简历的一个历史版本。新建、导入、更换、恢复旧版时各记一份快照。 */
export interface ResumeVersion {
  id: string;
  /** ISO 时间 */
  at: string;
  /** 这一版怎么来的：从空白新建 / 首次导入 / 换了一份 / 从旧版恢复 */
  kind: "create" | "import" | "replace" | "restore" | "generated" | "edited" | "sync" | "migration";
  text: string;
  /** 该快照自己的不可变修订号；旧数据缺失时统一按 1 处理，绝不借用当前文档修订号。 */
  revision?: number;
  /** 这次快照对应的内容语言；旧快照缺失时恢复动作会检测一次再写回。 */
  language?: ResumeLanguage;
  /**
   * 属于哪一份主档（见 ResumeSet）。只有一份主档时为空——此时列表里的快照就是这
   * 唯一一份主档的历史。新建第二份主档时，为现存的快照统一写上第一份主档的 id，
   * 于是「这一份主档的历史」永远是一次相等比较，不必为旧存档缺这个字段留特例。
   */
  setId?: string;
  /** 派生稿快照对应的源文档。语言版恢复时必须与正文一起恢复，不能借用当前值。 */
  sourceSetId?: string;
  /** 派生稿快照生成时的源文档版次，只记录生成来源。 */
  sourceRevision?: number;
  /** 语言版快照生成时的源文内容指纹，只记录生成来源。 */
  src?: string;
}

const RESUME_VERSION_KINDS = new Set<ResumeVersion["kind"]>([
  "create", "import", "replace", "restore", "generated", "edited", "sync", "migration",
]);

/** Equal timestamps are common when importing history. A comparator returning
 * -1 for both directions reverses those entries on every normalization, making
 * unchanged profiles look dirty forever. Stable IDs also make the retained
 * history independent of which device supplied the input first. */
export function compareResumeVersions(a: ResumeVersion, b: ResumeVersion): number {
  if (a.at !== b.at) return a.at < b.at ? 1 : -1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * 旧账号的快照没有 id；仅按 at 去重又会吞掉同一毫秒内来自两台设备的两份修改。
 * 这里用快照事实生成稳定 id：同一份旧快照在两台设备得到同一个 id，不同正文不会
 * 因为时间相同而互相覆盖。所有本地读取与云端合并都走这一条规整规则。
 */
export function normalizeResumeVersion(input: unknown): ResumeVersion | null {
  if (!input || typeof input !== "object") return null;
  const value = input as Partial<ResumeVersion>;
  if (typeof value.at !== "string" || !value.at || typeof value.text !== "string") return null;
  const kind = RESUME_VERSION_KINDS.has(value.kind as ResumeVersion["kind"])
    ? (value.kind as ResumeVersion["kind"])
    : "replace";
  const setId = typeof value.setId === "string" && value.setId ? value.setId : undefined;
  const sourceSetId = typeof value.sourceSetId === "string" && value.sourceSetId ? value.sourceSetId : undefined;
  const raw = `${value.at}\u0000${kind}\u0000${setId ?? ""}\u0000${value.text}`;
  const id = typeof value.id === "string" && value.id.trim()
    ? value.id.trim()
    : `rv-legacy-${hashStableIdentity(raw)}`;
  return {
    id,
    at: value.at,
    kind,
    text: value.text,
    ...(typeof value.revision === "number" && value.revision > 0 ? { revision: Math.floor(value.revision) } : {}),
    ...(value.language === "zh" || value.language === "en" ? { language: value.language } : {}),
    ...(setId ? { setId } : {}),
    ...(sourceSetId ? { sourceSetId } : {}),
    ...(typeof value.sourceRevision === "number" && value.sourceRevision > 0
      ? { sourceRevision: Math.floor(value.sourceRevision) }
      : {}),
    ...(typeof value.src === "string" ? { src: value.src } : {}),
  };
}

export type ResumeDocumentKind = "base" | "custom" | "translation" | "job";

export interface ResumeTranslationMetadata {
  src: string;
  generatedAt?: string;
  editedAt?: string;
  pendingReview?: Array<"name">;
  generatedNodeHashes?: Record<string, string>;
  editedNodeIds?: string[];
}

export interface TailoredSuggestion {
  id?: string;
  from: string;
  to: string;
  why: string;
  requirement: string;
}

export interface TailoredMetadata {
  summary: string;
  summaryWhy: string;
  bullets: TailoredSuggestion[];
  cannotCover: string[];
  decisions: Record<string, boolean>;
  pendingReviewSuggestionIds?: string[];
  /** 多设备对同一建议作出相反决定时，两端事实都保留并回到待确认。 */
  decisionConflicts?: Record<string, { mine: boolean; theirs: boolean; at: string }>;
  src?: string;
  generatedNodeHashes?: Record<string, string>;
  /** 用户在岗位版中亲自改过的节点。 */
  editedNodeIds?: string[];
  editedAt?: string;
}

/**
 * 一份可编辑简历文档。基础版、自定义副本、语言版与岗位版共用同一种身份、正文、
 * 乐观锁和历史模型；类型专属的生成信息只作为 metadata 附在同一文档上。
 */
export interface ResumeSet {
  id: string;
  /** 所属简历档案。每个档案恰有一份 base；语言版、岗位版和复制版都继承它。 */
  resumeFileId?: string;
  /** 用户自定的名称，例如「产品方向」。空名称不接受，见 setName */
  name: string;
  /** 这份文档唯一的正文事实；v3 起不再镜像到 Workspace.resumeText。 */
  text: string;
  /** 最后一次改动（ISO）。跨设备合并同一份主档时据此判先后 */
  at: string;
  /** 这份主档的内容语言；未写表示迁移前的旧存档。 */
  language?: ResumeLanguage;
  /** 每份 resumeFileId 档案恰有一个 base；其余类型是该档案内的独立派生版本。 */
  kind?: ResumeDocumentKind;
  /**
   * 文档级乐观锁。正文、语言、名称和归档状态每次正式写入都递增；异步生成和跨设备
   * 合并用它识别“同一个旧版本分叉”，不再依赖两台设备可能不一致的时钟。
   */
  revision?: number;
  /** 自定义副本从哪份文档派生，以及派生时源文档处于哪一版。 */
  sourceSetId?: string;
  sourceRevision?: number;
  /** 派生稿最初生成后的逐节点事实，用来识别用户后来手工改过的内容。 */
  generatedNodeHashes?: Record<string, string>;
  /** 这份文档上次生成时的快照，供主动重新生成时保留手工修改。 */
  generatedSnapshotText?: string;
  /** 跨设备同时编辑同一版时保留下来的冲突副本指向原文档。 */
  conflictOf?: string;
  /** 同一建议的并发取舍；沿用岗位适配里的建议审核入口。 */
  syncConflicts?: ResumeSyncConflict[];
  /** 语言版的目标语言；只有 kind=translation 时存在。 */
  translationLanguage?: "en" | "zh";
  /** 岗位版所对应的机会；只有 kind=job 时存在。 */
  opportunityId?: string;
  /** 语言版生成/校验信息。正文仍只在本层 text。 */
  translation?: ResumeTranslationMetadata;
  /** 岗位版建议与取舍。正文仍只在本层 text。 */
  tailoring?: TailoredMetadata;
  /**
   * 名称是系统自动取的（「简历 2」这种），用户还没自己命名。
   *
   * 为什么要记这一位：新建一份简历时不该先要求他起名——他要的是「加一份」，
   * 名字是结果的属性，不是前置条件。所以先给个占位名，等这份有了正文，就从
   * 正文里认出职位来替换掉它（见 setResumeText）。他自己改过名之后这一位清掉，
   * 此后再也不动他起的名字。
   */
  auto?: boolean;
  /** 归档时间。归档只从当前工作区收起，不删除正文、历史或版式。 */
  archivedAt?: string;
}

/** 删除记号前缀。历史快照和主档都按并集合并，没有墓碑就会在下一台设备同步时复活。 */
export const RESUME_VERSION_MARK = "resume-version:";
export const RESUME_SET_MARK = "resume-set:";

/** 每个账户可保留的独立简历档案上限；每份档案内部各有一个基础版。 */
export const MAX_RESUME_SETS = 8;

export interface ResumeSyncConflict {
  id: string;
  field: string;
  mine: string;
  theirs: string;
  at: string;
}

export interface DerivedResumeVersion {
  id?: string;
  text: string;
  at: string;
  kind: "generated" | "edited";
}

/** 针对一个岗位改写出来的简历，连同用户对每条的取舍 */
export interface TailoredDoc {
  /** 岗位版本自己的稳定文档 id。 */
  id?: string;
  /** 一份可独立继续编辑的完整正文；旧数据缺失时从基础版迁移一次。 */
  text?: string;
  /** 岗位版本的正式保存版次。 */
  revision?: number;
  /** 生成时绑定的源文档与版次，晚到结果不能写进别的文档。 */
  sourceSetId?: string;
  sourceRevision?: number;
  summary: string;
  summaryWhy: string;
  bullets: TailoredSuggestion[];
  cannotCover: string[];
  /** 键是稳定 suggestionId；旧下标键在读取时迁移一次。 */
  decisions: Record<string, boolean>;
  /** 重新生成后没有可迁移决定的建议，必须再次由用户审阅。 */
  pendingReviewSuggestionIds?: string[];
  decisionConflicts?: Record<string, { mine: boolean; theirs: boolean; at: string }>;
  /** 生成时间（ISO），界面显示「什么时候改的」 */
  at: string;
  /** 最近一次手工保存正文的时间；只改 AI 建议取舍不会写这一位。 */
  editedAt?: string;
  /** 生成时基础简历的内容指纹，只记录生成来源。 */
  src?: string;
  generatedNodeHashes?: Record<string, string>;
  generatedSnapshotText?: string;
  /** 用户亲自修改过的岗位版节点。 */
  editedNodeIds?: string[];
  /** 岗位版本自己的最近二十个正文快照；重新生成和手工保存都不会抹掉上一版。 */
  versions?: DerivedResumeVersion[];
}

export interface Workspace {
  v: number;
  savedAt: string;
  opportunities: Opportunity[];
  stories: Story[];
  /** Account-bound review artifacts survive closing, navigation and cloud sync. */
  storyImports?: StoryImportDraft[];
  /** 键是简历条目 id */
  bullets: Record<string, BulletState>;
  /** v2 兼容输入；v3 读档后会迁移到唯一 ResumeSet，随后删除。 */
  resumeText?: string;
  /** v2 兼容输入；v3 中更新时间属于对应 ResumeSet.at。 */
  resumeUpdatedAt?: string;
  /**
   * 针对某条机会改写出来的简历，键是机会 id。
   * 存的是改写结果加上他对每条的取舍——不存就切个页面全没了，等于每次都要重跑一遍
   * 模型，既慢又费。
   */
  tailored?: Record<string, TailoredDoc>;
  /**
   * 主档简历的历史版本，最新的在前。改简历这件事天然要留底：投过某一版之后又改了，
   * 得能回头看当时投出去的是什么。只在文本真的变了时记，封顶二十份。
   */
  resumeVersions?: ResumeVersion[];
  /** 账户内的多份简历档案；每份档案一个基础版，并可带独立派生版本。 */
  resumeSets?: ResumeSet[];
  /** 当前在编辑并被全站统一 current-version API 读取的文档。 */
  activeSetId?: string;
  /** v2 兼容输入；v3 中语言属于对应 ResumeSet.language。 */
  resumeLanguage?: ResumeLanguage;
  /**
   * 每份主档各自拥有的语言版本。键由 `resumeTranslationKey(setId, lang)` 生成；
   * 旧工作区里的 `en` / `zh` 键仍会在读取时迁移兼容。
   */
  resumeTranslations?: Record<string, ResumeTranslation>;
  /**
   * 排版稿的版式档位，键是版本（"master" / "tr-en" / "tr-zh" / 机会 id）。
   *
   * 原来它只是组件里的 useState：调好字号行距，切个页面回来全没了——这不是少个
   * 功能，是丢数据。按版本各存一份，是因为一份定制版本为了塞进一页把字号调小，
   * 不该把主档的字号也跟着改掉；那是两份要分别投出去的稿子。
   */
  sheetStyles?: Record<string, SheetStyle>;
  /**
   * 简历照片。一个工作区一份，不按版本分——照片是这个人，不是这一版稿子。
   * 为什么不进主档纯文本，见 data/types.ts 的 ResumeAvatar。
   */
  avatar?: ResumeAvatar;
  /**
   * 照片最后一次上传或删除的时间。照片本身不存在不能表示“从未上传”还是
   * “明确删除”；没有这个时间戳，云端的旧照片会在下一次同步时被当成缺失数据
   * 补回来。
   */
  avatarUpdatedAt?: string;
  /**
   * 这一版不显示哪几段经历，键是版本（与 sheetStyles 同一套键），值是条目指纹。
   * 藏的是纸上那一段，主档正文不动——模型读到的仍是完整的履历。
   */
  hiddenEntries?: Record<string, string[]>;
  /**
   * 各版本不印院校事实标签的学校 id。默认显示，用户关掉后才记一条。
   *
   * 存稳定 schoolId，不存“985”“QS Top 20”这类展示字符串：排名届次或去重规则
   * 更新时，旧选择仍表示“这所学校的标签不印”，不会把过期文案钉死在简历里。
   */
  hiddenSchoolTags?: Record<string, string[]>;
  /**
   * 用户有没有动过。没动过的工作区里全是示例道具，登录后该被云端整个覆盖，
   * 而不是拿去和云端合并——否则第二台设备一登录就把示例数据混进真数据里。
   */
  touched?: boolean;
  /** 上次与云端对齐的时间（ISO）。设置里显示，也用来判断要不要提示同步。 */
  syncedAt?: string;
  /**
   * 删掉的机会：id → 删除时间（ISO）。光从列表里拿掉不够——另一台设备上那条还在，
   * 一合并就又回来了。留个记号，合并时才知道「这不是对方新增的，是我这边删的」。
   */
  removed?: Record<string, string>;
  /**
   * 处理过的邮件 id。不记的话每次扫描都会把同一封信再摆一遍——他上次已经确认或
   * 忽略过了，第二次再问就是噪音，多扫几次这一屏就没法用了。
   */
  mailSeen?: Record<string, true>;
  /** 已经看过的通知，键是通知 id（见 lib/notifications.ts） */
  notifRead?: Record<string, true>;
  /**
   * 用户自己的显示名与头衔。之前界面上永远是示例人物那个名字，「编辑资料」
   * 只弹一句提示——那是他自己的名字，本该能改。
   */
  profile?: { name?: string; title?: string };
  /**
   * 上一轮找岗位的结果。搜一轮要跑几十秒、还要花模型的钱，关掉页面就丢太浪费；
   * 存下来还能算出「这次比上次多了哪些」。
   */
  jobSearch?: {
    resultContract?: typeof JOB_SEARCH_RESULT_CONTRACT_VERSION;
    /** Exact resume deliverable against which every score and hard gap was computed. */
    resumeArtifactId?: JobSearchResumeArtifactId;
    at: string;
    terms: string[];
    /** JobHit 加上打分结果，形状见 lib/job-match.ts 的 MatchedHit */
    hits: unknown[];
    /** 本轮真正执行过的查询、目标与来源终态；刷新页面后仍能解释结果是否完整。 */
    plan?: unknown;
    execution?: unknown;
    receipts?: unknown[];
    sources?: unknown[];
    hydration?: unknown[];
    /** 搜索框里已经编辑、但尚未形成完整结果快照的目标。 */
    pendingTerms?: string[];
    /**
     * 正在执行或被中断的搜索草稿。它保存精确来源检查点，但绝不替换上一次完整结果；
     * 重新进入页面或再次点击搜索时，可以从同一 plan/execution 继续。
     */
    draft?: {
      /** Exact resume deliverable frozen when this resumable run started. */
      resumeArtifactId?: JobSearchResumeArtifactId;
      at: string;
      terms: string[];
      hits: unknown[];
      plan?: unknown;
      execution?: unknown;
      receipts?: unknown[];
      sources?: unknown[];
      hydration?: unknown[];
    };
    /** 已经收进看板的那些 hit id，列表上不再显示「收进看板」 */
    taken: Record<string, true>;
  };
}

function seed(): Workspace {
  return {
    v: SCHEMA_VERSION,
    savedAt: "",
    // 深拷贝：示例数组是模块级常量，直接引用会被就地改掉，恢复示例就回不去了。
    // 同时打上 sample 标记——界面据此标出「示例」，并在用户有了自己的数据后让位。
    opportunities: (JSON.parse(JSON.stringify(demo.opportunities)) as Opportunity[]).map((o) => ({ ...o, sample: true })),
    stories: (JSON.parse(JSON.stringify(demo.stories)) as Story[]).map((s) => ({ ...s, sample: true })),
    bullets: {},
    touched: false,
  };
}

/** 工作区里还全是示例道具？跨设备同步据此决定是覆盖还是合并。 */
export function isPristine(w: Workspace = ws): boolean {
  return !w.touched;
}

/**
 * 把存档里那批示例换成这一版的示例。读存档时过一道，只在内存里换，不主动写盘。
 *
 * 为什么要有这一道：示例是**第一次打开时种进本地存档**的，此后再不更新。示例本身
 * 改了（换公司、换岗位、修文案），已经打开过产品的人一辈子看不到——而那恰恰是最该
 * 看到的一批人。
 *
 * 边界三条，缺一条都会伤到人：
 *
 * 1. **动过一个字就不碰。** `touched` 是用户操作留下的记号（见 commit），建过机会、
 *    贴过简历、存过经历、改过设置都会打上。有这个记号就原样返回，一个字段都不动。
 * 2. **只换，不塞。** 存档里现在没有示例，说明它们是被撤掉的（登录时 dropSamples
 *    干的，或者同步把整份换成了云端那份），那是一个明确的决定，不许在这里推翻。
 *    所以先看有没有示例可换，没有就返回原件。
 * 3. **只动示例那几条，其余原样带走。** 这里不能返回一份新的 seed()：`touched` 为
 *    false 的存档里照样可能有东西——已登录但云端还没有机会的人，同步会把云端的简历、
 *    偏好合进来而不打「动过」的记号。所以是 `...w` 摊开、只替换两个数组。
 *
 * 换进来的仍然带 sample 记号，界面上照旧标着「示例」。
 */
function refreshSamples(w: Workspace): Workspace {
  if (w.touched) return w;
  const mine = w.opportunities.filter((o) => !o.sample);
  const myStories = w.stories.filter((s) => !s.sample);
  // 一条示例都没有：撤掉是有人做过的决定，不要塞回去
  if (mine.length === w.opportunities.length && myStories.length === w.stories.length) return w;
  const fresh = seed();
  return {
    ...w,
    opportunities: [...mine, ...fresh.opportunities],
    stories: [...myStories, ...fresh.stories],
  };
}

/**
 * 示例让位：用户一有自己的东西，示例就退到列表末尾。
 * 退而不删——删了他想再看一眼「一条填满的机会长什么样」就没处看了；而排在真数据
 * 后面，加上条目上的示例标记，就不会被误当成自己投过的岗位。
 */
export function yieldToReal<T extends { sample?: boolean }>(list: T[]): T[] {
  const real = list.filter((x) => !x.sample);
  return real.length ? [...real, ...list.filter((x) => x.sample)] : list;
}

/**
 * 把示例道具全部撤掉。登录之后调一次。
 *
 * 登录这个动作的含义是「这是我的工作台」。这时候还混着示例公司、示例经历、
 * 示例简历，人分不清哪些是自己的——他会以为自己在看一个演示，或者更糟：
 * 拿着示例公司去定制简历、去排一场面试。示例的用处只在「还没有自己的东西时
 * 给他看看这产品长什么样」，登录之后这个用处就没有了。
 *
 * 只删打了 sample 记号的，他自己的一条不碰。
 *
 * 不打「动过」的记号（touch=false）。撤示例是版本行为，不是这个人改了什么东西。
 * 原来打了，代价很具体：AppShell 每次登录都是先 dropSamples 再 syncNow，于是同步
 * 走到 doSync 时 touched 必然是 true，那句
 *   const fresh = !stored.touched && remote.jobs.length > 0
 * 永远算不出 true，「本地没动过就整份采用云端」这条安全阀在真实路径上从来没生效过
 * （2026-08-21 查出来的）。它本该是换设备、换账号时最省事的那条路。
 */
export function dropSamples(): boolean {
  const opps = ws.opportunities.filter((o) => !o.sample);
  const stories = ws.stories.filter((s) => !s.sample);
  if (opps.length === ws.opportunities.length && stories.length === ws.stories.length) return false;
  commit({ ...ws, opportunities: opps, stories }, false);
  return true;
}

/** 用户有没有自己的机会或经历。界面据此决定要不要提示「这些是示例」。 */
export function hasRealData(w: Workspace = ws): boolean {
  return w.opportunities.some((o) => !o.sample) || w.stories.some((s) => !s.sample);
}

export function useHasRealData(): boolean {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return hasRealData();
}

/**
 * 这份存档是不是这套结构。只验整体形状，不验每一条是否齐全——条目缺什么由
 * normWorkspace 逐条补。
 *
 * 原来这里还要求「每一条都得有 id 和 company」，那等于「一条读不懂的数据 ⇒ 整份
 * 存档判废、退回示例」。2026.08.16 云端拉回几条 V1 时代的岗位（那时候主键叫 slug、
 * 没有 id），这一句就把他整个工作区判成了不认识的东西：开页面看到的是示例，
 * 接着随便改一下就把示例写回存档盖掉了真数据。判废的代价永远比补一条大。
 */
function isWorkspace(x: unknown): x is Workspace {
  if (!x || typeof x !== "object") return false;
  const w = x as Partial<Workspace>;
  return (
    (w.v === 2 || w.v === 3 || w.v === SCHEMA_VERSION) &&
    Array.isArray(w.opportunities) &&
    Array.isArray(w.stories) &&
    !!w.bullets &&
    typeof w.bullets === "object"
  );
}

/**
 * 缺字段的机会条目补上安全默认值。
 *
 * 「先落空壳、生成好了再填满」的那条路（generating）在生成半路被打断（断网、
 * 登录失效、余额不足）时会留下缺 nextAction / risk 的半截条目，还会随云同步
 * 扩散到每台设备；而界面按完整形状直读（o.nextAction.label），一条半截数据就
 * 让整个应用在每台设备上反复崩——2026.08.16 线上真发生过。所以数据不论从
 * 本机读档还是云端拉回，都要过这一道。
 */
const STAGE_NAMES = new Set<Stage>([
  "sourced",
  "matched",
  "tailored",
  "applied",
  "screening",
  "interviewing",
  "offer",
  "closed",
]);

function normOpp(input: Opportunity): Opportunity {
  const arr = <T,>(v: T[] | undefined | null): T[] => (Array.isArray(v) ? v : []);
  const o = input;
  const company = typeof o.company === "string" ? o.company : "";
  const jobFactFields = ["company", "role", "location", "remote", "employmentType", "comp", "postedAt", "deadlineAt", "url", "applyUrl"] as const;
  const jobFactValues = o.jobFactValues && typeof o.jobFactValues === "object"
    ? Object.fromEntries(jobFactFields.flatMap((field) => {
        const values = Array.isArray(o.jobFactValues?.[field])
          ? o.jobFactValues[field].filter((value): value is string => typeof value === "string" && !!value.trim())
          : [];
        return values.length ? [[field, [...new Set(values)]]] : [];
      })) as Opportunity["jobFactValues"]
    : undefined;
  const rawMatch = o.jobMatch;
  const persistedMatch = rawMatch
    && Number.isFinite(rawMatch.score)
    && typeof rawMatch.label === "string"
    && typeof rawMatch.note === "string"
    && typeof rawMatch.assessedAt === "string"
    ? { ...rawMatch, score: Math.max(0, Math.min(100, rawMatch.score)) }
    : undefined;
  /* 迁移已经保存过搜索分、但旧版本漏掉解释数组的机会。官方来源身份能证明这个分
     来自岗位搜索，不把手建机会的默认 0 分误写成“已评估”。 */
  const legacyMatch = !persistedMatch
    && arr(o.fitFactors).length === 0
    && arr(o.jobSourceRefs).length > 0
    && Number.isFinite(o.fit)
    && o.fit > 0
    ? {
        score: Math.max(0, Math.min(100, o.fit)),
        label: "Search match",
        note: typeof o.source === "string" ? o.source : "",
        assessedAt: o.updatedAt ?? new Date(0).toISOString(),
      }
    : undefined;
  const jobMatch = persistedMatch ?? legacyMatch;
  const fitFactors = arr(o.fitFactors).length
    ? arr(o.fitFactors)
    : jobMatch ? [{ label: jobMatch.label, score: jobMatch.score, note: jobMatch.note }] : [];
  const id = typeof o.id === "string" && o.id.trim()
    ? o.id.trim()
    : `opp-${fnv1aBase36(`${company}\u0000${typeof o.role === "string" ? o.role : ""}\u0000${typeof o.url === "string" ? o.url : ""}\u0000${typeof o.updatedAt === "string" ? o.updatedAt : ""}`)}`;
  return {
    ...o,
    id,
    ...companyFields(company, o.url, o.companySourceName),
    nextAction:
      o.nextAction && typeof o.nextAction.label === "string" ? o.nextAction : { label: "", verb: "" },
    risk: o.risk && typeof o.risk.label === "string" ? o.risk : { level: "low", label: "" },
    fitFactors,
    tags: arr(o.tags),
    requirements: arr(o.requirements),
    research: arr(o.research),
    questions: arr(o.questions),
    rounds: arr(o.rounds),
    artifacts: arr(o.artifacts),
    timeline: arr(o.timeline),
    fit: jobMatch?.score ?? (typeof o.fit === "number" && Number.isFinite(o.fit) ? o.fit : 0),
    jobMatch,
    jd: typeof o.jd === "string" ? o.jd : "",
    comp: typeof o.comp === "string" ? o.comp : "",
    role: typeof o.role === "string" ? o.role : "",
    location: typeof o.location === "string" ? o.location : "",
    source: typeof o.source === "string" ? o.source : "",
    jobSourceRefs: arr(o.jobSourceRefs),
    jobStableIdentities: [...new Set(arr(o.jobStableIdentities).filter((value): value is string => typeof value === "string" && !!value.trim()))],
    jobFactValues,
    updated: typeof o.updated === "string" ? o.updated : "",
    /* 阶段决定徽标的颜色与文案，查表落空整屏就崩。认不出的一律当「刚收进」。 */
    stage: STAGE_NAMES.has(o.stage) ? o.stage : "sourced",
  };
}
/** 经历条目。和机会同理：界面直读 facts.length、period.match，缺一个就崩。 */
function normStory(s: Story): Story {
  const arr = <T,>(v: T[] | undefined | null): T[] => (Array.isArray(v) ? v : []);
  const str = (v: unknown): string => (typeof v === "string" ? v : "");
  return {
    ...s,
    title: str(s.title),
    org: str(s.org),
    period: str(s.period),
    tellAs: str(s.tellAs),
    avoid: str(s.avoid),
    bestFor: arr(s.bestFor),
    facts: arr(s.facts),
    traps: arr(s.traps),
    metrics: arr(s.metrics).filter((m) => m && typeof m === "object"),
  };
}

/**
 * 上一轮搜岗结果。hits 的形状是 unknown[]（来自岗位接口，随对方改版而变），
 * 而列表按 company / role 直读，缺一个就崩（`(c+r).toLowerCase` 在两个空值上
 * 得到数字，2026.08.16 线上真崩过整屏）。这里只保证「读得下去」：不是对象的
 * 整条丢掉，字符串字段补空串——搜岗结果丢一条无所谓，崩一屏不行。
 */
function normJobSearch(js: Workspace["jobSearch"]): Workspace["jobSearch"] {
  if (!js) return js;
  const hits = Array.isArray(js.hits)
    ? js.hits
        .filter((h): h is Record<string, unknown> => !!h && typeof h === "object")
        .map((h) => ({
          ...h,
          id: typeof h.id === "string" ? h.id : "",
          company: canonicalCompanyName(typeof h.company === "string" ? h.company : "", typeof h.url === "string" ? h.url : undefined),
          role: typeof h.role === "string" ? h.role : "",
          location: typeof h.location === "string" ? h.location : "",
          source: typeof h.source === "string" ? h.source : "",
        }))
    : [];
  const rawDraft = js.draft && typeof js.draft === "object" ? js.draft : undefined;
  const draft = rawDraft ? {
    ...((rawDraft.resumeArtifactId === null || typeof rawDraft.resumeArtifactId === "string")
      ? { resumeArtifactId: rawDraft.resumeArtifactId }
      : {}),
    at: typeof rawDraft.at === "string" ? rawDraft.at : "",
    terms: Array.isArray(rawDraft.terms) ? rawDraft.terms.filter((x): x is string => typeof x === "string") : [],
    hits: Array.isArray(rawDraft.hits)
      ? rawDraft.hits.filter((row) => !!row && typeof row === "object")
      : [],
    plan: rawDraft.plan && typeof rawDraft.plan === "object" ? rawDraft.plan : undefined,
    execution: rawDraft.execution && typeof rawDraft.execution === "object" ? rawDraft.execution : undefined,
    receipts: Array.isArray(rawDraft.receipts) ? rawDraft.receipts.filter((row) => row && typeof row === "object") : undefined,
    sources: Array.isArray(rawDraft.sources) ? rawDraft.sources.filter((row) => row && typeof row === "object") : undefined,
    hydration: Array.isArray(rawDraft.hydration) ? rawDraft.hydration.filter((row) => row && typeof row === "object") : undefined,
  } : undefined;
  return {
    resultContract: js.resultContract === JOB_SEARCH_RESULT_CONTRACT_VERSION
      ? JOB_SEARCH_RESULT_CONTRACT_VERSION
      : undefined,
    ...((js.resumeArtifactId === null || typeof js.resumeArtifactId === "string")
      ? { resumeArtifactId: js.resumeArtifactId }
      : {}),
    at: typeof js.at === "string" ? js.at : "",
    terms: Array.isArray(js.terms) ? js.terms.filter((x): x is string => typeof x === "string") : [],
    hits,
    plan: js.plan && typeof js.plan === "object" ? js.plan : undefined,
    execution: js.execution && typeof js.execution === "object" ? js.execution : undefined,
    receipts: Array.isArray(js.receipts) ? js.receipts.filter((row) => row && typeof row === "object") : undefined,
    sources: Array.isArray(js.sources) ? js.sources.filter((row) => row && typeof row === "object") : undefined,
    hydration: Array.isArray(js.hydration) ? js.hydration.filter((row) => row && typeof row === "object") : undefined,
    pendingTerms: Array.isArray(js.pendingTerms)
      ? js.pendingTerms.filter((x): x is string => typeof x === "string")
      : undefined,
    draft,
    taken: js.taken && typeof js.taken === "object" ? js.taken : {},
  };
}

/**
 * 上一次执行环境已经消失时留下的统一哨兵。err-text 会把它翻成当前语言的
 * 「上次生成被中断」，不把中文原文直接摆到英文界面。沿用对话存档已在用的值，
 * 旧版也读得懂。
 */
const GENERATING_LABELS = new Set(["生成中", "Generating", "生成中…", "Generating…"]);

/**
 * 把一条已经没有执行环境的机会收成可重试的失败态。
 *
 * generating 是「这一刻有一段 JavaScript 正在跑」，不是求职资产。它可以在当前
 * 页面的内存里存在，但一旦从本机存档或云端读回来，原来的 Promise / AbortController
 * 就不可能还在。所以要改成失败而不是继续转圈，并拨动 updatedAt 让这次修复能覆盖
 * 云端的旧标记。
 */
export function settleInterruptedOpportunity(o: Opportunity, at = new Date().toISOString()): Opportunity {
  if (!o.generating) return o;
  const placeholder = o.nextAction && !o.nextAction.verb && GENERATING_LABELS.has(o.nextAction.label);
  return {
    ...o,
    generating: false,
    genError: o.genError || INTERRUPTED_RUN_ERROR,
    ...(placeholder ? { nextAction: { label: "", verb: "" } } : {}),
    updatedAt: at,
  };
}

/**
 * 云端只存业务事实，不存当前标签页的运行态。本机真正在跑的时候仍然保留
 * generating，用来让管线和作战室同步显示；推到 gr_jobs 之前单独摘掉，防止刷新、
 * 关页或换设备之后把一颗已经没有任务支撑的转圈又拉回来。
 */
export function durableOpportunity(o: Opportunity): Opportunity {
  if (!("generating" in o)) return o;
  const { generating: _runtimeOnly, ...rest } = o;
  void _runtimeOnly;
  return rest as Opportunity;
}

function settleInterruptedWorkspace(w: Workspace): Workspace {
  const at = new Date().toISOString();
  const opportunities = w.opportunities.map((o) => settleInterruptedOpportunity(o, at));
  const storyImports = (w.storyImports ?? []).map((d) => d.status === "running" ? { ...d, status: "failed" as const, error: "interrupted", updatedAt: at } : d);
  const same = opportunities.every((o, i) => o === w.opportunities[i]) && storyImports.every((d, i) => d === w.storyImports?.[i]);
  return same ? w : { ...w, opportunities, storyImports };
}

function normStringListMap(value: unknown): Record<string, string[]> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out: Record<string, string[]> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!key || !Array.isArray(raw)) continue;
    const list = [...new Set(raw.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean))];
    if (list.length) out[key] = list;
  }
  return Object.keys(out).length ? out : undefined;
}

export interface ResumeIdentity {
  id: string;
  revision: number;
}

/**
 * Every surface that consumes a resume body must resolve this object first.
 * A document id alone is not enough: history delivery also needs the immutable
 * snapshot id and content fingerprint that the user is actually viewing.
 */
export interface ResumeArtifactRef {
  documentId: string;
  versionId?: string;
}

export interface ResumeArtifact {
  documentId: string;
  resumeFileId: string;
  kind: ResumeDocumentKind;
  revision: number;
  versionId?: string;
  historical: boolean;
  text: string;
  textHash: string;
  at: string;
  language: ResumeLanguage;
  /** Stable identity for exports, shares, browser upload and audit receipts. */
  artifactId: string;
}

export interface ResumeWriteResult {
  ok: boolean;
  suggestedName: string;
  /** 写入完成后的稳定身份。撤销必须拿这一版做乐观锁，不能依赖当时谁正被打开。 */
  identity?: ResumeIdentity;
}

export interface ResumeInitializationOptions {
  name?: string;
  kind?: ResumeVersion["kind"];
  language?: ResumeLanguage;
  auto?: boolean;
  /** 复制任意版本时只读取这份文档；新档案随后与来源完全解耦。 */
  copyFromId?: string;
  /** 与 copyFromId 配对；指定时复制该历史快照，而不是来源文档的当前正文。 */
  copyFromVersionId?: string;
  /** 复制派生文档当前成品时写入已经采纳后的正文；版式仍从 copyFromId 继承。 */
  copyResolvedText?: string;
}

interface ResumeStateInput {
  savedAt?: string;
  resumeText?: string;
  resumeUpdatedAt?: string;
  resumeLanguage?: ResumeLanguage;
  resumeVersions?: ResumeVersion[];
  resumeSets?: ResumeSet[];
  activeSetId?: string;
  tailored?: Record<string, TailoredDoc>;
  resumeTranslations?: Record<string, ResumeTranslation>;
}

function positiveRevision(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 1;
}

function hashStableText(value: string): string {
  return fnv1aBase36(value);
}

/* 建议身份要跨模型重排和多轮生成长期使用，32 位摘要会把不同证据误认成同一条。
 * 这里用四路相互搅拌的 32 位状态组成 128 位摘要；迁移决定时仍会再核对完整证据，
 * 因此摘要即使发生理论碰撞，也不能把一条建议的取舍带到另一条。 */
function hashStableIdentity(value: string): string {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ code, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ code, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ code, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ code, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  const words = [h1 ^ h2 ^ h3 ^ h4, h2 ^ h1, h3 ^ h1, h4 ^ h1];
  return words.map((word) => (word >>> 0).toString(16).padStart(8, "0")).join("");
}

/** 与 resume-translate 的语义节点契约一致，但留在纯数据层，避免 store → gen →
 * credits → store 的模块环。身份来自内容锚点，不来自数组位置。 */
function resumeNodeHashes(doc: ReturnType<typeof parseResumeWithSkeleton>): Record<string, string> {
  const nodes: Array<[string, string]> = [["name", doc.name]];
  const token = (value: string) => hashStableText(value.normalize("NFKC").replace(/[\s\p{P}\p{S}]+/gu, "").toLowerCase());
  const unique = (base: string, seen: Map<string, number>) => {
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base}~${count}`;
  };
  const contacts = new Map<string, number>();
  doc.contacts.forEach((text) => nodes.push([unique(`contact:${token(text)}`, contacts), text]));
  const sections = new Map<string, number>();
  doc.sections.forEach((section) => {
    const kind = kindOf(section.title);
    const anchor = kind === "generic" || kind === "compact" ? `title-${token(section.title)}` : `kind-${kind}`;
    const sectionId = unique(`section:${anchor}`, sections);
    nodes.push([`${sectionId}:title`, section.title]);
    const loose = new Map<string, number>();
    section.loose.forEach((text) => nodes.push([unique(`${sectionId}:loose:${token(text)}`, loose), text]));
    const entries = new Map<string, number>();
    section.entries.forEach((entry) => {
      const base = unique(`${sectionId}:entry:${entryKey(entry)}`, entries);
      nodes.push([`${base}:head`, entry.head]);
      if (entry.role) nodes.push([`${base}:role`, entry.role]);
      if (entry.dept) nodes.push([`${base}:department`, entry.dept]);
      if (entry.city) nodes.push([`${base}:city`, entry.city]);
      if (entry.meta) nodes.push([`${base}:date`, entry.meta]);
      const bullets = new Map<string, number>();
      entry.bullets.forEach((text) => nodes.push([unique(`${base}:bullet:${token(text)}`, bullets), text]));
    });
  });
  return Object.fromEntries(nodes.map(([id, text]) => [id, hashStableText(text)]));
}

const RESUME_DOCUMENT_KINDS = new Set<ResumeDocumentKind>(["base", "custom", "translation", "job"]);

function documentKind(value: unknown): ResumeDocumentKind | undefined {
  return RESUME_DOCUMENT_KINDS.has(value as ResumeDocumentKind) ? value as ResumeDocumentKind : undefined;
}

function derivedVersionAsResume(version: DerivedResumeVersion, setId: string): ResumeVersion | null {
  const normalized = normalizeDerivedVersions([version])[0];
  if (!normalized) return null;
  return {
    id: normalized.id!,
    at: normalized.at,
    kind: normalized.kind,
    text: normalized.text,
    setId,
  };
}

/**
 * v2 以前同时保存 `resumeText` 和当前 ResumeSet，两个字段会在保存、切换和同步竞速
 * 时分叉。v4 让所有可编辑版本都进入同一个文档集合；旧字段只在这里读一次，规整
 * 结果不再带回去。
 *
 * 旧账号里的每份“主档”各自成为一份简历档案的基础版；不能把历史多份简历误并成
 * 同一档案的 custom 副本。没有删除、覆盖或拼接任何正文。
 */
export function normalizeResumeState(input: ResumeStateInput): {
  resumeSets: ResumeSet[];
  activeSetId?: string;
  resumeVersions: ResumeVersion[];
} {
  const rawSets = Array.isArray(input.resumeSets)
    ? input.resumeSets.filter((item): item is ResumeSet => !!item && typeof item.id === "string" && !!item.id)
    : [];
  let sets: ResumeSet[] = rawSets.map((item) => ({
    ...item,
    ...(item.translation ? { translation: { ...item.translation } } : {}),
    ...(item.tailoring ? { tailoring: { ...item.tailoring } } : {}),
    name: typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 24) : "简历副本",
    text: typeof item.text === "string" ? item.text : "",
    at: typeof item.at === "string" && item.at ? item.at : input.savedAt || new Date(0).toISOString(),
    revision: positiveRevision(item.revision),
    kind: documentKind(item.kind),
  }));

  // 已停用的源文跟踪字段不再参与读写；正文、文档身份和历史版本保持原样。
  for (const document of sets) {
    for (const record of [document, document.translation, document.tailoring]) {
      if (!record) continue;
      delete (record as unknown as Record<string, unknown>).sourceNodeHashes;
      delete (record as unknown as Record<string, unknown>).sourceSnapshotText;
    }
    document.syncConflicts = document.syncConflicts?.filter(item => item.field.startsWith("tailoring.decisions."));
  }

  if (!sets.length && (typeof input.resumeText === "string" || input.resumeUpdatedAt || input.resumeLanguage)) {
    const text = input.resumeText ?? "";
    const language = input.resumeLanguage ?? (text.trim() ? detectResumeLanguage(text) : undefined);
    sets = [{
      id: "rs-base",
      name: guessResumeRole(text) || (language === "en" ? "Base resume" : "基础简历"),
      text,
      at: input.resumeUpdatedAt || input.savedAt || new Date(0).toISOString(),
      ...(language ? { language } : {}),
      kind: "base",
      resumeFileId: "rs-base",
      revision: 1,
    }];
  }

  /* 极老账号可能只在独立译文/岗位表里留下正文，主简历字段为空。先补一份明确的空
     基础版作为来源锚点，再迁移派生稿；否则这些真实文档会因为找不到 source 而丢失。 */
  if (!sets.length && (Object.keys(input.resumeTranslations ?? {}).length || Object.keys(input.tailored ?? {}).length)) {
    sets = [{
      id: "rs-base",
      name: "基础简历",
      text: "",
      at: input.savedAt || new Date(0).toISOString(),
      kind: "base",
      resumeFileId: "rs-base",
      revision: 1,
    }];
  }

  /* 已经有集合时，旧顶层正文仍可能是另一份真实内容。只要它不等于任何现有文档，
     就落成稳定 id 的迁移保留稿；重复规整会命中相同正文/id，不会越迁越多。 */
  const legacyText = typeof input.resumeText === "string" ? input.resumeText : undefined;
  if (sets.length && legacyText?.trim() && !sets.some((item) => item.text === legacyText)) {
    const id = `rs-legacy-top-${hashStableText(legacyText)}`;
    if (!sets.some((item) => item.id === id)) {
      sets.push({
        id,
        name: detectResumeLanguage(legacyText) === "en" ? "Recovered resume" : "迁移保留稿",
        text: legacyText,
        at: input.resumeUpdatedAt || input.savedAt || new Date(0).toISOString(),
        language: input.resumeLanguage ?? detectResumeLanguage(legacyText),
        kind: "base",
        resumeFileId: id,
        revision: 1,
      });
    }
  }

  /* 旧主档没有 kind/sourceSetId：它们本来就是用户的多份简历，每份都保留为独立档案
     的 base。只有带明确 sourceSetId 的 custom 才是档案内复制版。 */
  let primary = sets.filter((item) => item.kind !== "translation" && item.kind !== "job");
  if (!primary.length && sets.length) {
    const source = sets.find((item) => item.sourceSetId)?.sourceSetId;
    primary = [{
      id: source || "rs-base",
      name: "基础简历",
      text: "",
      at: input.savedAt || new Date(0).toISOString(),
      kind: "base",
      resumeFileId: source || "rs-base",
      revision: 1,
    }];
    sets = [...primary, ...sets];
  }
  const baseIds = new Set(primary
    .filter((item) => item.kind === "base" || !item.kind || (item.kind === "custom" && !item.sourceSetId))
    .map((item) => item.id));
  sets = sets.map((item) => {
    const existingKind = documentKind(item.kind);
    const kind: ResumeDocumentKind = existingKind === "translation" || existingKind === "job"
      ? existingKind
      : baseIds.has(item.id) ? "base" : "custom";
    const explicitSource = item.sourceSetId ? sets.find((candidate) => candidate.id === item.sourceSetId) : undefined;
    const resumeFileId = kind === "base"
      ? item.id
      : explicitSource?.resumeFileId ?? explicitSource?.id ?? item.resumeFileId ?? item.id;
    const next: ResumeSet = {
      ...item,
      kind,
      resumeFileId,
      revision: positiveRevision(item.revision),
    };
    if (kind === "base") {
      delete next.sourceSetId;
      delete next.sourceRevision;
      delete next.conflictOf;
    }
    return next;
  });

  const requestedActive = sets.find((item) => item.id === input.activeSetId);
  const fallbackBase = requestedActive?.kind === "base"
    ? requestedActive
    : sets.find((item) => item.kind === "base" && item.resumeFileId === requestedActive?.resumeFileId)
      ?? sets.find((item) => item.kind === "base");
  const baseId = fallbackBase?.id;
  let versions = (Array.isArray(input.resumeVersions) ? input.resumeVersions : [])
    .map(normalizeResumeVersion)
    .filter((version): version is ResumeVersion => !!version)
    .map((version) => version.setId || !baseId ? version : { ...version, setId: baseId });

  const appendVersion = (version: ResumeVersion | null) => {
    if (!version || versions.some((item) => item.id === version.id)) return;
    versions.push(version);
  };
  const upsertDerived = (candidate: ResumeSet, legacyVersions: DerivedResumeVersion[] = []) => {
    const sameIdentity = (item: ResumeSet) => item.id === candidate.id
      || (candidate.kind === "translation" && item.kind === "translation"
        && item.sourceSetId === candidate.sourceSetId && item.translationLanguage === candidate.translationLanguage)
      || (candidate.kind === "job" && item.kind === "job"
        && item.opportunityId === candidate.opportunityId && item.sourceSetId === candidate.sourceSetId);
    const index = sets.findIndex(sameIdentity);
    if (index < 0) sets.push(candidate);
    else {
      const current = sets[index];
      const candidateWins = positiveRevision(candidate.revision) > positiveRevision(current.revision)
        || (positiveRevision(candidate.revision) === positiveRevision(current.revision)
          && Date.parse(candidate.at) > Date.parse(current.at));
      const winner = candidateWins ? candidate : current;
      const loser = candidateWins ? current : candidate;
      sets[index] = winner;
      if (loser.text && loser.text !== winner.text) {
        appendVersion({
          id: `rv-migration-${hashStableText(`${winner.id}\u0000${loser.at}\u0000${loser.text}`)}`,
          at: loser.at,
          kind: "migration",
          text: loser.text,
          setId: winner.id,
        });
      }
    }
    for (const version of legacyVersions) appendVersion(derivedVersionAsResume(version, candidate.id));
  };

  const sourceFallback = sets.find((item) => item.kind === "base") ?? sets.find((item) => item.kind === "custom");
  for (const [key, raw] of Object.entries(input.resumeTranslations ?? {})) {
    if (!raw || typeof raw.text !== "string") continue;
    const parsed = /^set:(.+):(en|zh)$/.exec(key);
    const language = parsed?.[2] as "en" | "zh" | undefined
      ?? (key === "en" || key === "zh" ? key : undefined)
      ?? (raw.text.trim() ? detectResumeLanguage(raw.text) : undefined);
    if (language !== "en" && language !== "zh") continue;
    const sourceId = raw.sourceSetId ?? parsed?.[1] ?? sourceFallback?.id;
    const source = sets.find((item) => item.id === sourceId) ?? sourceFallback;
    if (!source) continue;
    const id = raw.id || `tr-${hashStableText(`${source.id}\u0000${language}`)}`;
    upsertDerived({
      id,
      name: language === "en" ? "English version" : "中文版",
      text: raw.text,
      at: raw.at || input.savedAt || new Date(0).toISOString(),
      language,
      kind: "translation",
      resumeFileId: source.resumeFileId ?? source.id,
      revision: positiveRevision(raw.revision),
      sourceSetId: source.id,
      sourceRevision: raw.sourceRevision ?? positiveRevision(source.revision),
      translationLanguage: language,
      generatedNodeHashes: raw.generatedNodeHashes,
      generatedSnapshotText: raw.text,
      translation: {
        src: raw.src,
        generatedAt: raw.generatedAt,
        editedAt: raw.editedAt,
        pendingReview: raw.pendingReview,
        generatedNodeHashes: raw.generatedNodeHashes,
        editedNodeIds: raw.editedNodeIds,
      },
    }, normalizeDerivedVersions(raw.versions));
  }

  for (const [oppId, raw] of Object.entries(input.tailored ?? {})) {
    if (!raw || !Array.isArray(raw.bullets)) continue;
    const source = sets.find((item) => item.id === raw.sourceSetId) ?? sourceFallback;
    if (!source) continue;
    const oldBullets = raw.bullets;
    const bullets = normalizeTailorSuggestions(oldBullets);
    const decisions = normalizeTailorDecisions(raw.decisions, oldBullets, bullets);
    const text = typeof raw.text === "string" ? raw.text : source.text;
    upsertDerived({
      id: raw.id || `job-${oppId}`,
      name: `岗位版 · ${oppId}`.slice(0, 24),
      text,
      at: raw.at || input.savedAt || new Date(0).toISOString(),
      language: source.language ?? (text.trim() ? detectResumeLanguage(text) : undefined),
      kind: "job",
      resumeFileId: source.resumeFileId ?? source.id,
      revision: positiveRevision(raw.revision),
      sourceSetId: source.id,
      sourceRevision: raw.sourceRevision ?? positiveRevision(source.revision),
      opportunityId: oppId,
      generatedNodeHashes: raw.generatedNodeHashes ?? resumeNodeHashes(parseResumeWithSkeleton(text)),
      generatedSnapshotText: raw.generatedSnapshotText ?? text,
      tailoring: {
        summary: raw.summary ?? "",
        summaryWhy: raw.summaryWhy ?? "",
        bullets,
        cannotCover: Array.isArray(raw.cannotCover) ? raw.cannotCover : [],
        decisions,
        pendingReviewSuggestionIds: raw.pendingReviewSuggestionIds
          ?? bullets.map((bullet) => bullet.id!).filter((id) => decisions[id] === undefined),
        decisionConflicts: raw.decisionConflicts ? { ...raw.decisionConflicts } : undefined,
        src: raw.src,
        generatedNodeHashes: raw.generatedNodeHashes ?? resumeNodeHashes(parseResumeWithSkeleton(text)),
        editedNodeIds: raw.editedNodeIds,
        editedAt: raw.editedAt,
      },
    }, normalizeDerivedVersions(raw.versions));
  }

  const activeSetId = sets.some((item) => item.id === input.activeSetId && !item.archivedAt)
    ? input.activeSetId
    : sets.find((item) => item.kind === "base" && !item.archivedAt)?.id
      ?? sets.find((item) => !item.archivedAt)?.id;
  return {
    resumeSets: sets,
    ...(activeSetId ? { activeSetId } : {}),
    resumeVersions: capVersions(versions.sort(compareResumeVersions)),
  };
}

/**
 * 把旧版只有一个主档时使用的 `master` 展示键迁到最终基础文档的稳定键。
 *
 * 冲突规则刻意是“旧值补底、已分档值覆盖”：旧键里独有的设置不会丢，而已经写到
 * `master:<baseId>` 的新设置代表用户后来明确调整过，必须优先。隐藏项没有互斥含义，
 * 因此取并集。完成后删除旧键，避免今后两份镜像再次分叉。
 */
export function normalizeResumePresentationState(
  input: Pick<Workspace, "sheetStyles" | "hiddenEntries" | "hiddenSchoolTags">,
  baseSetId?: string
): Pick<Workspace, "sheetStyles" | "hiddenEntries" | "hiddenSchoolTags"> {
  const sheetStyles = input.sheetStyles && typeof input.sheetStyles === "object" && !Array.isArray(input.sheetStyles)
    ? { ...input.sheetStyles }
    : {};
  const hiddenEntries = normStringListMap(input.hiddenEntries) ?? {};
  const hiddenSchoolTags = normStringListMap(input.hiddenSchoolTags) ?? {};
  if (!baseSetId) return { sheetStyles, hiddenEntries, hiddenSchoolTags };

  const target = masterSheetKey(baseSetId);
  const legacyStyle = sheetStyles.master;
  const scopedStyle = sheetStyles[target];
  if (legacyStyle || scopedStyle) sheetStyles[target] = { ...(legacyStyle ?? {}), ...(scopedStyle ?? {}) } as SheetStyle;
  delete sheetStyles.master;

  const mergeLegacyList = (map: Record<string, string[]>) => {
    const legacy = map.master ?? [];
    const scoped = map[target] ?? [];
    if (legacy.length || scoped.length) map[target] = [...new Set([...legacy, ...scoped])];
    delete map.master;
  };
  mergeLegacyList(hiddenEntries);
  mergeLegacyList(hiddenSchoolTags);
  return { sheetStyles, hiddenEntries, hiddenSchoolTags };
}

export function tailorSuggestionId(
  bullet: Pick<TailoredDoc["bullets"][number], "from" | "to" | "why" | "requirement">,
  occurrence = 0
): string {
  /* 一条来源只有一个建议时，身份不受模型换序或润色影响；同一来源产生多条建议时，
     再用改写事实与同内容出现次数区分，不能让两条建议落到同一个决定键。 */
  const from = bullet.from.replace(/\s+/g, " ").trim();
  const requirement = bullet.requirement.replace(/\s+/g, " ").trim();
  const to = bullet.to.replace(/\s+/g, " ").trim();
  const why = bullet.why.replace(/\s+/g, " ").trim();
  const base = `ts-${hashStableIdentity(`${from}\u0000${requirement}`)}`;
  return occurrence > 0
    ? `${base}-${hashStableIdentity(`${to}\u0000${why}`)}-${occurrence}`
    : base;
}

function tailorSuggestionEvidence(
  bullet: Pick<TailoredDoc["bullets"][number], "from" | "requirement">
): string {
  return `${bullet.from.replace(/\s+/g, " ").trim()}\u0000${bullet.requirement.replace(/\s+/g, " ").trim()}`;
}

function normalizeTailorSuggestions<T extends TailoredSuggestion>(bullets: readonly T[]): Array<T & { id: string }> {
  const bases = bullets.map((bullet) => tailorSuggestionId(bullet));
  const counts = new Map<string, number>();
  for (const base of bases) counts.set(base, (counts.get(base) ?? 0) + 1);
  const occurrences = new Map<string, number>();
  return bullets.map((bullet, index) => {
    const base = bases[index];
    if ((counts.get(base) ?? 0) === 1) return { ...bullet, id: base };
    const variant = `${base}:${hashStableIdentity(`${bullet.to}\u0000${bullet.why}`)}`;
    const occurrence = (occurrences.get(variant) ?? 0) + 1;
    occurrences.set(variant, occurrence);
    return { ...bullet, id: tailorSuggestionId(bullet, occurrence) };
  });
}

function stableTailorDecisionKey(
  key: string,
  originalBullets: TailoredDoc["bullets"],
  stableBullets: TailoredDoc["bullets"]
): string | undefined {
  if (key === "summary" || key === "-1") return "summary";
  const numeric = /^\d+$/.test(key) ? Number(key) : null;
  const originalIndex = numeric !== null ? numeric : (() => {
    const matches = originalBullets.flatMap((bullet, index) => bullet.id === key ? [index] : []);
    return matches.length === 1 ? matches[0] : -1;
  })();
  if (originalIndex >= 0) return stableBullets[originalIndex]?.id;
  return stableBullets.some((bullet) => bullet.id === key) ? key : undefined;
}

/** 旧岗位稿按数组下标存取舍；恢复、迁移和导出前统一换成建议的稳定身份。 */
function normalizeTailorDecisions(
  raw: unknown,
  originalBullets: TailoredDoc["bullets"],
  stableBullets: TailoredDoc["bullets"]
): Record<string, boolean> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const decisions: Record<string, boolean> = {};
  for (const [key, accepted] of Object.entries(raw)) {
    if (typeof accepted !== "boolean") continue;
    const stableKey = stableTailorDecisionKey(key, originalBullets, stableBullets);
    if (stableKey) decisions[stableKey] = accepted;
  }
  return decisions;
}

function normalizePendingTailorDecisions(
  raw: unknown,
  originalBullets: TailoredDoc["bullets"],
  stableBullets: TailoredDoc["bullets"],
  decisions: Record<string, boolean>
): string[] {
  if (Array.isArray(raw)) {
    return [...new Set(raw
      .filter((key): key is string | number => typeof key === "string" || typeof key === "number")
      .map((key) => stableTailorDecisionKey(String(key), originalBullets, stableBullets))
      .filter((key): key is string => !!key && decisions[key] === undefined))];
  }
  return [
    ...(decisions.summary === undefined ? ["summary"] : []),
    ...stableBullets.map((bullet) => bullet.id!).filter((id) => decisions[id] === undefined),
  ];
}

function normalizeDerivedVersions(value: unknown): DerivedResumeVersion[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is DerivedResumeVersion => !!item && typeof item === "object"
      && typeof (item as DerivedResumeVersion).text === "string"
      && typeof (item as DerivedResumeVersion).at === "string")
    .map((item) => ({
      ...item,
      /* 旧派生历史没有 id。32 位摘要在同毫秒、同 kind 的不同正文上可碰撞，随后
         appendVersion 会把后一份误当重复历史吞掉；沿用建议身份的 128 位稳定摘要。 */
      id: item.id || `dv-${hashStableIdentity(`${item.at}\u0000${item.kind}\u0000${item.text}`)}`,
      kind: item.kind === "generated" ? "generated" as const : "edited" as const,
    }))
    .slice(0, 20);
}

function snapshotDerived(text: string, at: string, kind: DerivedResumeVersion["kind"]): DerivedResumeVersion {
  return {
    id: `dv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    text,
    at,
    kind,
  };
}

function normWorkspace(w: Workspace): Workspace {
  const resume = normalizeResumeState(w);
  const baseSetId = resume.resumeSets.find((item) => item.kind === "base")?.id;
  const presentation = normalizeResumePresentationState(w, baseSetId);
  const next: Workspace = {
    ...w,
    v: SCHEMA_VERSION,
    opportunities: Array.isArray(w.opportunities) ? w.opportunities.map(normOpp) : [],
    stories: Array.isArray(w.stories) ? w.stories.filter((s) => s && typeof s === "object").map(normStory) : [],
    storyImports: mergeStoryImports(w.storyImports),
    ...resume,
    ...presentation,
    jobSearch: normJobSearch(w.jobSearch),
  };
  delete next.resumeText;
  delete next.resumeUpdatedAt;
  delete next.resumeLanguage;
  delete next.resumeTranslations;
  delete next.tailored;
  return next;
}

function load(): Workspace {
  /* 落地页展示台里的那一份只吃示例。他登录着的话，这里读本机存档就等于把他的
     真名、真简历、真机会摆到官网首页上——见 lib/embed.ts。本地开发验收只读取
     独立沙盒键，不接触真实工作区。 */
  const storageKey = workspaceStorageKey();
  if (!storageKey) return seed();
  if (typeof localStorage === "undefined") return seed();
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return seed();
    const parsed: unknown = JSON.parse(raw);
    /* 存档里那批示例可能是上一版的（示例只在第一次打开时种一次），过一道换新。
       他动过的东西一律不碰，见 refreshSamples 里的三条边界。 */
    if (!isWorkspace(parsed)) return seed();
    const normalized = refreshSamples(normWorkspace(parsed));
    const settled = settleInterruptedWorkspace(normalized);
    /* 只在内存里摘转圈不够：下次刷新还会读到同一个 true。读档修好就立即落回去，
       后面的自动同步再用新 updatedAt 把云端那份一起收掉。 */
    if (settled !== normalized) {
      localStorage.setItem(storageKey, JSON.stringify({ ...settled, savedAt: new Date().toISOString() }));
    }
    return settled;
  } catch {
    return seed();
  }
}

let ws: Workspace = load();
let version = 0;
/* 只有用户动作才推进这一份版本号。云端拉取、同步时间落盘也会推进 version，
   但它们不是一笔待上传的改动；自动同步据此区分“同步自己的写回”和“同步期间
   用户又改了内容”，避免后一种被当前那轮旧快照吞掉。 */
let userVersion = 0;
const subscribers = new Set<() => void>();

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function writeNow() {
  if (!isLocalCacheCurrent()) return;
  // 线上嵌入态仍只在内存里改；本地验收只落到隔离沙盒，不动真实工作区。
  const storageKey = workspaceStorageKey();
  if (!storageKey) return;
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(storageKey, JSON.stringify({ ...ws, savedAt: new Date().toISOString() }));
  } catch {
    // 配额满或隐私模式禁写：本轮改动仍在内存里，界面照常，只是关掉页面会丢
  }
}
function scheduleSave() {
  if (!workspaceStorageKey()) return;
  if (typeof localStorage === "undefined") return;
  if (saveTimer) clearTimeout(saveTimer);
  // 连续改动（拖动、连点采纳）只写最后一次，别让每一次按键都碰磁盘
  saveTimer = setTimeout(() => {
    saveTimer = null;
    writeNow();
  }, 300);
}

/** 攒着的那一次立刻写掉。改完 300 毫秒内关页面或跳走，攒着的改动本来会丢。 */
export function flushSave() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  writeNow();
}
/* pagehide 比 beforeunload 可靠：手机上和 Safari 的前进后退缓存只发这一个。 */
if (typeof window !== "undefined") window.addEventListener("pagehide", flushSave);

/**
 * 换上新的一份工作区并通知界面。
 * touch 默认 true——凡是用户操作引发的改动都要留下「动过」的记号。恢复示例、
 * 从云端拉回这两种情况不算用户改动，各自带自己的 touched 值进来。
 */
function commit(next: Workspace, touch = true) {
  ws = touch ? { ...next, touched: true } : next;
  version++;
  if (touch) userVersion++;
  scheduleSave();
  subscribers.forEach((f) => f());
}

export function getUserVersion() {
  return userVersion;
}

/** 整份换掉（从云端拉回来时用）。不额外打「动过」的记号，来什么是什么——
    但形状要过 normWorkspace 那一道：云端可能存着别的设备写上去的半截条目。 */
export function replaceWorkspace(next: Workspace) {
  commit(normWorkspace(next), false);
}

function now(): string {
  return new Date().toISOString();
}

export function subscribe(f: () => void): () => void {
  subscribers.add(f);
  return () => subscribers.delete(f);
}
export function getVersion(): number {
  return version;
}
export function getWorkspace(): Workspace {
  return ws;
}

/* ---- 改动 ------------------------------------------------------------------ */

export function addOpportunity(o: Opportunity) {
  // 重新添加一条同 id 的机会，要把删除记号撤掉，否则同步时又被当成「已删」抹了
  const removed = { ...(ws.removed ?? {}) };
  delete removed[o.id];
  commit({ ...ws, opportunities: [{ ...normOpp(o), updatedAt: now() }, ...ws.opportunities], removed });
}

export function updateOpportunity(id: string, patch: Partial<Opportunity>) {
  commit({
    ...ws,
    opportunities: ws.opportunities.map((o) => {
      if (o.id !== id) return o;
      const hasIdentityChange = typeof patch.company === "string" || typeof patch.url === "string";
      const identity = hasIdentityChange
        ? companyFields(
            typeof patch.company === "string" ? patch.company : o.company,
            typeof patch.url === "string" ? patch.url : o.url,
            typeof patch.company === "string" ? undefined : o.companySourceName
          )
        : {};
      return { ...o, ...patch, ...identity, ...stamps(o, patch), updatedAt: now() };
    }),
  });
}

/**
 * 阶段第一次进「已投递」时记下那一天。
 *
 * 管线上有一列「投递日」和一项「按投递日排序」，读的都是这个字段，而在此之前全站
 * 没有任何地方写过它：那一列每一行都是「—」，排序比较器对所有行都拿不到值，
 * 点列头行序永远不动。改阶段的入口有好几个（阶段菜单、代填交接、对话工具），
 * 所以写在这里，不在各处自己记——各处自己记必定漏一个。
 *
 * 只在「原来不是 applied、现在是」时写，并且已经有值就不覆盖：他把阶段来回改，
 * 或者从「面试中」退回「已投递」，都不该把最初投出去的日子改掉。
 */
function stamps(o: Opportunity, patch: Partial<Opportunity>): Partial<Opportunity> {
  if (patch.stage !== "applied" || o.stage === "applied" || o.appliedAt) return {};
  return { appliedAt: now() };
}

export function removeOpportunity(id: string) {
  commit({
    ...ws,
    opportunities: ws.opportunities.filter((o) => o.id !== id),
    removed: { ...(ws.removed ?? {}), [id]: now() },
  });
}

/**
 * 往某条机会的复盘时间线里加一条。模拟面试结束点「存入复盘」走这里——原来那个按钮
 * 只弹一句「已存入该岗位的复盘时间线」，其实没有任何地方存得下，去复盘里也看不到。
 * 最新的排在前面，和界面从上往下读的顺序一致。
 */
export function addRound(oppId: string, entry: RoundEntry) {
  commit({
    ...ws,
    opportunities: ws.opportunities.map((o) =>
      o.id === oppId
        ? { ...o, rounds: [entry, ...o.rounds.filter((round) => round.id !== entry.id)], updatedAt: now() }
        : o
    ),
  });
}

/** 撤销一条通过对话记进来的轮次。按 id 删，删不到就什么都不做。 */
export function removeRound(oppId: string, roundId: string) {
  commit({
    ...ws,
    opportunities: ws.opportunities.map((o) =>
      o.id === oppId ? { ...o, rounds: o.rounds.filter((r) => r.id !== roundId), updatedAt: now() } : o
    ),
  });
}

export function addStory(s: Story) {
  if (ws.stories.some((item) => item.id === s.id)) throw new Error("story-id-conflict");
  commit({
    ...ws,
    stories: [{ ...s, updatedAt: now() }, ...ws.stories],
    // 删过之后又加回同一条：撤掉那个删除记号，否则同步时它会被当成待删的旧货再删一次
    removed: dropMark(STORY_MARK + s.id),
  });
}


/** The review artifact and applied stories are committed together, never row by row. */
export function saveStoryImport(draft: StoryImportDraft): void {
  commit({ ...ws, storyImports: mergeStoryImports([{ ...draft, updatedAt: now() }], ws.storyImports) });
}
export function patchStoryImport(id: string, patch: Partial<StoryImportDraft>): void {
  const draft = ws.storyImports?.find((d) => d.id === id);
  if (draft) saveStoryImport({ ...draft, ...patch, id: draft.id });
}
export function finishStoryImport(id: string, candidates: Story[], rejected: number): boolean {
  const draft = ws.storyImports?.find((d) => d.id === id);
  if (!draft || draft.status !== "running") return false;
  const choices: StoryImportDraft["choices"] = {};
  for (const candidate of candidates) {
    const plan = planStory(candidate, ws.stories);
    choices[candidate.id] = {
      selected: plan.kind === "new" && !storyNeedsReview(candidate, draft.source.text),
      reviewed: false,
      signature: plan.signature,
    };
  }
  saveStoryImport({ ...draft, status: "review", candidates, choices, rejected, error: undefined });
  return true;
}
export function chooseStoryImport(
  id: string,
  candidateId: string,
  selected: boolean,
  reviewed = false,
  separate = false,
  replaceExisting?: boolean,
): void {
  const draft = ws.storyImports?.find((d) => d.id === id);
  const candidate = draft?.candidates.find((s) => s.id === candidateId);
  if (!draft || !candidate || draft.status !== "review") return;
  const plan = planStory(candidate, ws.stories);
  saveStoryImport({
    ...draft,
    choices: {
      ...draft.choices,
      [candidateId]: {
        selected,
        reviewed,
        separate,
        replaceExisting: separate ? false : (replaceExisting ?? draft.choices[candidateId]?.replaceExisting ?? false),
        signature: plan.signature,
      },
    },
  });
}
export function editStoryImport(id: string, candidate: Story): void {
  const draft = ws.storyImports?.find((d) => d.id === id);
  if (!draft || draft.status !== "review") return;
  const next = { ...candidate, sources: [storySource(draft.source, candidate.facts)] };
  saveStoryImport({
    ...draft,
    candidates: draft.candidates.map((s) => (s.id === next.id ? next : s)),
    choices: {
      ...draft.choices,
      [next.id]: { selected: false, reviewed: false, signature: planStory(next, ws.stories).signature },
    },
  });
}
export function applyStoryImport(id: string): {
  ok: boolean;
  receipt?: StoryImportDraft["receipt"];
  conflict?: boolean;
} {
  const draft = ws.storyImports?.find((d) => d.id === id);
  if (!draft) return { ok: false };
  if (draft.status === "applied") return { ok: true, receipt: draft.receipt };
  if (draft.status !== "review") return { ok: false };
  const before: Story[] = [],
    after: Story[] = [],
    created: string[] = [],
    updated: string[] = [];
  let stories = [...ws.stories],
    skipped = 0;
  const chosen = draft.candidates
    .filter((s) => draft.choices[s.id]?.selected && !draft.processedCandidates?.includes(s.id))
    .map((s) => ({
      ...s,
      title: s.title.trim(),
      facts: [...new Set(s.facts.map((f) => f.trim()).filter(Boolean))],
      metrics: s.metrics.filter((m) => m.value.trim() && m.label.trim()),
    }));
  for (const candidate of chosen) {
    if (!candidate.title) return { ok: false, conflict: true };
    const choice = draft.choices[candidate.id],
      plan = planStory(candidate, stories);
    if (plan.kind === "existing") {
      skipped++;
      continue;
    }
    if (
      choice.signature !== plan.signature ||
      (storyNeedsReview(candidate, draft.source.text) && !choice.reviewed) ||
      (plan.kind === "conflict" && !choice.separate && !choice.replaceExisting)
    )
      return { ok: false, conflict: true };
    if (plan.kind === "update" || (plan.kind === "conflict" && choice.replaceExisting)) {
      const previous = stories.find((s) => s.id === plan.targetId)!;
      const next = {
        ...mergeStoryEvidence(previous, candidate),
        ...(choice.replaceExisting ? { facts: candidate.facts, metrics: candidate.metrics } : {}),
        ...(choice.reviewed || choice.replaceExisting ? { confirmedAt: now() } : {}),
        updatedAt: now(),
      };
      before.push(previous);
      after.push(next);
      updated.push(next.id);
      stories = stories.map((s) => (s.id === next.id ? next : s));
    } else {
      // A same-ID concurrent result is never appended; identity conflicts require review.
      if (stories.some((s) => s.id === candidate.id) && !choice.separate) return { ok: false, conflict: true };
      const next = {
        ...candidate,
        ...(choice.reviewed ? { confirmedAt: now() } : {}),
        id: choice.separate ? "story-" + secureRandomUuid() : candidate.id,
        updatedAt: now(),
      };
      stories.unshift(next);
      created.push(next.id);
      after.push(next);
    }
  }
  skipped += draft.candidates.length - chosen.length;
  const receipt = { created, updated, skipped, before, after, candidateIds: chosen.map((s) => s.id) };
  const processedCandidates = [...new Set([...(draft.processedCandidates ?? []), ...receipt.candidateIds])];
  const pending = draft.candidates.some((s) => !processedCandidates.includes(s.id) && planStory(s, stories).kind !== "existing");
  const finished = {
    ...draft,
    source: pending ? draft.source : { ...draft.source, text: "" },
    candidates: pending ? draft.candidates : [],
    choices: pending ? draft.choices : {},
    processedCandidates,
    status: "applied" as const,
    receipt,
    updatedAt: now(),
  };
  commit({ ...ws, stories, storyImports: mergeStoryImports([finished], ws.storyImports) });
  flushSave();
  return { ok: true, receipt };
}
export function undoStoryImport(id: string): boolean {
  const draft = ws.storyImports?.find((d) => d.id === id),
    receipt = draft?.receipt;
  if (!draft || !receipt || receipt.undone) return false;
  if (receipt.after.some((s) => storyFingerprint(ws.stories.find((v) => v.id === s.id)) !== storyFingerprint(s)))
    return false;
  const removed = { ...(ws.removed ?? {}) };
  for (const id of receipt.created) removed[STORY_MARK + id] = now();
  const stories = ws.stories
    .filter((s) => !receipt.created.includes(s.id))
    .map((s) => {
      const old = receipt.before.find((v) => v.id === s.id);
      return old ? { ...old, updatedAt: now() } : s;
    });
  commit({
    ...ws,
    stories,
    removed,
    storyImports: mergeStoryImports(
      [{ ...draft, receipt: { ...receipt, undone: true },
        processedCandidates: (draft.processedCandidates ?? []).filter((id) => !receipt.candidateIds?.includes(id)), updatedAt: now() }],
      ws.storyImports,
    ),
  });
  flushSave();
  return true;
}

/**
 * 改一条经历。按 id 浅合并，示例条目一律拒绝。
 *
 * 经历库原来只有加和整批撤销，没有改：对话里说「把那条经历的教训改一下」，助手只能
 * 答一段文字，或者退一步重新抽一条，于是库里两条同名的经历。
 *
 * 示例条目挡在这里，不在调用方各自判断——它们是随版本带的虚构人物，改了之后既不是
 * 示例也不是他的经历，而且他一有自己的数据示例就整批让位，改动跟着一起消失。
 * 返回 false 让调用方能如实说「没改」，不是静默什么都不做。
 */
export function updateStory(id: string, patch: Partial<Story>): boolean {
  const cur = ws.stories.find((s) => s.id === id);
  if (!cur || cur.sample) return false;
  /* id 与 sample 不接受改写：前者是同步和撤销的锚，后者是「这是示例」这个事实。 */
  const { id: _id, sample: _sample, ...safe } = patch;
  commit({
    ...ws,
    stories: ws.stories.map((s) => (s.id === id ? { ...s, ...safe, updatedAt: now() } : s)),
  });
  return true;
}

/**
 * 删一条经历。
 *
 * 光从列表里拿掉不够：经历在同步层按 id 取并集（见 lib/sync.ts），另一台上那份还在，
 * 下一次同步就把它带回来了。所以同时写一个删除记号，规矩和机会、简历定制版那两处
 * 一样，只是键上加前缀，免得和机会的 id 撞。返回 false 让调用方能如实说「没删」。
 */
export function removeStory(id: string): boolean {
  const cur = ws.stories.find((s) => s.id === id);
  if (!cur || cur.sample) return false;
  commit({
    ...ws,
    stories: ws.stories.filter((s) => s.id !== id),
    removed: { ...(ws.removed ?? {}), [STORY_MARK + id]: now() },
  });
  return true;
}

/** 经历的删除记号前缀。机会用裸 id 作键，经历加前缀，两个 id 空间不至于撞上 */
export const STORY_MARK = "story:";

/** 撤销「对话里抽经历」用的：把刚加进来的几条按 id 收回去 */
export function removeStories(ids: string[]) {
  if (!ids.length) return;
  const drop = new Set(ids);
  commit({ ...ws, stories: ws.stories.filter((s) => !drop.has(s.id)) });
}

export function setBulletDecision(id: string, accepted: boolean) {
  commit({ ...ws, bullets: { ...ws.bullets, [id]: { accepted } } });
}

function jobDocument(oppId: string, w: Workspace = ws, sourceSetId?: string): ResumeSet | undefined {
  const jobs = (w.resumeSets ?? []).filter((item) => item.kind === "job" && item.opportunityId === oppId);
  if (sourceSetId) return jobs.find((item) => item.sourceSetId === sourceSetId);
  const active = currentResumeSet(w);
  if (active?.kind === "job" && active.opportunityId === oppId) return active;
  const activeSourceId = active?.kind === "translation" || active?.kind === "job" ? active.sourceSetId : active?.id;
  const exact = jobs.find((item) => item.sourceSetId === activeSourceId);
  if (exact) return exact;
  const sameFile = active?.resumeFileId
    ? jobs.filter((item) => item.resumeFileId === active.resumeFileId)
    : [];
  if (sameFile.length === 1) return sameFile[0];
  /* 已经处在某一份简历档案里时，找不到本档案的岗位稿就必须返回空。不能因为账户里
     恰好只有另一份档案生成过这个岗位，就把另一份岗位稿误当成当前稿。只有工作区
     完全没有当前文档的旧数据，才允许用“全局唯一”兼容早期未分档案的存量。 */
  if (active) return undefined;
  return jobs.length === 1 ? jobs[0] : undefined;
}

function derivedHistory(setId: string, w: Workspace = ws): DerivedResumeVersion[] {
  return (w.resumeVersions ?? [])
    .filter((version) => version.setId === setId)
    .map((version) => ({
      id: version.id,
      text: version.text,
      at: version.at,
      kind: version.kind === "generated" ? "generated" as const : "edited" as const,
    }));
}

function tailoredView(document: ResumeSet, w: Workspace = ws): TailoredDoc | undefined {
  const meta = document.tailoring;
  if (document.kind !== "job" || !document.opportunityId || !meta) return undefined;
  return {
    id: document.id,
    text: document.text,
    revision: positiveRevision(document.revision),
    sourceSetId: document.sourceSetId,
    sourceRevision: document.sourceRevision,
    summary: meta.summary,
    summaryWhy: meta.summaryWhy,
    bullets: meta.bullets.map((bullet) => ({ ...bullet })),
    cannotCover: [...meta.cannotCover],
    decisions: { ...meta.decisions },
    pendingReviewSuggestionIds: [...(meta.pendingReviewSuggestionIds ?? [])],
    decisionConflicts: meta.decisionConflicts ? { ...meta.decisionConflicts } : undefined,
    at: document.at,
    editedAt: meta.editedAt,
    src: meta.src,
    generatedNodeHashes: meta.generatedNodeHashes,
    generatedSnapshotText: document.generatedSnapshotText,
    editedNodeIds: meta.editedNodeIds,
    versions: derivedHistory(document.id, w),
  };
}

export function getTailored(oppId: string, w: Workspace = ws, sourceSetId?: string): TailoredDoc | undefined {
  const document = jobDocument(oppId, w, sourceSetId);
  return document ? tailoredView(document, w) : undefined;
}

export function setTailored(
  oppId: string,
  doc: Omit<TailoredDoc, "id" | "text" | "revision" | "sourceSetId" | "sourceRevision" | "decisions" | "at" | "editedAt" | "versions">,
  source: ResumeIdentity | null = currentResumeIdentity(),
  sourceText = source ? (ws.resumeSets ?? []).find((item) => item.id === source.id)?.text ?? "" : "",
  expectedExistingRevision?: number | null
): boolean {
  const liveSource = source ? (ws.resumeSets ?? []).find((item) => item.id === source.id) : null;
  /* 岗位稿只能直接归属档案 base。译稿、已有岗位稿或 custom 副本即使带着同一个
     resumeFileId，也不能继续作为 sourceSetId 形成 translation→job / job→job 链。 */
  if (!source || !liveSource || liveSource.kind !== "base"
    || positiveRevision(liveSource.revision) !== source.revision) return false;
  const canonicalSourceText = resolveResumeArtifact(ws, { documentId: liveSource.id })?.text ?? liveSource.text;
  /* source identity 正确但正文来自别的译稿/岗位稿，同样属于跨版本污染。生成结果回写前
     必须同时核对 base 修订号与逐字正文，不能只相信调用方传来的字符串。 */
  if (sourceText !== canonicalSourceText) return false;
  const existingDocument = jobDocument(oppId, ws, source.id);
  const existing = existingDocument ? tailoredView(existingDocument) : undefined;
  const previousArtifact = existingDocument
    ? resolveResumeArtifact(ws, { documentId: existingDocument.id })
    : null;
  if (expectedExistingRevision === null ? !!existing : expectedExistingRevision !== undefined
    && (!existing || positiveRevision(existing.revision) !== expectedExistingRevision)) return false;
  const existingBullets = existing?.bullets ?? [];
  const previousByStableId = new Map(normalizeTailorSuggestions(existingBullets).map((bullet, index) => [
    bullet.id,
    {
      storedId: existingBullets[index]?.id ?? bullet.id,
      evidence: tailorSuggestionEvidence(existingBullets[index] ?? bullet),
    },
  ]));
  const bullets = normalizeTailorSuggestions(doc.bullets);
  const decisions: Record<string, boolean> = {};
  for (const bullet of bullets) {
    const previous = previousByStableId.get(bullet.id!);
    /* 摘要只负责快速定位；完整来源与要求必须相同，才能迁移用户的明确取舍。 */
    const oldId = previous?.evidence === tailorSuggestionEvidence(bullet) ? previous.storedId : undefined;
    const decision = oldId ? existing?.decisions[oldId] : undefined;
    if (typeof decision === "boolean") decisions[bullet.id!] = decision;
  }
  if (existing?.summary === doc.summary && typeof existing.decisions.summary === "boolean") {
    decisions.summary = existing.decisions.summary;
  }
  const pendingReviewSuggestionIds = [
    ...(decisions.summary === undefined ? ["summary"] : []),
    ...bullets.map((bullet) => bullet.id!).filter((id) => decisions[id] === undefined),
  ];
  const generatedAt = now();
  const id = existingDocument?.id ?? `job-${hashStableText(`${source.id}\u0000${oppId}`)}`;
  const text = existingDocument?.text ?? canonicalSourceText;
  const name = ws.opportunities.find((item) => item.id === oppId)?.company
    ? `岗位版 · ${ws.opportunities.find((item) => item.id === oppId)!.company}`.slice(0, 24)
    : `岗位版 · ${oppId}`.slice(0, 24);
  const document: ResumeSet = {
    id,
    resumeFileId: liveSource.resumeFileId ?? liveSource.id,
    name,
    text,
    at: generatedAt,
    language: liveSource.language ?? (text.trim() ? detectResumeLanguage(text) : undefined),
    kind: "job",
    revision: positiveRevision(existingDocument?.revision) + (existingDocument ? 1 : 0),
    sourceSetId: source.id,
    sourceRevision: source.revision,
    opportunityId: oppId,
    generatedNodeHashes: existingDocument?.generatedNodeHashes ?? resumeNodeHashes(parseResumeWithSkeleton(text)),
    generatedSnapshotText: existingDocument?.generatedSnapshotText ?? text,
    tailoring: {
      summary: doc.summary,
      summaryWhy: doc.summaryWhy,
      bullets,
      cannotCover: [...doc.cannotCover],
      decisions,
      pendingReviewSuggestionIds,
      decisionConflicts: existing?.decisionConflicts ? { ...existing.decisionConflicts } : undefined,
      src: doc.src,
      generatedNodeHashes: existing?.generatedNodeHashes ?? resumeNodeHashes(parseResumeWithSkeleton(text)),
      editedNodeIds: existing?.editedNodeIds,
      editedAt: existing?.editedAt,
    },
  };
  const nextSets = existingDocument
    ? (ws.resumeSets ?? []).map((item) => item.id === existingDocument.id ? document : item)
    : [...(ws.resumeSets ?? []), document];
  const nextArtifact = existingDocument
    ? resolveResumeArtifact({ ...ws, resumeSets: nextSets }, { documentId: document.id })
    : null;
  const snapshot: ResumeVersion | null = existingDocument && previousArtifact && nextArtifact
    && previousArtifact.text !== nextArtifact.text
    ? {
        id: `rv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        text: previousArtifact.text,
        at: existingDocument.at,
        kind: existingDocument.tailoring?.editedAt ? "edited" : "generated",
        setId: existingDocument.id,
        revision: positiveRevision(existingDocument.revision),
        language: existingDocument.language,
      }
    : null;
  commit({
    ...ws,
    resumeSets: nextSets,
    resumeVersions: snapshot
      ? capVersions([snapshot, ...(ws.resumeVersions ?? [])])
      : ws.resumeVersions,
    // 删过之后又改了一版：撤掉那个删除记号，不然同步时它会把新的这版当成待删的旧货
    removed: dropMark(tailorRemovalMark(oppId, source.id)),
  });
  return true;
}

/** 岗位版本正文独立保存；expectedRevision 防止晚到保存覆盖另一处刚完成的编辑。 */
export function setTailoredText(oppId: string, text: string, expectedRevision?: number, sourceSetId?: string): boolean {
  const document = jobDocument(oppId, ws, sourceSetId);
  if (!document || (expectedRevision !== undefined && positiveRevision(document.revision) !== expectedRevision)) return false;
  if (document.text === text) return true;
  const editedAt = now();
  const currentArtifact = resolveResumeArtifact(ws, { documentId: document.id });
  const snapshot: ResumeVersion = {
    id: `rv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    /* 岗位稿的历史必须存用户当时真正看到、能够导出的成品正文，而不是尚未应用
       采纳决定的内部底稿。否则历史预览、复制和导出会静默退回基础版。 */
    text: currentArtifact?.text ?? document.text,
    at: document.at,
    kind: document.tailoring?.editedAt ? "edited" : "generated",
    setId: document.id,
    revision: positiveRevision(document.revision),
    language: document.language,
  };
  const rawGenerated = parseResumeWithSkeleton(document.generatedSnapshotText ?? document.text);
  const resolvedGenerated = document.tailoring
    ? resolveTailoredDocument(
        rawGenerated,
        tailoredView(document)!,
        detectResumeLanguage(document.text) === "en" ? "Summary" : "个人总结"
      )
    : rawGenerated;
  const generatedNodeHashes = resumeNodeHashes(resolvedGenerated);
  const currentNodeHashes = resumeNodeHashes(parseResumeWithSkeleton(text));
  const editedNodeIds = generatedNodeHashes
    ? Object.keys({ ...generatedNodeHashes, ...currentNodeHashes })
        .filter((id) => generatedNodeHashes[id] !== currentNodeHashes[id])
    : document.tailoring?.editedNodeIds ?? [];
  commit({
    ...ws,
    resumeSets: (ws.resumeSets ?? []).map((item) => item.id === document.id ? {
      ...item,
      text,
      revision: positiveRevision(item.revision) + 1,
      at: editedAt,
      tailoring: item.tailoring ? {
        ...item.tailoring,
        editedAt,
        editedNodeIds,
      } : item.tailoring,
    } : item),
    resumeVersions: capVersions([snapshot, ...(ws.resumeVersions ?? [])]),
  });
  return true;
}

/**
 * 将岗位历史恢复为当时那份完整成品。
 *
 * 历史里的 text 已经是当时真正预览/导出的正文；不能再套用“当前”的建议取舍，
 * 否则历史中采纳过的句子会被今天的拒绝决定重新改回去。恢复后把旧建议 overlay
 * 物化进正文并清空，后续编辑、复制、导出都只读取这一份精确文本。
 */
export function restoreTailoredVersion(
  oppId: string,
  versionId: string,
  expectedRevision?: number,
  sourceSetId?: string,
): boolean {
  const document = jobDocument(oppId, ws, sourceSetId);
  const version = document
    ? (ws.resumeVersions ?? []).find((item) => item.id === versionId && item.setId === document.id)
    : undefined;
  if (!document || !version
    || (expectedRevision !== undefined && positiveRevision(document.revision) !== expectedRevision)) return false;

  const restoredAt = now();
  const currentArtifact = resolveResumeArtifact(ws, { documentId: document.id });
  const snapshot: ResumeVersion = {
    id: `rv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    text: currentArtifact?.text ?? document.text,
    at: document.at,
    kind: document.tailoring?.editedAt ? "edited" : "generated",
    setId: document.id,
    revision: positiveRevision(document.revision),
    language: document.language,
  };
  const restoredDoc = parseResumeWithSkeleton(version.text);
  const restoredHashes = resumeNodeHashes(restoredDoc);
  commit({
    ...ws,
    resumeSets: (ws.resumeSets ?? []).map((item) => item.id === document.id ? {
      ...item,
      text: version.text,
      at: restoredAt,
      language: version.language ?? detectResumeLanguage(version.text),
      revision: positiveRevision(item.revision) + 1,
      generatedSnapshotText: version.text,
      generatedNodeHashes: restoredHashes,
      tailoring: item.tailoring ? {
        ...item.tailoring,
        summary: "",
        summaryWhy: "",
        bullets: [],
        decisions: {},
        pendingReviewSuggestionIds: [],
        decisionConflicts: undefined,
        generatedNodeHashes: restoredHashes,
        editedNodeIds: [],
        editedAt: restoredAt,
      } : item.tailoring,
    } : item),
    resumeVersions: capVersions([snapshot, ...(ws.resumeVersions ?? [])]),
  });
  return true;
}

/** Restore an exact tailored draft, including its decisions and timestamp. */
export function restoreTailored(oppId: string, doc: TailoredDoc | null, sourceSetId?: string) {
  if (!doc) {
    clearTailored(oppId, sourceSetId);
    return;
  }
  const source = (ws.resumeSets ?? []).find((item) => item.id === (doc.sourceSetId ?? sourceSetId));
  if (!source) return;
  const existing = jobDocument(oppId, ws, source.id);
  const originalBullets = doc.bullets;
  const bullets = normalizeTailorSuggestions(originalBullets);
  const decisions = normalizeTailorDecisions(doc.decisions, originalBullets, bullets);
  const document: ResumeSet = {
    id: doc.id || existing?.id || `job-${hashStableText(`${source.id}\u0000${oppId}`)}`,
    resumeFileId: source.resumeFileId ?? source.id,
    name: existing?.name ?? `岗位版 · ${oppId}`.slice(0, 24),
    text: doc.text ?? source.text,
    at: doc.at,
    language: existing?.language ?? source.language,
    kind: "job",
    revision: positiveRevision(doc.revision),
    sourceSetId: source.id,
    sourceRevision: doc.sourceRevision ?? positiveRevision(source.revision),
    opportunityId: oppId,
    generatedNodeHashes: doc.generatedNodeHashes,
    generatedSnapshotText: doc.generatedSnapshotText ?? doc.text ?? source.text,
    tailoring: {
      summary: doc.summary,
      summaryWhy: doc.summaryWhy,
      bullets,
      cannotCover: [...doc.cannotCover],
      decisions,
      pendingReviewSuggestionIds: normalizePendingTailorDecisions(
        doc.pendingReviewSuggestionIds,
        originalBullets,
        bullets,
        decisions
      ),
      decisionConflicts: doc.decisionConflicts ? { ...doc.decisionConflicts } : undefined,
      src: doc.src,
      generatedNodeHashes: doc.generatedNodeHashes,
      editedNodeIds: doc.editedNodeIds,
      editedAt: doc.editedAt,
    },
  };
  const keptVersions = (ws.resumeVersions ?? []).filter((version) => version.setId !== document.id);
  const restoredVersions = normalizeDerivedVersions(doc.versions)
    .map((version) => derivedVersionAsResume(version, document.id))
    .filter((version): version is ResumeVersion => !!version);
  commit({
    ...ws,
    resumeSets: existing
      ? (ws.resumeSets ?? []).map((item) => item.id === existing.id ? document : item)
      : [...(ws.resumeSets ?? []), document],
    resumeVersions: capVersions([...restoredVersions, ...keptVersions]),
    removed: dropMark(tailorRemovalMark(oppId, source.id)),
  });
}

/** 撤掉一个删除记号。删完又建回来时用。 */
function dropMark(key: string): Record<string, string> | undefined {
  if (!ws.removed?.[key]) return ws.removed;
  const next = { ...ws.removed };
  delete next[key];
  return next;
}

/** 某条改写的取舍。采纳 = 用改写后的，保留 = 用原句。 */
export function setTailoredDecision(
  oppId: string,
  suggestionId: string | number,
  accepted: boolean,
  sourceSetId?: string
) {
  const document = jobDocument(oppId, ws, sourceSetId);
  const cur = document ? tailoredView(document) : undefined;
  if (!document || !cur || !document.tailoring) return;
  const key = typeof suggestionId === "number"
    ? suggestionId === -1 ? "summary" : cur.bullets[suggestionId]?.id
    : suggestionId;
  if (!key) return;
  const pendingReviewSuggestionIds = (document.tailoring.pendingReviewSuggestionIds ?? []).filter((id) => id !== key);
  const previousDecision = document.tailoring.decisions[key];
  const wasPending = (document.tailoring.pendingReviewSuggestionIds ?? []).includes(key);
  if (previousDecision === accepted && !wasPending) return;
  const currentArtifact = resolveResumeArtifact(ws, { documentId: document.id });
  const updatedDocument: ResumeSet = {
    ...document,
    revision: positiveRevision(document.revision) + 1,
    at: now(),
    syncConflicts: document.syncConflicts?.filter((conflict) => conflict.field !== `tailoring.decisions.${key}`),
    tailoring: {
      ...document.tailoring,
      decisions: { ...document.tailoring.decisions, [key]: accepted },
      pendingReviewSuggestionIds,
      decisionConflicts: document.tailoring.decisionConflicts
        ? Object.fromEntries(Object.entries(document.tailoring.decisionConflicts).filter(([id]) => id !== key))
        : undefined,
    },
  };
  const nextSets = (ws.resumeSets ?? []).map((item) => item.id === document.id ? updatedDocument : item);
  const nextArtifact = resolveResumeArtifact({ ...ws, resumeSets: nextSets }, { documentId: document.id });
  const snapshot: ResumeVersion | null = currentArtifact && nextArtifact
    && currentArtifact.text !== nextArtifact.text
    ? {
        id: `rv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        text: currentArtifact.text,
        at: document.at,
        kind: document.tailoring.editedAt ? "edited" : "generated",
        setId: document.id,
        revision: positiveRevision(document.revision),
        language: document.language,
      }
    : null;
  /* 时间戳跟着动。它既是界面上那句「改于」，也是同步时判先后的依据——逐条采纳
     不改时间戳的话，他在这台上把整版取舍重新定了一遍，同步层看不出有变化，
     另一台永远停在旧的那份取舍上。 */
  commit({
    ...ws,
    resumeSets: nextSets,
    resumeVersions: snapshot
      ? capVersions([snapshot, ...(ws.resumeVersions ?? [])])
      : ws.resumeVersions,
  });
}

/**
 * 把一份定制版本整份复制到另一条机会上，连同每条改写的取舍一起。
 *
 * 账户可以有多份简历档案，每份档案各有一个基础版；岗位版本挂在自己的来源档案上。
 * 这里复制的是「为某个岗位改出来的那一版」：两个岗位相近时，那一版改写和取舍
 * 直接搬过去，不必再跑一遍模型，也不必再逐条决定一次。
 *
 * 时间戳重新打：它是「这一版是什么时候定的」，不是被复制的那一版的生日。
 * 排版档位和这一版不显示哪几段也一起带过去——它们同样是按版本存的。
 */
export function copyTailored(fromOppId: string, toOppId: string, sourceSetId?: string) {
  const sourceDocument = jobDocument(fromOppId, ws, sourceSetId);
  if (!sourceDocument?.tailoring || fromOppId === toOppId) return false;
  const sourceId = sourceDocument.sourceSetId ?? sourceDocument.id;
  const id = `job-${hashStableText(`${sourceId}\u0000${toOppId}`)}`;
  const next = { ...ws };
  const copied: ResumeSet = {
    ...sourceDocument,
    id,
    name: `岗位版 · ${toOppId}`.slice(0, 24),
    opportunityId: toOppId,
    revision: 1,
    at: now(),
    tailoring: {
      ...sourceDocument.tailoring,
      decisions: { ...sourceDocument.tailoring.decisions },
      bullets: sourceDocument.tailoring.bullets.map((bullet) => ({ ...bullet })),
      pendingReviewSuggestionIds: [...(sourceDocument.tailoring.pendingReviewSuggestionIds ?? [])],
    },
  };
  next.resumeSets = [...(ws.resumeSets ?? []).filter((item) => !(item.kind === "job"
    && item.opportunityId === toOppId && item.sourceSetId === sourceId)), copied];
  next.removed = dropMark(tailorRemovalMark(toOppId, sourceId));
  const fromKey = resumeDocumentSheetKey(sourceDocument.id);
  const toKey = resumeDocumentSheetKey(id);
  const style = ws.sheetStyles?.[fromKey] ?? ws.sheetStyles?.[fromOppId];
  if (style) next.sheetStyles = { ...(ws.sheetStyles ?? {}), [toKey]: { ...style } };
  const hid = ws.hiddenEntries?.[fromKey] ?? ws.hiddenEntries?.[fromOppId];
  if (hid) next.hiddenEntries = { ...(ws.hiddenEntries ?? {}), [toKey]: [...hid] };
  const hiddenSchools = ws.hiddenSchoolTags?.[fromKey] ?? ws.hiddenSchoolTags?.[fromOppId];
  if (hiddenSchools) next.hiddenSchoolTags = { ...(ws.hiddenSchoolTags ?? {}), [toKey]: [...hiddenSchools] };
  commit(next);
  return true;
}

/** 删除记号里定制版本用的前缀。机会的记号直接用机会 id，两者共用 removed 那张表，
    靠前缀分开——机会那一段的合并按 id 找机会，找不到就跳过，所以带前缀的键不会
    被它误伤（见 lib/sync.ts）。 */
export const TAILOR_MARK = "tailor:";

export function tailorRemovalMark(oppId: string, sourceSetId: string): string {
  return `${TAILOR_MARK}${encodeURIComponent(sourceSetId)}:${oppId}`;
}

export function clearTailored(oppId: string, sourceSetId?: string) {
  const document = jobDocument(oppId, ws, sourceSetId);
  if (!document) return;
  const key = resumeDocumentSheetKey(document.id);
  const sheetStyles = { ...(ws.sheetStyles ?? {}) };
  const hiddenEntries = { ...(ws.hiddenEntries ?? {}) };
  const hiddenSchoolTags = { ...(ws.hiddenSchoolTags ?? {}) };
  delete sheetStyles[key];
  delete hiddenEntries[key];
  delete hiddenSchoolTags[key];
  /* 留个记号。只从这份存档里删掉不够——另一台设备上那一版还在，一同步就又回来了，
     人以为自己丢掉的那版改写会莫名其妙复活。 */
  commit({
    ...ws,
    resumeSets: (ws.resumeSets ?? []).filter((item) => item.id !== document.id),
    resumeVersions: (ws.resumeVersions ?? []).filter((version) => version.setId !== document.id),
    activeSetId: ws.activeSetId === document.id ? document.sourceSetId ?? baseResumeSet()?.id : ws.activeSetId,
    removed: {
      ...(ws.removed ?? {}),
      [tailorRemovalMark(oppId, document.sourceSetId ?? document.id)]: now(),
      [RESUME_SET_MARK + document.id]: now(),
    },
    sheetStyles,
    hiddenEntries,
    hiddenSchoolTags,
  });
}

export function useTailored(): Record<string, TailoredDoc> {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  const active = currentResumeSet();
  const fileId = active?.resumeFileId;
  const sourceId = active?.kind === "job" || active?.kind === "translation" ? active.sourceSetId : active?.id;
  const jobs = (ws.resumeSets ?? [])
    .filter((item) => item.kind === "job" && !!item.opportunityId && (!fileId || item.resumeFileId === fileId))
    .sort((a, b) => {
      const aExact = a.sourceSetId === sourceId ? 1 : 0;
      const bExact = b.sourceSetId === sourceId ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      if (a.id === active?.id) return -1;
      if (b.id === active?.id) return 1;
      return a.at < b.at ? 1 : -1;
    });
  const result: Record<string, TailoredDoc> = {};
  for (const item of jobs) {
    if (!result[item.opportunityId!]) result[item.opportunityId!] = tailoredView(item)!;
  }
  return result;
}

/** 记下这些邮件已经处理过，下次扫描不再摆出来。 */
export function markMailSeen(ids: string[]) {
  if (!ids.length) return;
  const next = { ...(ws.mailSeen ?? {}) };
  for (const id of ids) next[id] = true;
  commit({ ...ws, mailSeen: next });
}

export function useMailSeen(): Record<string, true> {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return ws.mailSeen ?? {};
}

/* 通知的已读记号。原来存在组件里，关掉菜单就没了，红点会一直亮着。 */
export function markNotifRead(ids: string[]) {
  if (!ids.length) return;
  const next = { ...(ws.notifRead ?? {}) };
  for (const id of ids) next[id] = true;
  commit({ ...ws, notifRead: next });
}
export function useNotifRead(): Record<string, true> {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return ws.notifRead ?? {};
}

type JobSearchSaveContext = {
  resumeArtifactId: JobSearchResumeArtifactId;
  plan?: unknown;
  execution?: unknown;
  receipts?: unknown[];
  sources?: unknown[];
  hydration?: unknown[];
};

/** 落盘时同时核对当前正文和计划归属；调用方不能把旧计划重新标成当前简历。 */
function jobSearchSaveContextIsCurrent(context: JobSearchSaveContext): boolean {
  const planArtifactId = context.plan && typeof context.plan === "object"
    ? (context.plan as { resumeArtifactId?: unknown }).resumeArtifactId
    : undefined;
  return jobSearchResumeMatches(context.resumeArtifactId, currentResumeArtifact(ws)?.artifactId ?? null)
    && jobSearchResumeMatches(planArtifactId, context.resumeArtifactId);
}

export function saveJobSearch(
  terms: string[],
  hits: unknown[],
  execution: JobSearchSaveContext,
): boolean {
  /* 异步搜索结束前用户可能编辑或切换简历，旧运行绝不能覆盖新成品的匹配结果。 */
  if (!jobSearchSaveContextIsCurrent(execution)) return false;
  commit({
    ...ws,
    jobSearch: {
      resultContract: JOB_SEARCH_RESULT_CONTRACT_VERSION,
      resumeArtifactId: execution.resumeArtifactId,
      at: now(),
      terms,
      hits,
      plan: execution?.plan,
      execution: execution?.execution,
      receipts: execution?.receipts,
      sources: execution?.sources,
      hydration: execution?.hydration,
      taken: ws.jobSearch?.taken ?? {},
    },
  });
  return true;
}

/** Verified search hits are deliverable before optional matching finishes.
 * Keep an empty/incomplete search as a draft so transient failures cannot erase prior results.
 * The existing account/resume CAS and source-admission contract remain authoritative. */
export function saveJobSearchCheckpoint(
  terms: string[], hits: unknown[], context: JobSearchSaveContext,
): boolean {
  return hits.length ? saveJobSearch(terms, hits, context) : saveJobSearchDraft(terms, hits, context);
}

/**
 * Persist an in-flight checkpoint without mutating the last committed result set. A draft can be
 * replaced freely by the same run; only saveJobSearch promotes it to the canonical snapshot.
 */
export function saveJobSearchDraft(
  terms: string[],
  hits: unknown[],
  execution: JobSearchSaveContext,
): boolean {
  /* 检查点属于冻结的简历成品，不能只凭查询词相同就续写。 */
  if (!jobSearchSaveContextIsCurrent(execution)) return false;
  const current = ws.jobSearch;
  const canonical = current?.resultContract === JOB_SEARCH_RESULT_CONTRACT_VERSION
    ? current
    : {
        resultContract: JOB_SEARCH_RESULT_CONTRACT_VERSION,
        at: "",
        terms: [],
        hits: [],
        taken: current?.taken ?? {},
      };
  commit({
    ...ws,
    jobSearch: {
      ...canonical,
      pendingTerms: terms,
      draft: {
        resumeArtifactId: execution.resumeArtifactId,
        at: now(),
        terms,
        hits,
        plan: execution?.plan,
        execution: execution?.execution,
        receipts: execution?.receipts,
        sources: execution?.sources,
        hydration: execution?.hydration,
      },
    },
  });
  return true;
}

/**
 * Edit the search terms without pretending the saved result set was refreshed.
 * The result timestamp belongs to the search run, so term-only edits preserve it.
 */
export function updateJobSearchTerms(terms: string[]) {
  const current = ws.jobSearch;
  commit({
    ...ws,
    jobSearch: current
      ? {
          ...current,
          pendingTerms: terms,
        }
      : {
          resultContract: JOB_SEARCH_RESULT_CONTRACT_VERSION,
          at: "",
          terms: [],
          pendingTerms: terms,
          hits: [],
          taken: {},
        },
  });
}

export function markJobTaken(id: string) {
  if (!ws.jobSearch) return;
  commit({ ...ws, jobSearch: { ...ws.jobSearch, taken: { ...ws.jobSearch.taken, [id]: true } } });
}

export function useJobSearch(): Workspace["jobSearch"] {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return ws.jobSearch;
}

/** 改个人资料。传 null 表示把这一项清掉——撤销要能回到「本来没填」的状态，
    而 undefined 过一遍 JSON 就没了（撤销数据是落盘的），所以清空必须用 null 表达。 */
export function setProfile(patch: { name?: string | null; title?: string | null }) {
  const next = { ...(ws.profile ?? {}) } as { name?: string; title?: string };
  for (const k of ["name", "title"] as const) {
    if (!(k in patch)) continue;
    const v = patch[k];
    if (v === null || v === "") delete next[k];
    else if (typeof v === "string") next[k] = v;
  }
  commit({ ...ws, profile: next });
}

export function useProfile(): { name?: string; title?: string } {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return ws.profile ?? {};
}

/**
 * 从简历里认出他的名字。简历第一行几乎总是姓名，所以只看第一行，宁可认不出
 * 也不认错——认错的代价是全站被叫成一个错名字。
 *
 * 为什么要有这一步：没有它，工作台里那个人永远是示例人物。用户导入了写着自己
 * 名字的简历，进来还是「早上好」加上一个陌生名字，定制出来的简历抬头也是别人的。
 */
export function guessName(text: string): string {
  const first = text.split("\n").find((l) => l.trim())?.trim() ?? "";
  if (!first || first.length > 20) return "";
  if (isResumeSkeletonTitle(first)) return "";
  if (/[@|｜/\\d]|https?:|·|、|：|:/.test(first)) return ""; // 带联系方式、职位、分隔符的都不是纯姓名
  /* 不少人第一行写的是「个人简历」这类标题，不是名字 */
  if (/^(个人)?(简历|资料|信息)$|^求职简历$|^个人档案$|^(resume|cv|curriculum vitae)$/i.test(first)) return "";
  const han = (first.match(/\p{Script=Han}/gu) ?? []).length;
  if (han >= 2 && han <= 6 && first.length <= 8) return first; // 中文名
  if (/^[A-Za-z][A-Za-z.\-']*(\s+[A-Za-z][A-Za-z.\-']*){1,2}$/.test(first)) return first; // 英文名
  return "";
}

/**
 * 从简历里认出他投的是什么岗。
 *
 * 只看第二行：中文简历第一行是姓名，第二行几乎总是「产品经理 · 上海」这类身份行。
 * 认不出就返回空——占位名「简历 2」不好看，但胡认一个岗位名更糟，那会一直摆在
 * 他的菜单里。
 */
export function guessResumeRole(text: string): string {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const second = lines[1] ?? "";
  if (!second) return "";
  /* 身份行常写成「产品经理 · 上海」「数据分析师｜3 年」，取分隔符前那一段 */
  const head = second.split(/[·・|｜/,，、]/)[0].trim();
  if (!head || head.length > 12) return "";
  if (/[@\d]|https?:/.test(head)) return ""; // 邮箱、电话、链接都不是岗位
  return head;
}

export function baseResumeSet(w: Workspace = ws, resumeFileId?: string): ResumeSet | null {
  const active = (w.resumeSets ?? []).find((item) => item.id === w.activeSetId);
  const fileId = resumeFileId ?? active?.resumeFileId ?? (active?.kind === "base" ? active.id : undefined);
  const bases = (w.resumeSets ?? []).filter((item) => item.kind === "base");
  const inFile = fileId ? bases.filter((item) => item.resumeFileId === fileId) : [];
  if (fileId) {
    return inFile.find((item) => !item.archivedAt) ?? inFile[0] ?? null;
  }
  return bases.find((item) => !item.archivedAt) ?? bases[0] ?? null;
}

export function currentResumeSet(w: Workspace = ws): ResumeSet | null {
  const active = (w.resumeSets ?? []).find((item) => item.id === w.activeSetId && !item.archivedAt);
  return active ?? baseResumeSet(w) ?? (w.resumeSets ?? []).find((item) => !item.archivedAt) ?? null;
}

/**
 * Resolve the exact deliverable body. Unlike currentResumeSet this never falls
 * back from a missing active derived document to a base resume: doing so made
 * downstream checks report PASS while the job/translation body was absent.
 */
export function resolveResumeArtifact(
  w: Workspace = ws,
  ref?: ResumeArtifactRef
): ResumeArtifact | null {
  const available = (w.resumeSets ?? []).filter((item) => !item.archivedAt);
  const document = ref
    ? (w.resumeSets ?? []).find((item) => item.id === ref.documentId)
    : w.activeSetId
      ? available.find((item) => item.id === w.activeSetId)
      : available.length === 1
        ? available[0]
        : null;
  if (!document) return null;
  const version = ref?.versionId
    ? (w.resumeVersions ?? []).find((item) => item.id === ref.versionId && item.setId === document.id)
    : undefined;
  if (ref?.versionId && !version) return null;
  let text = version?.text ?? document.text;
  /* 历史快照是独立事实。旧快照没有 language 时必须从快照正文检测，不能借当前文档
     的 language；否则当前中文稿切去英文历史时，预览与 PDF 会继续套中文字体。 */
  const language = version
    ? version.language ?? detectResumeLanguage(text)
    : document.language ?? detectResumeLanguage(text);
  /* A job document's accepted suggestions are part of the adopted deliverable,
     not an optional overlay that each consumer may or may not remember to add. */
  /* 新生成但尚未逐项确认的岗位稿，正文就是 source snapshot 本身；此时强行
     parse → serialize 会把一行式旧稿规范化，反而破坏“当前正文逐字一致”。只有
     用户真的做过采纳/拒绝决定，才需要把建议层解析为最终交付正文。 */
  const hasTailoringDecision = !!document.tailoring
    && Object.values(document.tailoring.decisions).some((decision) => typeof decision === "boolean");
  if (!version && document.kind === "job" && document.tailoring && hasTailoringDecision) {
    text = serializeResume(resolveTailoredDocument(
      parseResumeWithSkeleton(document.text),
      tailoredView(document, w)!,
      language === "en" ? "Summary" : "个人总结"
    ));
  }
  /* 对外 artifact 身份统一使用 resume-serialize 的 canonical hash。内部节点匹配可以
     继续用自己的短 token，但分享、导出和草稿判断绝不能各算一套。 */
  const artifactTextHash = textHash(text);
  /* 历史版本的身份不能随最新版继续编辑而变化。旧快照没有独立 revision 时使用稳定
     默认值 1；versionId + textHash 仍精确区分每一份不可变内容。 */
  const revision = version ? positiveRevision(version.revision) : positiveRevision(document.revision);
  const artifactId = version
    ? `${document.id}@${version.id}:${artifactTextHash}`
    : `${document.id}@r${revision}:${artifactTextHash}`;
  return {
    documentId: document.id,
    resumeFileId: document.resumeFileId ?? document.id,
    kind: document.kind ?? "base",
    revision,
    ...(version ? { versionId: version.id } : {}),
    historical: !!version,
    text,
    textHash: artifactTextHash,
    at: version?.at ?? document.at,
    language,
    artifactId,
  };
}

export function currentResumeArtifact(w: Workspace = ws): ResumeArtifact | null {
  return resolveResumeArtifact(w);
}

/**
 * 机会上的匹配结论只对生成它的那份简历成品有效。旧数据没有成品身份，或用户已经
 * 切换/编辑简历时，保留原记录用于审计，但所有界面都必须按“待重新评估”展示。
 */
export function opportunityCurrentFit(o: Opportunity, w: Workspace = ws): number | null {
  if (!o.fitFactors.length) return null;
  if (!o.jobMatch) return o.fit;
  return jobSearchResumeMatches(o.jobMatch.resumeArtifactId, currentResumeArtifact(w)?.artifactId ?? null)
    ? o.fit
    : null;
}

/**
 * 岗位稿始终直接从所属简历档案的基础版生成。
 *
 * 当前打开的文档可能是译稿或另一份岗位稿；它们只负责定位 resumeFileId，不能成为
 * 下一层派生来源。显式校验归属，避免缺少对应基础版时误借另一份档案的基础版。
 */
export function resolveTailorBaseArtifact(
  w: Workspace = ws,
  documentId?: string,
): ResumeArtifact | null {
  const active = documentId
    ? resolveResumeArtifact(w, { documentId })
    : currentResumeArtifact(w);
  if (!active) return null;
  const base = baseResumeSet(w, active.resumeFileId);
  if (!base || (base.resumeFileId ?? base.id) !== active.resumeFileId) return null;
  return resolveResumeArtifact(w, { documentId: base.id });
}

export function currentResumeText(w: Workspace = ws): string {
  return currentResumeArtifact(w)?.text ?? "";
}

export function currentResumeUpdatedAt(w: Workspace = ws): string | undefined {
  return currentResumeSet(w)?.at;
}

export function currentResumeIdentity(w: Workspace = ws): ResumeIdentity | null {
  const current = currentResumeArtifact(w);
  return current ? { id: current.documentId, revision: current.revision } : null;
}

function writeResumeText(
  setId: string,
  text: string,
  kind?: ResumeVersion["kind"],
  language?: ResumeLanguage,
  expectedRevision?: number
): ResumeWriteResult {
  const current = (ws.resumeSets ?? []).find((item) => item.id === setId);
  if (!current || (expectedRevision !== undefined && positiveRevision(current.revision) !== expectedRevision)) {
    return { ok: false, suggestedName: "" };
  }
  const trimmed = text.trim();
  const prev = current.text;
  const changed = text !== prev;
  const changedAt = now();
  const nextLanguage = language ?? (trimmed && (kind === "import" || kind === "create") ? detectResumeLanguage(text) : current.language);
  const nextRevision = changed || nextLanguage !== current.language
    ? positiveRevision(current.revision) + 1
    : positiveRevision(current.revision);
  let versions = ws.resumeVersions ?? [];
  const mineTop = versions.find((version) => version.setId === setId);
  if (trimmed && trimmed !== prev.trim() && mineTop?.text.trim() !== trimmed) {
    versions = capVersions([{
      id: "rv-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7),
      at: changedAt,
      kind: kind ?? (prev.trim() ? "replace" : "import"),
      text,
      ...(nextLanguage ? { language: nextLanguage } : {}),
      revision: nextRevision,
      setId,
      ...(current.kind === "translation" ? {
        sourceSetId: current.sourceSetId,
        sourceRevision: current.sourceRevision,
        src: current.translation?.src ?? "",
      } : {}),
    }, ...versions]);
  }
  const suggestedName = trimmed && !ws.profile?.name?.trim() ? guessName(trimmed) : "";
  let writtenRevision = positiveRevision(current.revision);
  const resumeSets = (ws.resumeSets ?? []).map((item) => {
    if (item.id !== setId) return item;
    writtenRevision = nextRevision;
    const next: ResumeSet = {
      ...item,
      text,
      at: changed ? changedAt : item.at,
      revision: writtenRevision,
      ...(nextLanguage ? { language: nextLanguage } : {}),
    };
    if (item.auto && trimmed) {
      const role = guessResumeRole(trimmed);
      if (role) {
        next.name = role;
        delete next.auto;
      }
    }
    return next;
  });
  /* 带身份的后台写入和撤销可以命中非当前文档；保存目标正文不能顺手把用户正在看的
     另一份切走。没有活动文档的极老状态才以本次目标补上 activeSetId。 */
  commit({ ...ws, resumeVersions: versions, resumeSets, activeSetId: ws.activeSetId ?? setId });
  return { ok: true, suggestedName, identity: { id: setId, revision: writtenRevision } };
}

export function setResumeText(
  text: string,
  kind?: ResumeVersion["kind"],
  language?: ResumeLanguage
): string {
  const current = currentResumeSet();
  if (!current) {
    return initializeBaseResume(text, { kind, language, auto: true }).suggestedName;
  }
  return writeResumeText(current.id, text, kind, language).suggestedName;
}

/** 保存按钮和异步导入走带版本条件的写入；目标在等待期间变化时返回 false。 */
export function setResumeTextIfCurrent(
  identity: ResumeIdentity,
  text: string,
  kind?: ResumeVersion["kind"],
  language?: ResumeLanguage
): ResumeWriteResult {
  return writeResumeText(identity.id, text, kind, language, identity.revision);
}

/**
 * 恢复一笔简历正文改动，但目标由产生副作用时保存的文档 id 与完成后 revision 决定。
 * 用户切到另一份简历不影响撤销；目标已删除或后来又被编辑时安全拒绝，绝不写当前稿。
 */
export function restoreResumeText(identity: ResumeIdentity, text: string): boolean {
  return writeResumeText(identity.id, text, "restore", undefined, identity.revision).ok;
}

/**
 * 将某份文档的历史快照恢复为最新版本，并把恢复前的成品原样留进该文档历史。
 *
 * 恢复目标由 documentId 锁定，不能依赖“当前恰好选中了谁”；这对语言版本尤其重要，
 * 否则路由/状态尚未同步时会把英文历史写进基础版。translation 元数据仍属于原文档，
 * 只重算与恢复正文对应的手改节点，后续再生成仍能保护正确的内容。
 */
export function restoreResumeVersion(
  documentId: string,
  versionId: string,
  expectedRevision?: number,
): boolean {
  const document = (ws.resumeSets ?? []).find((item) => item.id === documentId);
  const version = (ws.resumeVersions ?? []).find((item) => item.id === versionId && item.setId === documentId);
  if (!document || !version || document.kind === "job"
    || (expectedRevision !== undefined && positiveRevision(document.revision) !== expectedRevision)) return false;

  const currentArtifact = resolveResumeArtifact(ws, { documentId });
  if (!currentArtifact) return false;
  const restoredLanguage = version.language ?? detectResumeLanguage(version.text);
  if (currentArtifact.text === version.text && document.language === restoredLanguage) return true;

  const restoredAt = now();
  const snapshot: ResumeVersion = {
    id: `rv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    text: currentArtifact.text,
    at: document.at,
    kind: document.kind === "translation"
      ? (document.translation?.editedAt ? "edited" : "generated")
      : "replace",
    setId: document.id,
    revision: positiveRevision(document.revision),
    language: currentArtifact.language,
    ...(document.kind === "translation" ? {
      sourceSetId: document.sourceSetId,
      sourceRevision: document.sourceRevision,
      src: document.translation?.src ?? "",
    } : {}),
  };
  const restoredHashes = document.kind === "translation"
    ? resumeNodeHashes(parseResumeWithSkeleton(version.text))
    : null;
  const generatedHashes = document.translation?.generatedNodeHashes ?? document.generatedNodeHashes;
  const editedNodeIds = restoredHashes && generatedHashes
    ? Object.keys({ ...generatedHashes, ...restoredHashes })
        .filter((id) => generatedHashes[id] !== restoredHashes[id])
    : document.translation?.editedNodeIds;

  commit({
    ...ws,
    resumeSets: (ws.resumeSets ?? []).map((item) => item.id === document.id ? {
      ...item,
      text: version.text,
      at: restoredAt,
      language: restoredLanguage,
      revision: positiveRevision(item.revision) + 1,
      ...(item.translation ? {
        sourceSetId: version.sourceSetId ?? item.sourceSetId,
        sourceRevision: version.sourceRevision,
        translation: {
          ...item.translation,
          src: version.src ?? "",
          editedAt: restoredAt,
          ...(editedNodeIds ? { editedNodeIds } : {}),
        },
      } : {}),
    } : item),
    resumeVersions: capVersions([snapshot, ...(ws.resumeVersions ?? [])]),
  });
  return true;
}

export function useResumeText(): string {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return currentResumeText();
}

/** React consumers that need provenance must subscribe to the artifact as one snapshot. */
export function useCurrentResumeArtifact(): ResumeArtifact | null {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return currentResumeArtifact();
}

export function useResumeVersions(): ResumeVersion[] {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return ws.resumeVersions ?? [];
}

/**
 * 删除一条历史快照。正文不会变化；删除墓碑跟随账号同步，确保另一台设备上的旧快照
 * 不会在下一轮合并时重新出现。
 */
export function deleteResumeVersion(id: string): boolean {
  const version = (ws.resumeVersions ?? []).find((item) => item.id === id);
  if (!version) return false;
  commit({
    ...ws,
    resumeVersions: (ws.resumeVersions ?? []).filter((item) => item.id !== id),
    removed: { ...(ws.removed ?? {}), [RESUME_VERSION_MARK + id]: now() },
  });
  return true;
}

/* ---- 多简历档案与档案内版本 --------------------------------------------------
   概念见上面的 ResumeSet。这一段是它们的全部动作，四条规则：

   1. **正文只来自当前 ResumeSet。** 编辑仍然走 setResumeText，写回当前文档；
      否则切换离开再切回来，改动就丢了。
   2. **切换不留痕迹。** 切过去只是换正文，不记新快照。来回切几次便攒出十几条
      「恢复」记录，历史就没法看了。
   3. **属于一份文档的东西跟着它走。** 历史快照、版式档位、隐藏段落都按文档分开存。
   4. **每档案一个基础版。** 可以归档或删除整份档案，但账户至少保留一份基础档案。
*/

/** 文档的版式档位与隐藏段落按文档分键；旧存档仍可从 "master" 兼容读取。 */
export function masterSheetKey(setId?: string): string {
  return setId ? "master:" + setId : "master";
}

/** 所有正式文档共用稳定文档 id 作为展示状态键，机会 id 和语言不再充当身份。 */
export function resumeDocumentSheetKey(setId?: string): string {
  return masterSheetKey(setId);
}

/** 每份主档各留前 VERSIONS_PER_SET 条，保持原有顺序（最新在前）。跨设备合并那边也用
    它，否则两台各留二十条、合起来是四十条，一份主档的历史就永远清不掉。 */
export function capVersions(list: ResumeVersion[]): ResumeVersion[] {
  const n = new Map<string, number>();
  return list.filter((v) => {
    const k = v.setId ?? "";
    const c = (n.get(k) ?? 0) + 1;
    n.set(k, c);
    return c <= VERSIONS_PER_SET;
  });
}

/** 兼容旧调用名；正文事实只来自 currentResumeSet。 */
export function activeResumeSet(w: Workspace = ws): ResumeSet | null {
  return currentResumeSet(w);
}

export function useResumeSets(): { sets: ResumeSet[]; active: ResumeSet | null } {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return { sets: ws.resumeSets ?? [], active: activeResumeSet() };
}

export function currentResumeLanguage(w: Workspace = ws): ResumeLanguage | undefined {
  return currentResumeSet(w)?.language;
}

export function useCurrentResumeLanguage(): ResumeLanguage | undefined {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return currentResumeLanguage();
}

/** 语言属于当前文档事实，不再另存顶层镜像。 */
export function setCurrentResumeLanguage(language: ResumeLanguage): void {
  const active = currentResumeSet();
  if (!active || active.language === language) return;
  commit({
    ...ws,
    resumeSets: (ws.resumeSets ?? []).map((set) => set.id === active.id
      ? { ...set, language, at: now(), revision: positiveRevision(set.revision) + 1 }
      : set),
  });
}

/** 名称规整：去空白、封顶 24 字。空名称不接受，由调用处先判。 */
function setName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, 24);
}

function newSetId(): string {
  return "rs-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
}

/**
 * 空账户第一次保存的唯一入口。导入与空白编辑器都必须走这里，而不是先猜一个
 * activeSetId 再写正文；整个基础文档、首个历史版本和展示状态在同一次提交里建立。
 * 若同步期间另一台设备已经带回了文档则安全拒绝，绝不把它覆盖成“第一份”。
 */
export function initializeBaseResume(
  text: string,
  options: ResumeInitializationOptions = {}
): ResumeWriteResult {
  if ((ws.resumeSets ?? []).length || currentResumeSet()) return { ok: false, suggestedName: "" };
  return createResumeFile(text, options);
}

/**
 * 原子创建一份独立简历档案。与 initializeBaseResume 不同，它既能处理空账户首建，
 * 也能在已有档案旁导入/复制新档案；每次只创建一份 base，绝不复用来源文档身份。
 */
export function createResumeFile(
  text: string,
  options: ResumeInitializationOptions = {}
): ResumeWriteResult {
  const sets = ws.resumeSets ?? [];
  if (sets.filter((item) => item.kind === "base").length >= MAX_RESUME_SETS) {
    return { ok: false, suggestedName: "" };
  }
  const copyFrom = options.copyFromId
    ? sets.find((item) => item.id === options.copyFromId && !item.archivedAt)
    : undefined;
  if (options.copyFromId && !copyFrom) return { ok: false, suggestedName: "" };
  const copyVersion = options.copyFromVersionId && copyFrom
    ? (ws.resumeVersions ?? []).find((item) => item.id === options.copyFromVersionId && item.setId === copyFrom.id)
    : undefined;
  if (options.copyFromVersionId && !copyVersion) return { ok: false, suggestedName: "" };
  const sourceText = options.copyResolvedText ?? copyVersion?.text ?? copyFrom?.text ?? text;
  const trimmed = sourceText.trim();
  const language = options.language ?? copyVersion?.language ?? copyFrom?.language
    ?? (trimmed ? detectResumeLanguage(sourceText) : undefined);
  const id = newSetId();
  const at = now();
  const fallbackName = language === "en" ? "Base resume" : "基础简历";
  const role = guessResumeRole(sourceText);
  const explicitName = setName(options.name ?? "");
  const made: ResumeSet = {
    id,
    resumeFileId: id,
    name: explicitName || role || fallbackName,
    text: sourceText,
    at,
    kind: "base",
    revision: 1,
    ...(language ? { language } : {}),
    ...(options.auto && !role ? { auto: true } : {}),
  };
  const existingVersions = sets.length
    ? (ws.resumeVersions ?? [])
    : (ws.resumeVersions ?? []).map((version) => version.setId ? version : { ...version, setId: id });
  const versions = trimmed ? capVersions([{
    id: "rv-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7),
    at,
    kind: options.kind ?? "import",
    text: sourceText,
    ...(language ? { language } : {}),
    revision: 1,
    setId: id,
  }, ...existingVersions]) : existingVersions;
  let presentation = sets.length
    ? {
        sheetStyles: { ...(ws.sheetStyles ?? {}) },
        hiddenEntries: { ...(ws.hiddenEntries ?? {}) },
        hiddenSchoolTags: { ...(ws.hiddenSchoolTags ?? {}) },
      }
    : normalizeResumePresentationState(ws, id);
  if (copyFrom) {
    const fromKey = resumeDocumentSheetKey(copyFrom.id);
    const toKey = resumeDocumentSheetKey(id);
    const style = presentation.sheetStyles?.[fromKey]
      ?? (copyFrom.kind === "job" && copyFrom.opportunityId ? presentation.sheetStyles?.[copyFrom.opportunityId] : undefined)
      ?? (copyFrom.kind === "translation" && copyFrom.translationLanguage
        ? presentation.sheetStyles?.[`${masterSheetKey(copyFrom.sourceSetId)}:tr-${copyFrom.translationLanguage}`]
        : undefined);
    if (style) presentation.sheetStyles = { ...(presentation.sheetStyles ?? {}), [toKey]: { ...style } };
    const hidden = presentation.hiddenEntries?.[fromKey]
      ?? (copyFrom.kind === "job" && copyFrom.opportunityId ? presentation.hiddenEntries?.[copyFrom.opportunityId] : undefined);
    if (hidden) presentation.hiddenEntries = { ...(presentation.hiddenEntries ?? {}), [toKey]: [...hidden] };
    const hiddenSchools = presentation.hiddenSchoolTags?.[fromKey]
      ?? (copyFrom.kind === "job" && copyFrom.opportunityId ? presentation.hiddenSchoolTags?.[copyFrom.opportunityId] : undefined);
    if (hiddenSchools) presentation.hiddenSchoolTags = {
      ...(presentation.hiddenSchoolTags ?? {}),
      [toKey]: [...hiddenSchools],
    };
  }
  commit({
    ...ws,
    resumeSets: [...sets, made],
    activeSetId: id,
    resumeVersions: versions,
    ...presentation,
  });
  return {
    ok: true,
    suggestedName: trimmed && !ws.profile?.name?.trim() ? guessName(trimmed) : "",
    identity: { id, revision: 1 },
  };
}

/** Copy the exact live or historical artifact into a new, independent file. */
export function copyResumeArtifactToNewFile(
  ref: ResumeArtifactRef,
  name?: string
): ResumeWriteResult {
  const artifact = resolveResumeArtifact(ws, ref);
  if (!artifact) return { ok: false, suggestedName: "" };
  return createResumeFile("", {
    name,
    kind: "create",
    language: artifact.language,
    copyFromId: artifact.documentId,
    copyResolvedText: artifact.text,
    ...(artifact.versionId ? { copyFromVersionId: artifact.versionId } : {}),
  });
}

/**
 * 为当前文档命名；空账户首次调用会建立第一份基础版，之后只重命名当前文档。
 *
 * 现存的历史快照统一归到这一份名下：在此之前它们本来就是这份主档的历史，
 * 写明归属之后，「这份主档的历史」才是一次干净的相等比较。
 */
export function nameCurrentResumeSet(rawName: string, auto = false): ResumeSet | null {
  const name = setName(rawName);
  if (!name) return null;
  const cur = activeResumeSet();
  if (cur) {
    renameResumeSet(cur.id, name);
    return { ...cur, name };
  }
  const initialized = initializeBaseResume("", { name, kind: "create", auto });
  return initialized.ok && initialized.identity
    ? (ws.resumeSets ?? []).find((item) => item.id === initialized.identity!.id) ?? null
    : null;
}

/**
 * 新建一份独立简历档案并切换过去。copy 为真时从当前文档复制正文与版式，
 * 为假时建立空白基础版。它是新档案唯一的 base，不属于原档案。
 *
 * 调用处须先保证已有一份基础版。这里不代为取默认名称。
 */
export function createResumeSet(rawName: string, copy: boolean, auto = false): ResumeSet | null {
  const name = setName(rawName);
  if (!name) return null;
  const from = currentResumeSet();
  if (copy && !from) return null;
  const created = createResumeFile("", {
    name,
    auto,
    kind: "create",
    ...(copy && from ? { copyFromId: from.id } : {}),
  });
  return created.ok && created.identity
    ? (ws.resumeSets ?? []).find((item) => item.id === created.identity!.id) ?? null
    : null;
}

export function renameResumeSet(id: string, rawName: string) {
  const name = setName(rawName);
  if (!name) return;
  commit({
    ...ws,
    resumeSets: (ws.resumeSets ?? []).map((s) => {
      if (s.id !== id) return s;
      /* 他自己起了名字：清掉自动名那一位，此后正文再变也不改他的名字 */
      const next = { ...s, name, at: now() };
      next.revision = positiveRevision(s.revision) + 1;
      delete next.auto;
      return next;
    }),
  });
}

/** 切换到另一份主档：换正文，不记快照。当前这份的正文由 setResumeText 一路写回，此处无须再写。 */
export function switchResumeSet(id: string) {
  const target = (ws.resumeSets ?? []).find((s) => s.id === id);
  if (!target || target.archivedAt || id === ws.activeSetId) return;
  commit({ ...ws, activeSetId: id });
}

/**
 * 从日常工作区收起一份主档。正文、历史、版式和岗位版本一项不删；若归档的是当前
 * 主档，切到下一份未归档主档。没有其他主档时回到工作室首页空态，随时可以恢复。
 */
export function archiveResumeSet(id: string): boolean {
  const target = (ws.resumeSets ?? []).find((s) => s.id === id);
  if (!target || target.archivedAt) return false;
  const fileId = target.resumeFileId ?? (target.kind === "base" ? target.id : undefined);
  const activeBases = (ws.resumeSets ?? []).filter((item) => item.kind === "base" && !item.archivedAt);
  if (target.kind === "base" && activeBases.length <= 1) return false;
  const at = now();
  const affectedIds = new Set((ws.resumeSets ?? [])
    .filter((item) => target.kind === "base" ? item.resumeFileId === fileId : item.id === id)
    .map((item) => item.id));
  const sets = (ws.resumeSets ?? []).map((s) => (affectedIds.has(s.id)
    ? { ...s, archivedAt: at, at, revision: positiveRevision(s.revision) + 1 }
    : s));
  const next = sets.find((s) => s.kind === "base" && !s.archivedAt)
    ?? sets.find((s) => !s.archivedAt);
  const wasActive = !!ws.activeSetId && affectedIds.has(ws.activeSetId);
  commit({
    ...ws,
    resumeSets: sets,
    activeSetId: wasActive ? next?.id : ws.activeSetId,
  });
  return true;
}

/** 恢复归档主档；若当前没有打开的主档，恢复后直接打开这一份。 */
export function restoreResumeSet(id: string): boolean {
  const target = (ws.resumeSets ?? []).find((s) => s.id === id);
  if (!target?.archivedAt) return false;
  const fileId = target.resumeFileId ?? (target.kind === "base" ? target.id : undefined);
  const at = now();
  const sets = (ws.resumeSets ?? []).map((s) => {
    if (!(target.kind === "base" ? s.resumeFileId === fileId : s.id === id)) return s;
    const next = { ...s, at };
    delete next.archivedAt;
    return { ...next, revision: positiveRevision(s.revision) + 1 };
  });
  const hasActive = sets.some((s) => !s.archivedAt && s.id === ws.activeSetId);
  commit({
    ...ws,
    resumeSets: sets,
    activeSetId: hasActive ? ws.activeSetId : id,
  });
  return true;
}

/**
 * 删除一份主档，连同它的正文、历史快照、版式档位与隐藏的段落。
 * 最后一份不删（见本段开头第 4 条）。删除的是当前这份时，切换到剩下的第一份。
 */
export function deleteResumeSet(id: string) {
  const sets = ws.resumeSets ?? [];
  const target = sets.find((s) => s.id === id);
  if (!target) return;
  const fileId = target.resumeFileId ?? (target.kind === "base" ? target.id : undefined);
  if (target.kind === "base" && sets.filter((item) => item.kind === "base").length <= 1) return;
  const removedIds = new Set(sets
    .filter((item) => target.kind === "base" ? item.resumeFileId === fileId : item.id === id)
    .map((item) => item.id));
  const rest = sets.filter((s) => !removedIds.has(s.id));
  const wasActive = !!ws.activeSetId && removedIds.has(ws.activeSetId);
  const next = rest.find((item) => item.kind === "base" && !item.archivedAt) ?? rest.find((item) => !item.archivedAt);
  const styles = { ...(ws.sheetStyles ?? {}) };
  for (const removedId of removedIds) delete styles[masterSheetKey(removedId)];
  const hidden = { ...(ws.hiddenEntries ?? {}) };
  for (const removedId of removedIds) delete hidden[masterSheetKey(removedId)];
  const hiddenSchools = { ...(ws.hiddenSchoolTags ?? {}) };
  for (const removedId of removedIds) delete hiddenSchools[masterSheetKey(removedId)];
  commit({
    ...ws,
    resumeSets: rest,
    activeSetId: wasActive ? next?.id : ws.activeSetId,
    resumeVersions: (ws.resumeVersions ?? []).filter((v) => !v.setId || !removedIds.has(v.setId)),
    removed: {
      ...(ws.removed ?? {}),
      ...Object.fromEntries([...removedIds].map((removedId) => [RESUME_SET_MARK + removedId, now()])),
      ...Object.fromEntries(
        (ws.resumeVersions ?? [])
          .filter((version) => !!version.setId && removedIds.has(version.setId))
          .map((version) => [RESUME_VERSION_MARK + version.id, now()])
      ),
    },
    sheetStyles: styles,
    hiddenEntries: hidden,
    hiddenSchoolTags: hiddenSchools,
  });
}

/* ---- 整份译文 ----------------------------------------------------------------
   主档的另一种语言版本。src 记译时原文的指纹：原文后来改了，界面要标出
   「译文是旧的」，而不是让人拿着过期的英文版去投。 */
export type ResumeTranslationVersion = DerivedResumeVersion;

export interface ResumeTranslation {
  /** 语言版本自己的稳定文档 id；分享、历史和同步不能再借主档 id。 */
  id?: string;
  /** 这份语言版本从哪一份主档派生。旧数据没有，读取时按当前主档认领一次。 */
  sourceSetId?: string;
  /** 生成时源文档的乐观锁版本。 */
  sourceRevision?: number;
  /** 这份文档上次生成时的快照，供用户主动重新生成时保留手工修改。 */
  generatedSnapshotText?: string;
  /** 语言版本自身的正式保存版次。 */
  revision?: number;
  text: string;
  at: string;
  /** 译时主档的指纹（lib/resume-serialize 的 textHash） */
  src: string;
  /** AI 首次生成或最近一次重生成的时间；手工保存只更新 editedAt。 */
  generatedAt?: string;
  editedAt?: string;
  /** 生成后仍须由本人确认的事实。目前姓名是唯一硬确认项。 */
  pendingReview?: Array<"name">;
  /** 这份语言文档生成后的节点指纹，供用户主动重新生成时保留手工修改。 */
  generatedNodeHashes?: Record<string, string>;
  /** 用户手工修改过的节点；重生成默认保留这些节点。 */
  editedNodeIds?: string[];
  /** 最近二十个英文版本快照，重生成覆盖也能回看。 */
  versions?: ResumeTranslationVersion[];
}

/** 旧字段迁移时仍用这把稳定键；v4 正文已经进入 resumeSets。 */
export function resumeTranslationKey(setId: string | undefined, lang: "en" | "zh"): string {
  return setId ? `set:${setId}:${lang}` : lang;
}

function activeTranslationSetId(): string | undefined {
  const active = activeResumeSet();
  return active?.kind === "translation" || active?.kind === "job" ? active.sourceSetId : active?.id;
}

function translationDocument(lang: "en" | "zh", setId = activeTranslationSetId(), w: Workspace = ws): ResumeSet | undefined {
  return (w.resumeSets ?? []).find((item) => item.kind === "translation"
    && item.sourceSetId === setId && item.translationLanguage === lang);
}

function translationView(document: ResumeSet, w: Workspace = ws): ResumeTranslation | undefined {
  if (document.kind !== "translation" || !document.translation || !document.translationLanguage) return undefined;
  return {
    id: document.id,
    sourceSetId: document.sourceSetId,
    sourceRevision: document.sourceRevision,
    revision: positiveRevision(document.revision),
    text: document.text,
    at: document.at,
    ...document.translation,
    generatedSnapshotText: document.generatedSnapshotText,
    versions: derivedHistory(document.id, w),
  };
}

export function getResumeTranslation(
  lang: "en" | "zh",
  setId: string | undefined = activeTranslationSetId()
): ResumeTranslation | undefined {
  const document = translationDocument(lang, setId);
  return document ? translationView(document) : undefined;
}

export function setResumeTranslation(
  lang: "en" | "zh",
  tr: ResumeTranslation | null,
  setId: string | undefined = activeTranslationSetId(),
  guard?: { source?: ResumeIdentity; existingAt?: string | null; generatedText?: string }
): boolean {
  if (guard?.source) {
    const source = (ws.resumeSets ?? []).find((item) => item.id === guard.source!.id);
    if (!source || positiveRevision(source.revision) !== guard.source.revision || source.id !== setId) return false;
  }
  if (!setId) return false;
  const source = (ws.resumeSets ?? []).find((item) => item.id === setId);
  if (!source) return false;
  const existingDocument = translationDocument(lang, setId);
  const existing = getResumeTranslation(lang, setId);
  if (guard && "existingAt" in guard && (existing?.at ?? null) !== guard.existingAt) return false;
  if (tr) {
    const id = existingDocument?.id ?? tr.id ?? `tr-${hashStableText(`${setId}\u0000${lang}`)}`;
    const at = tr.at || now();
    const document: ResumeSet = {
      id,
      resumeFileId: source.resumeFileId ?? source.id,
      name: existingDocument?.name ?? (lang === "en" ? "English version" : "中文版"),
      text: tr.text,
      at,
      language: lang,
      kind: "translation",
      revision: positiveRevision(existingDocument?.revision) + (existingDocument ? 1 : 0),
      sourceSetId: setId,
      sourceRevision: guard?.source?.revision ?? tr.sourceRevision ?? positiveRevision(source.revision),
      translationLanguage: lang,
      generatedNodeHashes: tr.generatedNodeHashes,
      generatedSnapshotText: guard?.generatedText
        ?? tr.generatedSnapshotText
        ?? (guard?.source ? tr.text : existingDocument?.generatedSnapshotText ?? tr.text),
      translation: {
        src: tr.src,
        generatedAt: tr.generatedAt,
        editedAt: tr.editedAt,
        pendingReview: tr.pendingReview,
        generatedNodeHashes: tr.generatedNodeHashes,
        editedNodeIds: tr.editedNodeIds,
      },
    };
    const snapshot = existingDocument && existingDocument.text !== tr.text
      ? {
          id: `rv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          text: existingDocument.text,
          at: existingDocument.at,
          kind: existingDocument.translation?.editedAt ? "edited" as const : "generated" as const,
          setId: existingDocument.id,
          revision: positiveRevision(existingDocument.revision),
          language: existingDocument.language,
          sourceSetId: existingDocument.sourceSetId,
          sourceRevision: existingDocument.sourceRevision,
          src: existingDocument.translation?.src ?? "",
        }
      : null;
    const importedVersions = normalizeDerivedVersions(tr.versions)
      .map((version) => derivedVersionAsResume(version, id))
      .filter((version): version is ResumeVersion => !!version);
    const withoutImported = (ws.resumeVersions ?? []).filter((version) => version.setId !== id);
    commit({
      ...ws,
      resumeSets: existingDocument
        ? (ws.resumeSets ?? []).map((item) => item.id === existingDocument.id ? document : item)
        : [...(ws.resumeSets ?? []), document],
      resumeVersions: capVersions([
        ...(snapshot ? [snapshot] : []),
        ...importedVersions,
        ...withoutImported,
      ]),
    });
  } else {
    if (!existingDocument) return true;
    commit({
      ...ws,
      resumeSets: (ws.resumeSets ?? []).filter((item) => item.id !== existingDocument.id),
      resumeVersions: (ws.resumeVersions ?? []).filter((version) => version.setId !== existingDocument.id),
      activeSetId: ws.activeSetId === existingDocument.id ? setId : ws.activeSetId,
      removed: { ...(ws.removed ?? {}), [RESUME_SET_MARK + existingDocument.id]: now() },
    });
  }
  return true;
}

export function useResumeTranslations(): Partial<Record<"en" | "zh", ResumeTranslation>> {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return {
    ...(getResumeTranslation("en") ? { en: getResumeTranslation("en") } : {}),
    ...(getResumeTranslation("zh") ? { zh: getResumeTranslation("zh") } : {}),
  };
}

/* ---- 版式档位 ----------------------------------------------------------------
   一个版本一份。传 null 就是还原成默认（把这一条删掉，而不是存一份等于默认的
   记录——那样 sheetStyles 会越攒越多，还分不清「他调过又还原」和「他没调过」）。 */

export function setSheetStyle(variant: string, style: SheetStyle | null) {
  const all = { ...(ws.sheetStyles ?? {}) };
  if (style) all[variant] = style;
  else delete all[variant];
  commit({ ...ws, sheetStyles: all });
}

export function useSheetStyles(): Record<string, SheetStyle> {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return ws.sheetStyles ?? {};
}

/* ---- 简历照片 ----------------------------------------------------------------
   传 null 就是撤掉。存的是已经缩好的那一张（lib/avatar-file.ts 负责缩），
   这里不做任何尺寸检查以外的加工。 */

export function setAvatar(a: ResumeAvatar | null) {
  const at = new Date().toISOString();
  if (a) commit({ ...ws, avatar: a, avatarUpdatedAt: at });
  else {
    const next = { ...ws, avatarUpdatedAt: at };
    delete next.avatar;
    commit(next);
  }
}

export function useAvatar(): ResumeAvatar | null {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return ws.avatar ?? null;
}

/* ---- 这一版不显示哪几段 --------------------------------------------------------
   写好了但这一版不投的经历，留着不删。超级简历在条目上有个 hidden 位，这是他们
   做得对的一条：投产品岗和投运营岗要露的段落本来就不一样，删了再手打回来是笨办法。

   我们按正式文档各存一份（键与 sheetStyles 一致，使用稳定文档 id），
   因为「这一版不投」天然是按版本的决定。存的是条目指纹（lib/resume-doc 的
   entryKey），不是下标——拖动排序之后下标全变，指纹不变。

   主档正文一个字不动：藏起来的是纸上那一段，不是这个人做过的事。找岗位、判匹配、
   抽经历、模拟面试读到的仍然是完整的那一份，这是有意的。 */

export function setEntryHidden(variant: string, key: string, hidden: boolean) {
  const all = { ...(ws.hiddenEntries ?? {}) };
  const cur = new Set(all[variant] ?? []);
  if (hidden) cur.add(key);
  else cur.delete(key);
  if (cur.size) all[variant] = [...cur];
  else delete all[variant];
  commit({ ...ws, hiddenEntries: all });
}

/** 这一版藏起来的条目指纹。没有藏任何东西时返回同一个空集合，省掉无谓的重渲染 */
const NO_HIDDEN: ReadonlySet<string> = new Set();

export function useHiddenEntries(variant: string): ReadonlySet<string> {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  const list = ws.hiddenEntries?.[variant];
  return list && list.length ? new Set(list) : NO_HIDDEN;
}

/* ---- 院校事实标签显隐 ----------------------------------------------------------
   学校名称只负责在 lib/resume-school-tags.ts 里匹配事实；这里仅存用户是否要把这所
   学校的标签印在当前版本上。和隐藏经历一样按版本分开：中文主档可以显示，英文译稿
   可以关闭，彼此不应互相改。 */

export function setSchoolTagsHidden(variant: string, schoolId: string, hidden: boolean) {
  const all = { ...(ws.hiddenSchoolTags ?? {}) };
  const cur = new Set(all[variant] ?? []);
  if (hidden) cur.add(schoolId);
  else cur.delete(schoolId);
  if (cur.size) all[variant] = [...cur];
  else delete all[variant];
  commit({ ...ws, hiddenSchoolTags: all });
}

export function useHiddenSchoolTags(variant: string): ReadonlySet<string> {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  const list = ws.hiddenSchoolTags?.[variant];
  return list && list.length ? new Set(list) : NO_HIDDEN;
}

/**
 * 喂给模型的「我是谁」。简历原文最准，没有就退回经历库里的事实与数字拼一份——
 * 那些是用户自己写下的，比凭空猜强，但覆盖面窄，所以界面要引导贴简历。
 * 示例经历不算数：那是虚构人物的履历，喂进去等于拿别人编的经历替他答题。
 */
export function resumeDigest(): string {
  const artifact = currentResumeArtifact(ws);
  /* artifact 的存在与正文是否为空是两件事。只要用户当前明确选中了某份简历，空正文
     也是这份 artifact 的真实内容；绝不能因为它为空就悄悄换成经历库，导致助手、岗位
     判断、模拟面试和代填分别拿到两套候选人事实。只有根本没有可解析的 artifact 时，
     才把非示例经历作为“尚未建立简历”的有限兜底材料。 */
  if (artifact) return artifact.text;
  const lines: string[] = [];
  for (const s of ws.stories) {
    if (s.sample) continue;
    lines.push(`## ${s.title}（${s.org}，${s.period}）`);
    for (const f of s.facts) lines.push("- " + f);
    for (const m of s.metrics) lines.push(`- ${m.value} ${m.label}`);
    if (s.bestFor.length) lines.push("- 适合投：" + s.bestFor.join("、"));
  }
  return lines.join("\n");
}

/* 简历条目的正文来自界面文案(会跟着语言切换),留存的只是「采纳还是保留」这个决定,
   所以单独一个钩子,不跟着走翻译那条路。 */
export function useBulletDecisions(): Record<string, BulletState> {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return ws.bullets;
}

/** 清空用户数据、回到示例世界。设置里的危险区用。 */
export function resetWorkspace() {
  if (!isLocalCacheCurrent()) return;
  try {
    const storageKey = workspaceStorageKey();
    if (storageKey) localStorage.removeItem(storageKey);
  } catch {
    /* 读不到就算了，下面照样把内存里的换成示例 */
  }
  // 恢复示例不是用户改动：清掉「动过」的记号，这样登录后云端有数据会直接拉回来
  commit(seed(), false);
}

/** 记下这次和云端对齐的时间。同步成功后调，不改内容、不算用户改动。 */
export function markSynced(at = now()) {
  commit({ ...ws, syncedAt: at }, false);
}

/* ---- 新建一个机会 ----------------------------------------------------------- */

function hue(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return HUES[h % HUES.length];
}

/** 公司名取两三个字做标记：英文取首字母，中文取前两字。 */
function shortMark(company: string): string {
  const words = company.trim().split(/\s+/).filter(Boolean);
  const latin = words.filter((w) => /^[A-Za-z]/.test(w));
  if (latin.length >= 2) return (latin[0][0] + latin[1][0]).toUpperCase();
  if (latin.length === 1) return latin[0].slice(0, 2).toUpperCase();
  return company.trim().slice(0, 2) || "??";
}

/**
 * 公司名对应的列表标记。后台生成的机会先落空壳、公司名是后来才抽出来的，
 * 谁改了公司名谁就得拿这个把标记一起换掉，不然卡上一直是「??」。
 */
export function companyMark(company: string): { companyShort: string; markHue: string } {
  const canonical = canonicalCompanyName(company);
  return { companyShort: shortMark(canonical), markHue: hue(canonical) };
}

export interface NewOpportunityInput {
  company: string;
  role: string;
  jd: string;
  /** 界面上「刚刚」这类词各语言不同，由调用方给，数据层不碰文案 */
  justNow: string;
  sourceLabel: string;
  stageLabel: string;
}

/**
 * 拼一条结构完整的机会。
 * 手动新建时后面那些字段留空，界面按空态显示，不编一个假分数出来；走生成管线时
 * 由 rich 一次性铺满（契合度、要求逐条比对、预测问题、调研）。
 */
export function newOpportunity(input: NewOpportunityInput, rich?: Partial<Opportunity>): Opportunity {
  const identity = companyFields(input.company.trim(), rich?.url);
  const company = identity.company;
  const role = input.role.trim();
  return {
    ...blank(input, company, role),
    ...rich,
    ...identity,
    // 新记录身份不能依赖本标签页的列表计数；其他标签页或设备可能同时新增。
    // rich 是模型产物，不能让它决定地址栏里的东西。
    id: `opp-${secureRandomUuid()}`,
    updatedAt: new Date().toISOString(),
  };
}

function blank(input: NewOpportunityInput, company: string, role: string): Opportunity {
  return {
    id: "",
    company,
    companyShort: shortMark(company),
    markHue: hue(company),
    role,
    location: "",
    source: input.sourceLabel,
    stage: "sourced",
    fit: 0,
    fitFactors: [],
    comp: "",
    updated: input.justNow,
    nextAction: { label: input.stageLabel, verb: "" },
    risk: { level: "low", label: "" },
    tags: [],
    jd: input.jd.trim(),
    requirements: [],
    research: [],
    questions: [],
    rounds: [],
    artifacts: [],
    timeline: [],
  };
}

/* ---- 概览数字 --------------------------------------------------------------- */

/**
 * 指挥台顶部那三个数从机会列表现算，不再是写死的常量——新建一条机会，数字当场就动。
 * 「在投」与管线工具条同一个口径：没关闭就算在投。原来这里另用一套「已匹配起算」的
 * 口径，指挥台报 8、管线报 10，两个屏各说各话。
 */
/* 统计只算他自己的。把示例算进去的话，一进来就写着「在投 11」，
   而他真正投出去的是 1 条——第一眼就在给人一个假数字。 */
export function statsFor(opportunities: Opportunity[]) {
  const mine = opportunities.filter((o) => !o.sample);
  const list = mine.length ? mine : [];
  return {
    active: list.filter((o) => o.stage !== "closed").length,
    interviews: list.filter((o) => o.stage === "interviewing").length,
    offers: list.filter((o) => o.stage === "offer").length,
    responseRate: demo.stats.responseRate,
    weekApplied: demo.stats.weekApplied,
  };
}
