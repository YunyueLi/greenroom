import "../styles/resume-studio.css";
import { writeAccountCache } from "../lib/local-owner";
import { prepareResumeFontAccess, ResumeFontAccessError } from "../lib/resume-font-access";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Popover from "@radix-ui/react-popover";
import {
  ChevronDown,
  Check,
  X,
  Sparkles,
  FileText,
  CircleAlert,
  Minus,
  History,
  RotateCcw,
  Plus,
  Clock,
  Upload,
  Loader2,
  Languages,
  ScanSearch,
  SlidersHorizontal,
  Gauge,
  FilePlus2,
  ArrowLeft,
  Smartphone,
  Save,
  Undo2,
  Redo2,
  MoreHorizontal,
  GitCompareArrows,
  Trash2,
} from "lucide-react";
import { AiMark, Button, Segmented, Select, SourceChip, FitScore, Mark, SampleTag } from "../components/primitives";
import { useApp } from "../components/shell/app-context";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { usePageWidth } from "../lib/use-page-width";
import { useLang, splitDot } from "../i18n";
import { useWorkspace } from "../data/demo-i18n";
import {
  useBulletDecisions,
  setBulletDecision,
  setResumeText,
  setResumeTextIfCurrent,
  restoreResumeVersion,
  currentResumeArtifact,
  resolveResumeArtifact,
  copyResumeArtifactToNewFile,
  currentResumeUpdatedAt,
  useResumeVersions,
  useTailored,
  setTailoredDecision,
  setTailoredText,
  restoreTailoredVersion,
  getTailored,
  clearTailored,
  setResumeTranslation,
  getResumeTranslation,
  useResumeTranslations,
  useSheetStyles,
  setSheetStyle as setStoreSheetStyle,
  useAvatar,
  useHiddenEntries,
  setEntryHidden,
  useHiddenSchoolTags,
  setSchoolTagsHidden,
  useResumeSets,
  useCurrentResumeLanguage,
  setCurrentResumeLanguage,
  nameCurrentResumeSet,
  renameResumeSet,
  createResumeSet,
  guessResumeRole,
  initializeBaseResume,
  deleteResumeSet,
  archiveResumeSet,
  restoreResumeSet,
  switchResumeSet,
  masterSheetKey,
  resumeDocumentSheetKey,
  MAX_RESUME_SETS,
  deleteResumeVersion,
  flushSave,
  getWorkspace,
  opportunityCurrentFit,
} from "../data/store";
import type { ResumeIdentity, ResumeSet, ResumeTranslation, ResumeVersion } from "../data/store";
import type { Lang } from "../i18n";
import { getSession } from "../lib/auth";
import { syncLatest, useSyncStatus } from "../lib/sync";
import { useCredits } from "../lib/credits";
import { hasCleanResumeArtifacts } from "../lib/resume-artifact-access";
import { COMPANY_MARK_SIZE } from "../lib/tiers";

/* 这一屏看的是哪一面：排版稿 / 编辑 / 原文。默认编辑，见 docView 那段注释。 */
import { downloadFile } from "../lib/download";
import { downloadSheetPng } from "../lib/sheet-png";
import {
  ENGLISH_DEFAULT_STYLE,
  applyEnglishBusinessLayout,
  TEMPLATES,
  defaultSheetStyleForLanguage,
  matchTemplate,
  resolveEnglishDefaultStyle,
  TITLE_FACES,
  TITLE_EDGES,
  titleComboOk,
} from "../lib/resume-templates";
import { parseResume, unifyDates, type ResumeDoc } from "../lib/resume-doc";
import { opportunityReadiness } from "../lib/opportunity-readiness";
import { serializeResume, textHash } from "../lib/resume-serialize";
import {
  RESUME_SKELETONS,
  createResumeSkeleton,
  matchEmptyResumeSkeleton,
  parseResumeWithSkeleton,
  type ResumeSkeletonId,
  type ResumeSkeletonLanguage,
} from "../lib/resume-skeletons";
import {
  editedResumeNodeIds,
  mergePreservingEditedNodes,
  resumeNodeHashes,
  translateResume,
  detectLang,
  type ResumeTranslationResult,
} from "../lib/resume-translate";
import {
  normalizeResumeFont,
  resumeFontDefinition,
  resumeFontsFor,
  type ResumeLanguage,
  type ResumeOutputLanguage,
} from "../lib/resume-fonts";
import { diagnoseResume, diagnoseResumePagination, isDeliveryBlocker, toHans, type DiagFix, type DiagItem } from "../lib/resume-check";
import { ResumeEditor, type EditFocus } from "../components/ResumeEditor";
import { ResumeDiagnosis } from "../components/ResumeDiagnosis";
import { ResumeFit } from "../components/ResumeFit";
import {
  ResumeDeliveryRail,
  ResumeExportMenu,
  ResumeMailDialog,
  ResumeModeNav,
  ResumeStudioHome,
  ResumeTargetRail,
  tailoredPending,
  type ResumeStudioMode,
  type DeliveryActions,
  type StudioResumeItem,
} from "../components/ResumeStudioPanels";
import {
  ResumeSheet,
  ACCENTS,
  PAPERS,
  PAPER_TINTS,
  TEXTURES,
  paperPx,
  resolveTitle,
  textureThumbUrl,
  SHEET_DEFAULT,
  nextSheetFitCandidates,
  nextSheetExpandCandidates,
  SHEET_FILL_FLOOR,
  SHEET_FILL_TARGET,
  sameSheetStyle,
  type SheetStyle,
  type TitleEdge,
  type TitleFace,
} from "../components/ResumeSheet";
import type { ResumeFont } from "../data/types";
import "../styles/resume-blank.css";
import "../styles/resume-studio-next.css";

import {
  VIEW_KEY, STYLE_TAB_KEY, STYLE_FONT_OPEN_KEY, RESUME_DRAFT_KEY, CUR_VER,
  readDocView, readStyleTab, readStyleFontOpen, fmtAt,
  translationSheetKey, initialDraftScope, resumeDraftKey, readResumeDraft, clearResumeDraft,
  HistoryControls, templatePreviewDoc, storyLabel, versionSnap, useCoarsePointer,
  type DocView, type ExportKind, type StudioHistorySurface, type StudioHistoryOrder, type StyleTab,
  type Bullet, type Variant, type SavedResumeDraft, type TranslationCandidate,
} from "./studio/studio-helpers";
import { startRun, useRun } from "../lib/runs";
import { openChatPanel } from "../lib/run-in-chat";
import { startTailor, tailorKey } from "../lib/tailor-run";
import type { Opportunity } from "../data/types";
import { errText } from "../lib/err-text";
import {
  VersionCompareDialog, TranslationCompareDialog, ResumeBlankStart,
  ResumeFontPicker, StyleMenu, RenameResumeDialog,
} from "./studio/StudioDialogs";
const ResumeShareLazy = lazy(() => import("../components/ResumeShare").then((m) => ({ default: m.ResumeShare })));

export function ResumeStudio() {
  const { t, lang } = useLang();
  const nav = useNavigate();
  const { me, opportunities, stories } = useWorkspace();
  const { toast, openResume, openResumeCreate, setAiOpen } = useApp();
  /* 未登录是账户状态，不是系统错误。界面只说用户此刻能做什么，
     不暴露模型、密钥或调用链路等内部实现。 */
  const accessCopy = lang === "zh"
    ? {
        translate: "登录后可继续翻译。",
        tailor: "登录后可根据目标岗位优化这份简历。",
      }
    : {
        translate: "Log in to continue translating.",
        tailor: "Log in to tailor this resume to the target role.",
      };
  /* 工具条上放得下几件，取决于**这一屏拿到多少宽度**，不是窗口有多宽。
     原来这两条按视口判（1180 / 1440）：右边助手栏一开，1600 的屏上内容区只剩
     八百多，而视口还是 1600，于是工具条照「很宽」排——诊断、出英文版、导出文本、
     版式三个下拉全摆在外面，一行装不下就折成三行，简历被推到屏幕下面去。
     换成量 .page 自己的宽度（usePageWidth 走 ResizeObserver，和容器查询同一个盒子）。
     阈值跟着换成内容框的数：1180 的视口在左栏展开时内容框约 890，1440 约 1150。 */
  const studioPageWidth = usePageWidth();
  const coarsePointer = useCoarsePointer();
  const wide = studioPageWidth >= 1024;
  const compactToolbar = !wide;
  const mobileViewport = studioPageWidth < 768;
  const mobileToolbar = mobileViewport && coarsePointer;
  /* 桌面统一使用锚定浮层；触屏窄屏仍走底部面板。 */
  const dockedStyle = false;
  /* 只有真正的窄屏触控设备才切换成底部 Sheet。仅按宽度会把桌面嵌入预览、浏览器
     缩放和窄窗口误判成手机，版式面板随即铺满整个工作区；桌面即使只剩 390px，
     鼠标仍需要锚在按钮旁的紧凑 Popover。 */
  /* 版式那三个入口在这个宽度以上带文字，以下只留图标。工具条在这一屏是硬约束：
     宽屏上永远一行（见 screens.css 那条注释），多一行就把简历往下推。 */
  const roomy = studioPageWidth >= 1140;
  /* 从作战室过来时带着那条机会（?opp=），直接落在它的改写稿上——不能让人在工作室里
     自己再找一遍刚才看的是哪个岗位。原来这里写死成示例机会的 id。 */
  const [params] = useSearchParams();
  const fromRoom = params.get("opp");
  /* 本地产品验收需要能直接进入一份有内容的简历，不能只看到三张灰色占位卡。
     该夹具同时满足三个边界：只在开发构建、只在 loopback、只在 embed 预览且工作区
     为空时生效；生产、登录用户与真实新用户的空状态均不受影响。 */
  const localEmbeddedReview = import.meta.env.DEV
    && typeof window !== "undefined"
    && ["127.0.0.1", "localhost"].includes(window.location.hostname)
    && params.get("embed") === "1";
  const credits = useCredits();
  /* 本地回归可以显式比较两种权益；生产环境永远只信服务端 credits 回执。 */
  const localAccess = localEmbeddedReview ? params.get("access") : null;
  const resumeWatermarked = localAccess === "paid"
    ? false
    : localAccess === "free"
      ? true
      : !hasCleanResumeArtifacts(credits);
  const recoveredDraft = useRef(readResumeDraft()).current;
  const [studioMode, setStudioMode] = useState<"overview" | ResumeStudioMode>(() =>
    fromRoom ? "fit" : recoveredDraft ? "content" : "overview"
  );
  /* 不带参数进来时落在主档，不是第一条机会的变体。原来默认是空串，于是工作室
     一进来显示的是示例公司那一版，用户自己的简历要再点一下才看得到——
     实测导完简历回到这一屏，看到的还是别人的稿子。 */
  const [variant, setVariant] = useState(fromRoom ?? "master");
  useEffect(() => {
    if (fromRoom) setVariant(fromRoom);
  }, [fromRoom]);
  const [viewingVer, setViewingVer] = useState<number | null>(null); // null → the live, editable current version
  /* 「发送到微信」那一屏。整块按需加载：多数人不会用到它 */
  const [shareOpen, setShareOpen] = useState(false);
  const [mailOpen, setMailOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState<ExportKind | null>(null);
  const exportLock = useRef(false);
  const exportReleaseTimer = useRef<number | null>(null);
  const deliverySurfaceRef = useRef<HTMLDivElement>(null);
  const beginExport = (kind: ExportKind) => {
    if (exportLock.current) return false;
    exportLock.current = true;
    setExportBusy(kind);
    return true;
  };
  const endExport = () => {
    if (exportReleaseTimer.current !== null) window.clearTimeout(exportReleaseTimer.current);
    /* 同步下载（Markdown）会在同一轮事件里结束；保留一个很短的锁，避免双击或
       触控抖动生成两份同名文件。异步 PDF/Word/PNG 也沿用同一条释放规则。 */
    exportReleaseTimer.current = window.setTimeout(() => {
      exportLock.current = false;
      setExportBusy(null);
      exportReleaseTimer.current = null;
    }, 240);
  };
  useEffect(() => () => {
    if (exportReleaseTimer.current !== null) window.clearTimeout(exportReleaseTimer.current);
  }, []);
  /* 主档的真实历史版本：新建/导入/更换/恢复各记一份快照（store 里存全文）。
     示例文档那套 v1–v5 只属于示例世界，真数据一来这套才是版本历史。 */
  const allVersions = useResumeVersions();
  /* 所有可编辑稿共用一套文档模型；基础版/自定义副本是源文档，语言版/岗位版是
     独立派生文档。派生文档被打开时，myResume 仍明确指向它的源文档。 */
  const { sets, active: activeSet } = useResumeSets();
  const primarySets = useMemo(
    () => sets.filter((resumeSet) => resumeSet.kind === "base" || resumeSet.kind === "custom"),
    [sets]
  );
  const baseSets = useMemo(() => sets.filter((resumeSet) => resumeSet.kind === "base"), [sets]);
  const activeSourceSet = useMemo(() => {
    if (!activeSet) return primarySets.find((item) => item.kind === "base") ?? primarySets[0] ?? null;
    if (activeSet.kind !== "translation" && activeSet.kind !== "job") return activeSet;
    const exact = primarySets.find((item) => item.id === activeSet.sourceSetId);
    if (exact && (exact.resumeFileId ?? exact.id) === activeSet.resumeFileId) return exact;
    /* 早期派生稿可能没写 sourceSetId，但已经有 resumeFileId；只允许在同一档案里
       找基础版做兼容。缺失时停在空态，绝不能借账户里另一份档案的正文。 */
    return primarySets.find((item) => item.kind === "base" && item.resumeFileId === activeSet.resumeFileId)
      ?? null;
  }, [activeSet, primarySets]);
  const myResume = activeSourceSet?.text ?? "";
  const reviewSeeded = useRef(false);
  const reviewEnglishOpened = useRef(false);
  useEffect(() => {
    if (!localEmbeddedReview || reviewSeeded.current || myResume.trim()) return;
    reviewSeeded.current = true;
    if (activeSourceSet && activeSet?.id !== activeSourceSet.id) switchResumeSet(activeSourceSet.id);
    setResumeText(serializeResume(templatePreviewDoc(lang)), "create", lang === "zh" ? "zh" : "en");
  }, [activeSet?.id, activeSourceSet, lang, localEmbeddedReview, myResume]);
  const storedResumeLanguage = useCurrentResumeLanguage();
  const activeSets = useMemo(() => primarySets.filter((resumeSet) => !resumeSet.archivedAt), [primarySets]);
  const archivedSets = useMemo(() => primarySets.filter((resumeSet) => !!resumeSet.archivedAt), [primarySets]);
  /* 历史快照按文档分开看：切换副本后，不混入另一份文档的旧稿。 */
  const realVersions = useMemo(() => allVersions.filter((v) => v.setId === activeSet?.id), [allVersions, activeSet]);
  const [realVerId, setRealVerId] = useState<string | null>(null);
  const realVer = realVerId ? realVersions.find((v) => v.id === realVerId) ?? null : null;
  const [compareVer, setCompareVer] = useState<ResumeVersion | null>(null);
  const [deleteVer, setDeleteVer] = useState<ResumeVersion | null>(null);
  const [renameSet, setRenameSet] = useState<ResumeSet | null>(null);
  const [delSet, setDelSet] = useState<ResumeSet | null>(null);

  /**
   * 新建一份简历。三种来源，点一下就完成——不先要他起名。
   *
   * 名字为什么自动给：他点「新建简历」时想的是「加一份」，名字是这份简历的属性，
   * 不是动手的前置条件；而且此刻他往往还不知道该叫什么（尤其是导入，文件还没选）。
   * 所以先给「简历 2」这种占位名，等这份有了正文，store 那边从正文里认出职位来
   * 替换掉（见 guessResumeRole）。要自己命名，菜单里的重命名随时可用。
   */
  const addResume = (from: "copy" | "blank"): boolean => {
    if (baseSets.length >= MAX_RESUME_SETS) return false;
    /* 首页复制也不能绕过编辑器的未保存边界；否则按钮会悄悄复制上一次正式稿。 */
    if (draftChanged && draftDirty.current) {
      toast(t("studio_switch_unsaved"));
      return false;
    }
    /* 还没分份：先把手上这一份落成具名的一份，名字同样自动取，占位名兜底 */
    if (!primarySets.length) {
      nameCurrentResumeSet(guessResumeRole(myResume) || t("set_default_name", { n: 1 }), true);
    }
    /* 编号按「已有几份」算。sets 这一轮还是旧值（store 的改动要到下一次渲染才到），
       所以自己数：刚才补的那一份也要算进去。 */
    const n = (baseSets.length || 1) + 1;
    const generatedName = t("set_default_name", { n });
    let made: ResumeSet | null = null;
    if (from === "copy") {
      /* 复制用户正在看的成品，而非派生文档背后的旧底稿。岗位版已采纳内容、语言版
         以及历史快照都由同一 artifact 解析器给出，复制后成为完全独立的新档案。 */
      const artifact = currentResumeArtifact(getWorkspace());
      const result = artifact
        ? copyResumeArtifactToNewFile({
            documentId: artifact.documentId,
            ...(artifact.versionId ? { versionId: artifact.versionId } : {}),
          }, generatedName)
        : null;
      made = result?.ok && result.identity
        ? getWorkspace().resumeSets?.find((item) => item.id === result.identity!.id) ?? null
        : null;
    } else {
      made = createResumeSet(generatedName, false, true);
    }
    if (!made) return false;
    setVariant("master");
    setViewingVer(null);
    setRealVerId(null);
    toast(t("set_created", { name: made.name }), { tone: "success" });
    return true;
  };

  const importResume = () => {
    if (!myResume.trim()) {
      openResume();
      return;
    }
    if (baseSets.length >= MAX_RESUME_SETS) {
      toast(t("studio_resume_limit"), { tone: "error" });
      return;
    }
    /* 先读文件，保存时才创建新主档。取消文件选择或关闭弹窗都不会制造空简历；
       提交时由全局导入器重新读取 store，避免弹窗打开期间另一台设备同步了主档列表。 */
    openResumeCreate();
  };

  /* 变体不再写死两家虚构公司：工作区里每条机会都可以有一份针对它改写的简历。
     没有机会时只有主档，界面按空态显示。 */
  const variants: Variant[] = opportunities.map((o) => ({
    id: o.id,
    label: o.company,
    company: o.company,
    companyShort: o.companyShort,
    markHue: o.markHue,
    role: o.role,
    url: o.url,
    fit: opportunityCurrentFit(o),
    sample: o.sample,
  }));
  /* 语言版本按当前主档隔离。它和主档共用同一套编辑、版式与导出能力，但保存、
     恢复草稿和历史都是自己的文档边界。 */
  const translations = useResumeTranslations();
  const trLang: "en" | "zh" | null = variant === "tr-en" ? "en" : variant === "tr-zh" ? "zh" : null;
  const trDoc = trLang ? translations[trLang] : undefined;
  const trSet = trDoc ? sets.find((item) => item.id === trDoc.id && item.kind === "translation") : undefined;
  const isTr = !!trLang && !!trDoc;
  const isMaster = !isTr && (variant === "master" || !variants.length);
  const cur = variants.find((v) => v.id === variant) ?? variants[0];
  /* 基础简历和译文不属于任何岗位。旧逻辑在找不到 variant 时回退第一条机会，
     导致基础简历导出的文件名莫名带上第一家公司，也会把译文误当成那份岗位稿。 */
  const curOpp = !isMaster && !isTr && cur ? opportunities.find((o) => o.id === cur.id) ?? null : null;
  const jobSet = curOpp
    ? sets.find((item) => item.kind === "job" && item.opportunityId === curOpp.id
      && item.sourceSetId === activeSourceSet?.id)
    : undefined;
  const initialActiveReflected = useRef(false);
  useEffect(() => {
    if (initialActiveReflected.current || !activeSet) return;
    initialActiveReflected.current = true;
    if (fromRoom) {
      const fromRoomDocument = sets.find((item) => item.kind === "job" && item.opportunityId === fromRoom
        && item.sourceSetId === activeSourceSet?.id);
      if (fromRoomDocument) switchResumeSet(fromRoomDocument.id);
      return;
    }
    if (activeSet.kind === "translation" && activeSet.translationLanguage) {
      setVariant(`tr-${activeSet.translationLanguage}`);
    } else if (activeSet.kind === "job" && activeSet.opportunityId) {
      setVariant(activeSet.opportunityId);
    } else {
      setVariant("master");
    }
  }, [activeSet, fromRoom, sets]);

  /* Markdown 用于粘贴到招聘系统或邮件正文；内容必须和当前预览完全一致，
     不能把示例段落或基础简历偷偷拼进岗位版本。 */
  const exportDoc = async (): Promise<void> => {
    if (!beginExport("Text")) return;
    try {
      const stem = `${sheetDoc.name || me.name || t("studio_title")}-${curOpp ? curOpp.company : t("var_master")}`;
      const name = downloadFile(`${stem}.md`, `${serializeResume(sheetDoc).trim()}\n`, "text/markdown");
      toast(t("exported_file", { name }), { tone: "success" });
    } catch {
      toast(t("studio_export_failed", { kind: t("export_md") }), {
        tone: "error",
        action: { label: t("retry"), onClick: () => void exportDoc() },
      });
    } finally {
      endExport();
    }
  };

  /* 岗位要求直接读那条机会已经判过的结果——贴招聘信息生成那一步就算好了，
     不必也不该在这里重算一遍。手动建的机会没有判断结果，界面按空态显示。 */
  const reqs = curOpp?.requirements ?? [];

  /* 逐条改写。选中某条机会且已经改写过，就读那份真实结果；否则是示例文档，
     界面上会标出来。两种情况下「采纳还是保留」都存进工作区，刷新和切页都还在。 */
  const decisions = useBulletDecisions();
  const tailoredAll = useTailored();
  const doc = curOpp && activeSourceSet
    ? getTailored(curOpp.id, getWorkspace(), activeSourceSet.id)
    : undefined;
  const currentDocumentSet = isTr && trSet
    ? trSet
    : curOpp && doc && jobSet
      ? jobSet
      : activeSourceSet;
  const activeSourceIdentity: ResumeIdentity | null = activeSourceSet
    ? { id: activeSourceSet.id, revision: activeSourceSet.revision ?? 1 }
    : null;
  const isReal = !!doc;
  const [jobVerId, setJobVerId] = useState<string | null>(null);
  const jobVer = jobVerId ? doc?.versions?.find((version) => version.id === jobVerId) ?? null : null;
  useEffect(() => setJobVerId(null), [curOpp?.id]);

  const bullets = useMemo<Bullet[]>(() => {
    if (doc) {
      return doc.bullets.map((b, i) => {
        const d = doc.decisions[b.id ?? String(i)];
        const decided = d !== undefined;
        return {
          id: "t" + i,
          // 采纳就用改写后的，保留就用原句；新增条目没有原句，保留等于不要这条
          text: d === false ? b.from || b.to : b.to,
          story: b.requirement,
          storyId: "",
          diff: decided ? null : { from: b.from || t("studio_new_bullet"), to: b.to, why: b.why },
        };
      });
    }
    const base: Bullet[] = [
      { id: "b1", text: t("sb1"), story: t("ev_agent"), storyId: "agent-harness", diff: null },
      { id: "b2", text: t("sb2"), story: t("ev_agent"), storyId: "agent-harness", diff: null },
      { id: "b3", text: t("sb3"), story: t("ev_growth"), storyId: "growth-loop", diff: { from: t("sb3"), to: t("sb3_to"), why: t("sb3_why") } },
      { id: "b4", text: t("sb4"), story: t("ev_agent"), storyId: "agent-harness", diff: null },
    ];
    return base.map((b) => {
      const d = decisions[b.id];
      if (!d || !b.diff) return b;
      return d.accepted ? { ...b, text: b.diff.to, diff: null } : { ...b, diff: null };
    });
  }, [t, decisions, doc]);

  /* ---- 排版稿 ----
     材料工作室原来只有两种样子：主档是一段 <pre> 原文，变体是一列逐条改写。
     两种都不是「一份能投出去的简历」。这里把简历正文拆成结构（lib/resume-doc.ts）
     排成 A4，采纳过的改写直接落进正文里——他看到的就是投出去的那一版。 */
  /* 一进来默认就是编辑。这一屏最值钱的能力是当场把简历改成能投的样子，藏在一个
     「编辑」页签后面等人自己发现太亏；而且编辑态本身是左边整张纸、右边表单，
     默认进编辑不是把稿子藏起来，两样同时在。排版稿和原文留在视图开关里随时能切，
     切过就记住他的选择（存 gr_studio_view），下次进来按上次那个来。
     语言版本也复用这一个编辑器：换语言是换文档，不是换一套残缺工具。 */
  const [docView, setDocViewState] = useState<DocView>(() => (recoveredDraft ? "edit" : readDocView()));
  /* 供本地验收直接打开一份完整英文稿。它只写 loopback embed 的隔离沙盒，不调用
     模型、不读取真实账号，也不改变生产生成链路；这样设计、窄屏、编辑和导出可以
     在同一条真实文档路径上验收，而不是拿静态图片冒充英文版。 */
  useEffect(() => {
    if (!localEmbeddedReview || params.get("previewEnglish") !== "1"
      || reviewEnglishOpened.current || !activeSourceSet || !myResume.trim()) return;
    reviewEnglishOpened.current = true;
    let english = getResumeTranslation("en", activeSourceSet.id);
    if (!english) {
      const englishDoc = templatePreviewDoc("en");
      const at = new Date().toISOString();
      setResumeTranslation("en", {
        id: `preview-en-${activeSourceSet.id}`,
        sourceSetId: activeSourceSet.id,
        sourceRevision: activeSourceSet.revision ?? 1,
        revision: 1,
        text: serializeResume(englishDoc),
        at,
        src: textHash(myResume),
        generatedAt: at,
        pendingReview: [],
        generatedNodeHashes: resumeNodeHashes(englishDoc),
        editedNodeIds: [],
        versions: [],
      }, activeSourceSet.id);
      english = getResumeTranslation("en", activeSourceSet.id);
    }
    if (!english?.id) return;
    const nextSheetKey = resumeDocumentSheetKey(english.id);
    if (!getWorkspace().sheetStyles?.[nextSheetKey]) {
      setStoreSheetStyle(nextSheetKey, defaultSheetStyleForLanguage("en"));
    }
    switchResumeSet(english.id);
    setVariant("tr-en");
    setViewingVer(null);
    setStudioMode("content");
    setDocViewState("edit");
  }, [activeSourceSet, localEmbeddedReview, myResume, params]);
  const contentHistoryKey = resumeDocumentSheetKey(currentDocumentSet?.id ?? activeSourceSet?.id);
  const liveDocumentArtifact = currentDocumentSet
    ? resolveResumeArtifact(getWorkspace(), { documentId: currentDocumentSet.id })
    : currentResumeArtifact(getWorkspace());
  const viewedVersion = jobVer ?? realVer;
  const viewedArtifact = currentDocumentSet && viewedVersion
    ? resolveResumeArtifact(getWorkspace(), {
        documentId: currentDocumentSet.id,
        versionId: viewedVersion.id,
      })
    : null;
  /* 当前正文只从统一成品接口读取。岗位版在这里已经包含所有已采纳内容；历史版则
     精确绑定到正在看的 versionId，不再让预览、导出和分享各自猜一份正文。 */
  const currentDocumentText = liveDocumentArtifact?.text ?? "";
  const visibleDocumentText = viewedArtifact?.text ?? currentDocumentText;
  const currentDocumentAt = currentDocumentSet?.at ?? currentResumeUpdatedAt(getWorkspace());
  useEffect(() => {
    if (studioMode !== "content" && studioMode !== "overview") setDocViewState("sheet");
  }, [studioMode]);
  const setDocView = (v: DocView) => {
    setDocViewState(v);
    try {
      writeAccountCache(VIEW_KEY, v);
    } catch {
      /* 隐私模式禁写：这一次照常用，只是记不住 */
    }
  };
  /* 编辑态右列那张纸的缩放按列的实际宽度现算（A4 排版宽 794px）——
     写死一个缩放值在窄列里是邮票、在宽列里又装不满。 */
  const [editPrevW, setEditPrevW] = useState(0);
  const roRef = useRef<ResizeObserver | null>(null);
  /* 用回调 ref 而不是副作用挂观察器。原来那一版写成 useEffect(..., [docView])，
     只在视图档位变化时跑一次；而右列那张纸的容器是在 `docView === "edit" && draft`
     里面渲染的，draft 又要等另一个副作用填上——所以默认进编辑之后首次渲染时
     ref 还是空的，副作用早退，依赖里没有 draft 就再也不会重跑。结果宽度永远是 0、
     缩放永远停在写死的兜底 420，纸按错误尺寸算分页，屏幕上就是被切成几段中间空一片。
     回调 ref 是节点真挂上时才被调用的，不存在这个时序缺口。
     挂上先量一次同步宽度：观察器第一次回调要等一帧，那一帧里纸仍按兜底值画。 */
  const editPrevRef = useCallback((el: HTMLDivElement | null) => {
    roRef.current?.disconnect();
    roRef.current = null;
    if (!el) return;
    setEditPrevW(el.getBoundingClientRect().width);
    const ro = new ResizeObserver((es) => setEditPrevW(es[0].contentRect.width));
    ro.observe(el);
    roRef.current = ro;
  }, []);
  /* 上限原来是 0.85——没有理由把纸压在 100% 以下。栏够宽就按原尺寸画，
     那是他投出去的真实大小。下限 0.4 留着防窄屏画不下。 */
  const editScale = Math.max(0.4, Math.min(1, (editPrevW > 0 ? editPrevW : 420) / 794));
  const draftHistory = useRef<ResumeDoc[]>(recoveredDraft ? [parseResumeWithSkeleton(recoveredDraft.text)] : []);
  const draftHistoryAt = useRef(recoveredDraft ? 0 : -1);
  const draftHistoryOwner = useRef(contentHistoryKey);
  const draftSourceText = useRef(currentDocumentText);
  /* 草稿先于排版稿建立：切去预览、岗位适配或交付时，纸上仍然必须是刚刚输入的
     当前版本，而不是上一次正式保存的旧版本。 */
  const [draft, setDraft] = useState<ResumeDoc | null>(() =>
    recoveredDraft ? parseResumeWithSkeleton(recoveredDraft.text) : null
  );
  const sheetDoc = useMemo(() => {
    if (viewedArtifact) return parseResumeWithSkeleton(visibleDocumentText);
    /* 草稿只属于当前文档。切主档或语言版本时，上一份内存草稿不能串到新文档。 */
    const currentDraft = draftHistoryOwner.current === contentHistoryKey ? draft : null;
    return currentDraft ?? parseResumeWithSkeleton(currentDocumentText);
  }, [contentHistoryKey, currentDocumentText, draft, viewedArtifact, visibleDocumentText]);
  /* 分享冻结的是屏幕上这份纸，而不是上一次正式保存的正文。编辑中的草稿尚未拥有
     持久化版本号，因此给它一枚由正文指纹派生的独立快照身份；这样公开快照、复用
     判断和审计元数据始终描述同一份内容，不会出现“页面是 B、hash 却属于 A”。 */
  const shareArtifact = useMemo(() => {
    if (viewedArtifact) return viewedArtifact;
    if (!liveDocumentArtifact) return null;
    const visibleText = serializeResume(sheetDoc);
    const visibleHash = textHash(visibleText);
    if (visibleHash === liveDocumentArtifact.textHash) return liveDocumentArtifact;
    return {
      ...liveDocumentArtifact,
      text: visibleText,
      textHash: visibleHash,
      versionId: `draft-${visibleHash}`,
      revision: liveDocumentArtifact.revision + 1,
      artifactId: `${liveDocumentArtifact.resumeFileId}:${liveDocumentArtifact.documentId}:draft:${visibleHash}`,
    };
  }, [liveDocumentArtifact, sheetDoc, viewedArtifact]);
  const sheetEmpty = !sheetDoc.name && !sheetDoc.sections.length;

  const copyViewedVersion = () => {
    if (!viewedArtifact) return;
    const result = copyResumeArtifactToNewFile({
      documentId: viewedArtifact.documentId,
      versionId: viewedArtifact.versionId,
    });
    if (!result.ok) {
      toast(t("studio_resume_limit"), { tone: "error" });
      return;
    }
    const made = result.identity
      ? getWorkspace().resumeSets?.find((item) => item.id === result.identity!.id)
      : undefined;
    setVariant("master");
    setViewingVer(null);
    setRealVerId(null);
    setJobVerId(null);
    setDocView("edit");
    toast(t("set_created", { name: made?.name ?? t("var_master") }), { tone: "success" });
  };

  /* ---- 结构化编辑（主档） ----
     左表单右预览，保存时序列化回主档文本。规格照超级简历的编辑器，
     见 components/ResumeEditor.tsx 顶上的量法记录。 */
  /* Office 的快速访问工具栏不跟当前功能页走；我们也不能让正文和版式各维护一颗
     “自己的撤销”。这里额外记录两套底层历史的真实先后顺序，页头只回退当前文档
     最近一次动作。底层快照仍各自负责数据，顺序表只负责调度，不制造第三份正文。 */
  const documentHistory = useRef<Record<string, StudioHistoryOrder>>({});
  const [, setDocumentHistoryTick] = useState(0);
  const documentHistoryFor = (key: string) => {
    let state = documentHistory.current[key];
    if (!state) {
      state = { undo: [], redo: [] };
      documentHistory.current[key] = state;
    }
    return state;
  };
  const recordDocumentChange = (key: string, surface: StudioHistorySurface) => {
    const state = documentHistoryFor(key);
    state.undo = [...state.undo, surface].slice(-90);
    state.redo = [];
    setDocumentHistoryTick((value) => value + 1);
  };
  const clearDocumentSurface = (key: string, surface: StudioHistorySurface) => {
    const state = documentHistory.current[key];
    if (!state) return;
    state.undo = state.undo.filter((item) => item !== surface);
    state.redo = state.redo.filter((item) => item !== surface);
    setDocumentHistoryTick((value) => value + 1);
  };
  const lastHistoryWrite = useRef(0);
  /* 这是编辑器自己的并发边界，不等同于工作区的 touched：
     - 用户按下任意键的那一刻就置为 true，不能等 450ms 恢复缓存写完；
     - 后台同步即使恰好在这 450ms 内完成，也不得用旧正式稿覆盖当前输入；
     - 只有明确保存成功、取消，或在完全未编辑时接收更新的云端稿才清零。

     生产记录里的真实失败序列正发生在这个窗口：输入新城市后，同一字段在保存动作
     前立刻回到旧城市。旧代码只比较 draftSavedAt，而它仍是上一次缓存时间，因此把
     正在输入的稿子误判成“可被正式版本接管”。 */
  const draftDirty = useRef(!!recoveredDraft);
  const [draftChanged, setDraftChanged] = useState(!!recoveredDraft);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(recoveredDraft?.at ?? null);
  const [savingResume, setSavingResume] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const saveInFlight = useRef(false);
  const syncStatus = useSyncStatus();
  const [blankStep, setBlankStep] = useState<"choose" | "setup">("choose");
  const [blankScene, setBlankScene] = useState<ResumeSkeletonId>("student");
  const [blankLanguage, setBlankLanguage] = useState<ResumeSkeletonLanguage>(() => (lang === "zh" ? "zh" : "en"));
  const [blankLanguageExplicit, setBlankLanguageExplicit] = useState(false);
  /* true 只表示这份稿子还没越过第一次保存边界。它不进工作区，离开页面自然消失。 */
  const [blankDraft, setBlankDraft] = useState(!!recoveredDraft?.blank);
  const activeDraftScope = useRef(contentHistoryKey);
  activeDraftScope.current = contentHistoryKey;
  const draftWriteFailed = useRef(false);
  const draftEditRevision = useRef(0);
  // 编辑事件内写入恢复副本，切文档、导航或立即刷新都不依赖防抖计时器。
  const persistDraft = (next: ResumeDoc, blank = blankDraft && !isTr) => {
    const at = new Date().toISOString();
    try {
      localStorage.setItem(resumeDraftKey(contentHistoryKey), JSON.stringify({
        text: serializeResume(next), at, blank, pending: true,
      }));
      draftWriteFailed.current = false;
      setDraftSavedAt(at);
      return true;
    } catch {
      setDraftSavedAt(null);
      if (!draftWriteFailed.current) toast(t("studio_draft_cache_failed"), { tone: "error" });
      draftWriteFailed.current = true;
      return false;
    }
  };
  const resetDraftHistory = (next: ResumeDoc) => {
    draftHistory.current = [next];
    draftHistoryAt.current = 0;
    draftHistoryOwner.current = contentHistoryKey;
    lastHistoryWrite.current = 0;
    clearDocumentSurface(contentHistoryKey, "content");
  };
  const updateDraft = (next: ResumeDoc) => {
    draftEditRevision.current += 1;
    persistDraft(next);
    draftDirty.current = true;
    setDraftChanged(true);
    setSaveFailed(false);
    setDraft(next);
    const now = Date.now();
    const list = draftHistory.current.slice(0, draftHistoryAt.current + 1);
    /* 连续输入合并成一个历史节点；停顿、拖动或切换字段后才新增节点。
       这样撤销不会逐字倒退，同时最近五十步仍能覆盖结构调整。 */
    if (list.length && now - lastHistoryWrite.current < 700) list[list.length - 1] = next;
    else {
      list.push(next);
      recordDocumentChange(contentHistoryKey, "content");
    }
    draftHistory.current = list.slice(-50);
    draftHistoryAt.current = draftHistory.current.length - 1;
    draftHistoryOwner.current = contentHistoryKey;
    lastHistoryWrite.current = now;
  };
  const undoDraft = () => {
    if (draftHistoryAt.current <= 0) return;
    draftEditRevision.current += 1;
    draftDirty.current = true;
    setDraftChanged(true);
    setSaveFailed(false);
    draftHistoryAt.current -= 1;
    persistDraft(draftHistory.current[draftHistoryAt.current]);
    setDraft(draftHistory.current[draftHistoryAt.current]);
    lastHistoryWrite.current = 0;
  };
  const redoDraft = () => {
    if (draftHistoryAt.current >= draftHistory.current.length - 1) return;
    draftEditRevision.current += 1;
    draftDirty.current = true;
    setDraftChanged(true);
    setSaveFailed(false);
    draftHistoryAt.current += 1;
    persistDraft(draftHistory.current[draftHistoryAt.current]);
    setDraft(draftHistory.current[draftHistoryAt.current]);
    lastHistoryWrite.current = 0;
  };
  const startEdit = () => {
    /* 任务页之间切换不是关闭文档。只要仍是同一份主档，就继续使用内存草稿和历史；
       旧实现每次回到“内容”都重建历史，正好违背常驻撤销的承诺。 */
    if (draft && draftHistoryOwner.current === contentHistoryKey) {
      setDocView("edit");
      return;
    }
    const saved = readResumeDraft(contentHistoryKey, currentDocumentAt);
    const next = saved ? parseResumeWithSkeleton(saved.text) : parseResumeWithSkeleton(currentDocumentText);
    draftDirty.current = !!saved;
    setDraftChanged(!!saved);
    setSaveFailed(false);
    setDraft(next);
    setBlankDraft(!!saved?.blank);
    setDraftSavedAt(saved?.at ?? null);
    resetDraftHistory(next);
    setDocView("edit");
  };
  const startBlankDraft = () => {
    const next = createResumeSkeleton(blankScene, blankLanguage);
    persistDraft(next, true);
    setCurrentResumeLanguage(blankLanguage);
    draftDirty.current = true;
    setDraftChanged(true);
    setSaveFailed(false);
    setDraft(next);
    setBlankDraft(true);
    resetDraftHistory(next);
    setDocView("edit");
  };
  /* 旧预览或恢复草稿可能在英文界面下先生成空骨架，随后用户切回中文。
     只纠正完全空白且未被用户主动指定语言的骨架；导入简历、已经填写的内容，
     以及用户明确选择的英文稿都不动。 */
  useEffect(() => {
    if (!blankDraft || !draft || blankLanguageExplicit) return;
    const matched = matchEmptyResumeSkeleton(draft);
    const preferred: ResumeSkeletonLanguage = lang === "zh" ? "zh" : "en";
    if (!matched || matched.language === preferred) return;
    const next = createResumeSkeleton(matched.id, preferred);
    persistDraft(next, true);
    draftDirty.current = true;
    setDraftChanged(true);
    setSaveFailed(false);
    setBlankLanguage(preferred);
    setDraft(next);
    resetDraftHistory(next);
  }, [blankDraft, blankLanguageExplicit, draft, lang]);
  /* 编辑是默认那一面，所以当前文档一换就备好对应草稿；主档与语言版本走同一个编辑器，
     但各自保留独立的恢复副本和历史。 */
  useEffect(() => {
    if (docView !== "edit" && (!draft || draftDirty.current)) return;
    /* 已经在编辑的稿子可能来自刷新恢复。不能因为主档仍是上次正式保存的版本，
       就把恢复出来的本地草稿覆盖掉。 */
    if (draft && draftHistoryOwner.current === contentHistoryKey
      && (draftDirty.current || saveInFlight.current || draftSourceText.current === currentDocumentText)) return;
    /* 选择骨架时 draft 已经在内存里。这里再按空主档解析一次会把它立刻冲掉。 */
    if (blankDraft && !isTr) return;
    if (!currentDocumentText.trim()) {
      setDraft(null);
      return;
    }
    const recovered = readResumeDraft(contentHistoryKey, currentDocumentAt);
    const next = parseResumeWithSkeleton(recovered?.text ?? currentDocumentText);
    // A clean editor follows a newly synced document. Keep an actual unsaved
    // draft intact; an old clean preview must not masquerade as the current one.
    draftSourceText.current = currentDocumentText;
    draftDirty.current = !!recovered;
    setDraftChanged(!!recovered);
    setDraftSavedAt(recovered?.at ?? null);
    setBlankDraft(!!recovered?.blank && !isTr);
    setDraft(next);
    /* 首次进入编辑器也必须有可回退的基线。旧实现只把正文塞进 draft，却没有初始化
       draftHistory，导致第一次输入成为历史里的第 0 项，按钮亮过却无处可退。 */
    resetDraftHistory(next);
    // myResume 只在保存、导入、恢复版本时变；打字改的是 draft，不会把编辑中的稿子冲掉
  }, [docView, currentDocumentText, currentDocumentAt, contentHistoryKey, variant, blankDraft, draft, isTr]);
  const saveEdit = async () => {
    if (!draft || saveInFlight.current) return;
    const savedText = serializeResume(draft);
    const savedDraftKey = resumeDraftKey(contentHistoryKey);
    const savedAccountId = getSession()?.user_id;
    const savedEditRevision = draftEditRevision.current;
    persistDraft(draft);
    const primaryIdentity = activeSourceIdentity;
    const jobRevision = curOpp && doc ? doc.revision ?? 1 : undefined;
    saveInFlight.current = true;
    setSavingResume(true);
    setSaveFailed(false);
    try {
      if (isTr && trLang && trDoc) {
        const at = new Date().toISOString();
        const editedIds = editedResumeNodeIds(
          draft,
          trDoc.generatedNodeHashes,
          trDoc.generatedSnapshotText ? parseResumeWithSkeleton(trDoc.generatedSnapshotText) : undefined
        );
        const versions = trDoc.text === savedText
          ? trDoc.versions ?? []
          : [
              { text: trDoc.text, at: trDoc.at, kind: "edited" as const },
              ...(trDoc.versions ?? []),
            ].slice(0, 20);
        const saved = setResumeTranslation(trLang, {
          ...trDoc,
          id: trDoc.id ?? crypto.randomUUID(),
          text: savedText,
          at,
          editedAt: at,
          editedNodeIds: editedIds,
          pendingReview:
            trLang === "en" && (!draft.name.trim() || /[\u3400-\u9fff]/u.test(draft.name)) ? ["name"] : [],
          versions,
        }, trDoc.sourceSetId ?? activeSourceSet?.id, { existingAt: trDoc.at });
        if (!saved) throw new Error("resume-write-conflict");
      } else if (curOpp && doc) {
        if (!setTailoredText(curOpp.id, savedText, jobRevision, activeSourceSet?.id)) throw new Error("resume-write-conflict");
      } else {
        const saved = primaryIdentity
          ? setResumeTextIfCurrent(
              primaryIdentity,
              savedText,
              blankDraft ? "create" : "replace",
              blankDraft ? blankLanguage : resumeLanguage
            )
          : initializeBaseResume(savedText, {
              name: guessResumeRole(savedText) || t("set_default_name", { n: 1 }),
              kind: blankDraft ? "create" : "import",
              language: blankDraft ? blankLanguage : resumeLanguage,
              auto: true,
            });
        if (!saved.ok) throw new Error("resume-write-conflict");
      }
      /* 先同步写入浏览器恢复副本，再进入云端链路；哪怕网络中断，当前编辑也不会丢。 */
      flushSave();
      const result = await syncLatest();
      const savedConfirmed = isTr && trLang
        ? getResumeTranslation(trLang, trDoc?.sourceSetId ?? activeSourceSet?.id)?.text === savedText
        : curOpp && doc
          ? getTailored(curOpp.id, getWorkspace(), activeSourceSet?.id)?.text === savedText
          : (currentDocumentSet ? resolveResumeArtifact(getWorkspace(), { documentId: currentDocumentSet.id }) : currentResumeArtifact(getWorkspace()))?.text === savedText;
      if (result.state !== "ok" || !savedConfirmed) throw new Error("resume-not-confirmed");
      // 在途保存只能确认自己提交的正文，不能清掉切换后的草稿或随后输入的内容。
      const cached = localStorage.getItem(savedDraftKey);
      const unchanged = !cached || (JSON.parse(cached) as SavedResumeDraft).text === savedText;
      const sameDocument = activeDraftScope.current === contentHistoryKey && savedAccountId === getSession()?.user_id;
      const noNewerInput = !sameDocument || savedEditRevision === draftEditRevision.current;
      if (unchanged && noNewerInput) localStorage.removeItem(savedDraftKey);
      if (!sameDocument || !unchanged || !noNewerInput) return;
      clearResumeDraft(contentHistoryKey);
      draftSourceText.current = savedText;
      draftDirty.current = false;
      setDraftChanged(false);
      setDraftSavedAt(null);
      setBlankDraft(false);
      setBlankStep("choose");
      /* 保存不是关闭文档。保留当前草稿与历史，用户切去预览后仍可以像 Office 一样
         撤销刚保存的动作；sheetDoc 继续显示同一份已确认正文。 */
      setDocViewState("sheet");
      setStudioMode("preview");
      toast(t("ed_saved"), { tone: "success" });
    } catch {
      /* 不清恢复草稿、不退出编辑器。界面只给用户处置建议，不泄露数据库、接口或鉴权细节。 */
      const at = new Date().toISOString();
      try {
        if (!localStorage.getItem(savedDraftKey)) localStorage.setItem(savedDraftKey, JSON.stringify({ text: savedText, at, blank: blankDraft && !isTr, pending: true }));
        if (activeDraftScope.current === contentHistoryKey) setDraftSavedAt(at);
      } catch {
        if (activeDraftScope.current === contentHistoryKey) setDraftSavedAt(null);
      }
      if (activeDraftScope.current === contentHistoryKey) setSaveFailed(true);
      toast(t("ed_save_failed"), { tone: "error" });
    } finally {
      saveInFlight.current = false;
      setSavingResume(false);
    }
  };
  const cancelEdit = () => {
    clearResumeDraft(contentHistoryKey);
    draftDirty.current = false;
    setDraftChanged(false);
    setSaveFailed(false);
    setDraftSavedAt(null);
    setDraft(null);
    draftHistory.current = [];
    draftHistoryAt.current = -1;
    lastHistoryWrite.current = 0;
    clearDocumentSurface(contentHistoryKey, "content");
    if (blankDraft) {
      setBlankDraft(false);
      setBlankStep("choose");
      /* 空主档仍落在编辑这一面，下一次选好骨架可以直接进入现有编辑器。 */
      setDocViewState("edit");
      return;
    }
    setDocViewState("sheet");
    setStudioMode("preview");
  };

  /* 预览侧的结构化动作（例如岗位匹配后的重排）也必须写回当前文档类型。过去这里
     一律调用基础版写入函数：打开岗位稿或译稿时，虽然表面上文字变了，却绕过各自
     的并发保护与生成元数据。统一在这里按文档身份落盘，三类版本互不污染。 */
  const writeCurrentDocumentText = (text: string): boolean => {
    if (isTr && trLang && trDoc) {
      const editedAt = new Date().toISOString();
      const parsed = parseResumeWithSkeleton(text);
      return setResumeTranslation(trLang, {
        ...trDoc,
        text,
        at: editedAt,
        editedAt,
        editedNodeIds: editedResumeNodeIds(
          parsed,
          trDoc.generatedNodeHashes,
          trDoc.generatedSnapshotText ? parseResumeWithSkeleton(trDoc.generatedSnapshotText) : undefined,
        ),
      }, trDoc.sourceSetId ?? activeSourceSet?.id, { existingAt: trDoc.at });
    }
    if (curOpp && doc) {
      return setTailoredText(curOpp.id, text, doc.revision ?? 1, activeSourceSet?.id);
    }
    return activeSourceIdentity
      ? setResumeTextIfCurrent(activeSourceIdentity, text, "replace", resumeLanguage).ok
      : false;
  };

  /* 另一台设备或刷新后的首次云端拉取可能拿到比浏览器恢复稿更新的正式版本。
     旧实现只在组件初始化时比较一次时间，拉取完成后仍把旧恢复稿留在编辑器里；用户
     再点保存，就会把云端新版本反向覆盖。同步结束后再核一次，正式版本更新时立即以
     正式版本为准，并清掉过期缓存。 */
  useEffect(() => {
    if (!draft || !draftSavedAt || savingResume || syncStatus.state === "syncing") return;
    /* 当前标签页只要已经发生过一次本地编辑，云端拉取就只能更新工作区底稿，不能接管
       这份内存草稿。用户稍后保存时 syncLatest 会以用户版本号排队，把当前稿完整推送；
       用户取消时才主动放弃它。 */
    if (draftDirty.current) return;
    const formalAt = isTr && trLang
      ? getResumeTranslation(trLang, trDoc?.sourceSetId ?? activeSourceSet?.id)?.at
      : curOpp && doc
        ? getTailored(curOpp.id, getWorkspace(), activeSourceSet?.id)?.at
        : currentResumeUpdatedAt(getWorkspace());
    if (!formalAt || Date.parse(formalAt) < Date.parse(draftSavedAt)) return;
    const current = isTr && trLang
      ? getResumeTranslation(trLang, trDoc?.sourceSetId ?? activeSourceSet?.id)?.text ?? ""
      : curOpp && doc
        ? getTailored(curOpp.id, getWorkspace(), activeSourceSet?.id)?.text ?? ""
        : currentResumeArtifact(getWorkspace())?.text ?? "";
    const currentDraft = parseResumeWithSkeleton(current);
    clearResumeDraft(contentHistoryKey);
    draftDirty.current = false;
    setDraftChanged(false);
    setSaveFailed(false);
    setDraftSavedAt(null);
    setBlankDraft(false);
    setDraft(currentDraft);
    resetDraftHistory(currentDraft);
  }, [syncStatus.state, draftSavedAt, savingResume, isTr, trLang, trDoc?.sourceSetId, activeSourceSet?.id, contentHistoryKey, curOpp, doc]);

  /* 文档状态只回答一件事：当前屏幕上的内容究竟落在哪里。浏览器恢复稿不能用绿色
     对勾伪装成账号已保存；只有正式版本或已确认同步才使用完成态。 */
  const resumeSaveState = savingResume
    ? { tone: "syncing", label: t("ed_saving"), short: t("studio_draft_saving_short"), at: null }
    : saveFailed
      ? { tone: "error", label: t("studio_save_state_failed"), short: t("studio_save_state_retry"), at: draftSavedAt }
      : draft && draftChanged
        ? draftSavedAt
          ? { tone: "local", label: t("studio_save_state_local"), short: t("studio_draft_saved_short"), at: draftSavedAt }
          : { tone: "dirty", label: t("studio_save_state_unsaved"), short: t("studio_save_state_unsaved"), at: null }
        : syncStatus.state === "syncing"
          ? { tone: "syncing", label: t("studio_save_state_syncing"), short: t("sync_state_syncing"), at: null }
          : syncStatus.state === "error"
            ? { tone: "error", label: t("studio_save_state_retry"), short: t("studio_save_state_retry"), at: syncStatus.at ?? null }
            : { tone: "saved", label: t("studio_save_state_saved"), short: t("studio_save_state_saved"), at: syncStatus.at ?? null };

  const activateStudioMode = (next: ResumeStudioMode, deferContentInit = false) => {
    const changed = next !== studioMode;
    setStudioMode(next);
    if (changed) {
      /* 切换任务等同于 Office 切换功能面板：从任务起点进入，不继承上一屏的像素位置。
         外层真正的滚动容器属于 AppShell，右侧检查器还有自己的滚动条，两处都复位。 */
      requestAnimationFrame(() => {
        document.querySelector<HTMLElement>(".shell-surface")?.scrollTo({ top: 0, behavior: "auto" });
        document.querySelector<HTMLElement>(".studio-task-rail")?.scrollTo({ top: 0, behavior: "auto" });
      });
    }
    if (next === "content") {
      /* 从首页切换主档时，switchResumeSet 会先替换工作区正文；当前事件闭包里的
         myResume 仍是上一份，不能在同一拍调用 startEdit 把旧稿重新塞进编辑器。
         先进入内容页，下一次渲染再由正文 effect 按新 activeSet 初始化草稿。 */
      if (deferContentInit) {
        setDocViewState("edit");
        return;
      }
      if (currentDocumentText.trim() || readResumeDraft(contentHistoryKey, currentDocumentAt)) startEdit();
      else setBlankStep("choose");
      return;
    }
    setDocViewState("sheet");
  };

  /* ---- 诊断 ----
     客户端规则判断，不消耗 AI 次数；对着当前看的这份稿子 + （变体时）那条岗位判过的要求
     + 经历库。规则和「为什么这么做」见 lib/resume-check.ts。 */
  const [diagOpen, setDiagOpen] = useState(false);
  /* ---- 匹配度与按岗位重排 ----
     和诊断并列：都是「拿这份稿子对着那个岗位看」，一个查毛病、一个算契合并把
     最相关的几段提到前面。分数由规则算（见 lib/resume-fit），重排只搬顺序、
     一个字都不改写（见 lib/resume-reorder）。 */
  const [fitOpen, setFitOpen] = useState(false);
  /* 点结论里的「去改」：关掉面板、进编辑态、滚到那个模块并亮一下。
     计数器是为了同一个目标点第二次也能再跳一次（对象换了身份，编辑器那边才会重跑）。 */
  const [editFocus, setEditFocus] = useState<EditFocus | null>(null);
  const jumpN = useRef(0);
  const jumpTo = (target: string) => {
    setDiagOpen(false);
    setStudioMode("content");
    const next = parseResumeWithSkeleton(currentDocumentText);
    setDraft(next);
    setBlankDraft(false);
    resetDraftHistory(next);
    setDocView("edit");
    jumpN.current += 1;
    setEditFocus({ n: jumpN.current, target });
  };

  const clearCurrentTailored = () => {
    if (!curOpp || !window.confirm(t("studio_tailored_clear_confirm"))) return;
    clearTailored(curOpp.id, activeSourceSet?.id);
  };
  /* 点「统一为 2023.04」：当场把主档的时间写法改齐，并记一个版本——
     这是一次真改动，得能回头看改之前是什么样。 */
  const applyFix = (fix: DiagFix) => {
    if (fix.kind === "dates") {
      const next = unifyDates(parseResumeWithSkeleton(myResume), fix.to);
      setResumeText(serializeResume(next), "replace");
      setDiagOpen(false);
      toast(t("diag_dates_done", { to: fix.to }), { tone: "success" });
      return;
    }
    /* 繁体换简体走原文替换，不经过解析再序列化：要换的只是几个字，
       过一遍解析反而可能把别处的写法顺带规整掉。 */
    setResumeText(toHans(myResume, fix.chars), "replace");
    setDiagOpen(false);
    toast(t("diag_hant_done", { n: fix.chars.length }), { tone: "success" });
  };
  const diagItems = useMemo(() => {
    return diagnoseResume(sheetDoc, serializeResume(sheetDoc), {
      opp: isMaster || isTr ? null : curOpp,
      /* 只拿他自己的经历去对照。原来的判据是「机会是不是全都是示例」——
         意思是纯演示时让诊断有话可说。但他贴了自己的简历、还没建自己的机会时
         这个条件同样成立，于是诊断就开始建议他把示例人物的经历写进简历里，
         而那三段他根本没做过。经历库空着就不出这类条目，比拿示例凑诚实。 */
      stories: stories.filter((s) => !s.sample),
      t,
    });
  }, [sheetDoc, isMaster, isTr, curOpp, stories, opportunities, t]);

  /* ---- 整份互译 ----
     主档是中文就出英文版，反之出中文版。译文生成后独立保存。
     后续只有用户主动编辑或重新生成才会更新，不跟随基础版变化。 */
  /* 整份简历翻一遍是这一屏最慢的一件事。挂在活动层上：他多半会切去别处等，
     回来还看得见它在跑，也停得掉。原来进行态只是这里一个 useState，调用处连
     signal 都没传——切走就没了，请求还在后台跑到底。 */
  const trRun = useRun("translate-resume");
  const translating = trRun?.phase === "running";
  const translationErrorText = (e: unknown) => errText(e, t);
  const translationError = trRun?.phase === "failed" ? translationErrorText(trRun.error) : "";
  const [translationCandidate, setTranslationCandidate] = useState<TranslationCandidate | null>(null);
  const [translationConfirm, setTranslationConfirm] = useState<"en" | "zh" | null>(null);
  const trTarget: "en" | "zh" = detectLang(myResume) === "zh" ? "en" : "zh";
  const finishTranslation = (candidate: TranslationCandidate, preserveEdits = true) => {
    const existing = getResumeTranslation(candidate.to, candidate.source.id);
    const current = existing ? parseResumeWithSkeleton(existing.text) : null;
    const preservedIds = existing
      ? new Set(existing.editedNodeIds ?? editedResumeNodeIds(
          current!,
          existing.generatedNodeHashes,
          existing.generatedSnapshotText ? parseResumeWithSkeleton(existing.generatedSnapshotText) : undefined
        ))
      : new Set<string>();
    let finalDoc: ResumeDoc;
    try {
      finalDoc = existing && preserveEdits
        ? mergePreservingEditedNodes(
            current!,
            candidate.result.doc,
            preservedIds,
            existing.generatedSnapshotText ? parseResumeWithSkeleton(existing.generatedSnapshotText) : undefined
          )
        : candidate.result.doc;
    } catch (error) {
      /* 同名、同岗位、同期的重复经历没有可靠身份时，保留手改不能靠顺序猜。
         留在对比框里让用户明确选择整体替换，任何正文都不落盘。 */
      toast(translationErrorText(error), { tone: "error" });
      return false;
    }
    /* 用户已经亲自确认过英文姓名时，再生成只更新未手改节点，不得把“待确认姓名”
       重新挂回来。只有首次生成或姓名仍为空/含中文时才继续阻止交付。 */
    const nameWasConfirmed = !!existing
      && !existing.pendingReview?.includes("name")
      && !!finalDoc.name.trim()
      && !/[\u3400-\u9fff]/u.test(finalDoc.name);
    const pendingReview = candidate.result.pendingReview.filter((item) => !(item === "name" && nameWasConfirmed));
    const finalEditedIds = existing && preserveEdits
      ? editedResumeNodeIds(finalDoc, candidate.result.generatedNodeHashes, candidate.result.doc)
      : [];
    const now = new Date().toISOString();
    const previous = existing
      ? [{ text: existing.text, at: existing.at, kind: existing.editedAt ? "edited" as const : "generated" as const }, ...(existing.versions ?? [])].slice(0, 20)
      : [];
    const saved = setResumeTranslation(candidate.to, {
      id: existing?.id ?? crypto.randomUUID(),
      sourceSetId: candidate.source.id,
      sourceRevision: candidate.source.revision,
      text: serializeResume(finalDoc),
      at: now,
      src: candidate.sourceHash,
      generatedAt: now,
      pendingReview,
      generatedNodeHashes: candidate.result.generatedNodeHashes,
      editedNodeIds: finalEditedIds,
      versions: previous,
    }, candidate.source.id, {
      source: candidate.source,
      existingAt: candidate.existingAt,
      generatedText: serializeResume(candidate.result.doc),
    });
    if (!saved) {
      setTranslationCandidate(null);
      toast(t("tr_source_changed"), { tone: "error" });
      return false;
    }
    const savedDocument = getResumeTranslation(candidate.to, candidate.source.id);
    const nextSheetKey = resumeDocumentSheetKey(savedDocument?.id);
    if (!getWorkspace().sheetStyles?.[nextSheetKey]) {
      setStoreSheetStyle(nextSheetKey, defaultSheetStyleForLanguage(candidate.to));
    }
    clearResumeDraft(nextSheetKey);
    setDraft(null);
    draftHistory.current = [];
    draftHistoryAt.current = -1;
    setDraftChanged(false);
    draftDirty.current = false;
    if (savedDocument?.id) switchResumeSet(savedDocument.id);
    setVariant("tr-" + candidate.to);
    setViewingVer(null);
    setTranslationCandidate(null);
    setStudioMode("content");
    setDocViewState("edit");
    toast(t("tr_done"), { tone: "success" });
    return true;
  };
  const runTranslate = (to: "en" | "zh") => {
    if (!myResume.trim() || translating) return;
    const source = activeSourceIdentity;
    if (!source) return;
    const sourceText = myResume;
    const sourceHash = textHash(sourceText);
    const existingAt = getResumeTranslation(to, source.id)?.at ?? null;
    if (!getSession()) {
      toast(accessCopy.translate, {
        tone: "default",
        action: { label: t("auth_login_cta"), onClick: () => nav("/login") },
      });
      return;
    }
    openChatPanel(setAiOpen);
    startRun({
      key: "translate-resume",
      kind: "translate",
      title: t(to === "en" ? "tr_to_en" : "tr_to_zh"),
      steps: [t("run_tr_s1"), t("run_tr_s2"), t("run_tr_s3")],
      job: async (ctl) => {
        try {
          const result = await translateResume(sourceText, to, ctl.signal);
          ctl.step(1);
          /* translateResume 已完成节点、事实和格式校验；这一步单独列出来，让等待过程不再只有
             一颗无限转圈的按钮，也让失败时能看出停在生成还是校验。 */
          ctl.step(2);
          const candidate = { to, result, sourceHash, source, existingAt } satisfies TranslationCandidate;
          if (getResumeTranslation(to, source.id)) setTranslationCandidate(candidate);
          else if (!finishTranslation(candidate, false)) throw new Error("resume-source-changed");
          return t("tr_done");
        } catch (e) {
          const sourceChanged = e instanceof Error && e.message === "resume-source-changed";
          if (!ctl.signal.aborted && !sourceChanged) toast(translationErrorText(e), { tone: "error" });
          throw e;
        }
      },
    });
  };
  const requestTranslate = (to: "en" | "zh") => {
    if (!myResume.trim() || translating) return;
    setTranslationConfirm(to);
  };
  const translationConfirmDialog = translationConfirm ? (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && setTranslationConfirm(null)}
      title={t("tr_confirm_create_title", { language: t(translationConfirm === "en" ? "var_en" : "var_zh") })}
      body={t("tr_confirm_create_body", { language: t(translationConfirm === "en" ? "var_en" : "var_zh") })}
      confirmLabel={t("tr_confirm_create_action")}
      confirmVariant="primary"
      onConfirm={() => {
        const target = translationConfirm;
        setTranslationConfirm(null);
        runTranslate(target);
      }}
    />
  ) : null;


  /* ---- 版式档位与「压进一页」----
     2026.08.05 量了超级简历的编辑器：它工具栏上有字体、字号、行距、页边距四个
     可调项加一个「智能一页」，我们原来这五样全写死。中文简历一页装不装得下是硬
     指标——HR 常常只看第一页。

     2026.08.11：这几档原来只是组件里的 useState。调好字号行距、切一下页面回来
     全没了——不是少个功能，是丢数据。现在按版本存进工作区（键就是 variant），
     主档、译文、每份定制版本各一份：一份定制版本为了塞进一页把字号调小，不该把
     主档的字号也跟着改掉。 */
  const avatar = useAvatar();
  /* 版式与隐藏段落的存放键。主档有多份时按主档分开（masterSheetKey），否则就是
     variant 本身：两份主档各有自己的纸面，为「数据方向」调小的字号不该落到
     「产品方向」的稿子上。 */
  const sheetKey = resumeDocumentSheetKey(currentDocumentSet?.id ?? activeSourceSet?.id);
  /* 这一版不显示哪几段。按版本各存一份，键与 sheetStyles 一致 */
  const hidden = useHiddenEntries(sheetKey);
  const toggleHidden = (key: string) => setEntryHidden(sheetKey, key, !hidden.has(key));
  const hiddenSchoolTags = useHiddenSchoolTags(sheetKey);
  const toggleSchoolTags = (schoolId: string, hide: boolean) => setSchoolTagsHidden(sheetKey, schoolId, hide);
  const sheetStyles = useSheetStyles();
  const inferredResumeLanguage: ResumeLanguage = detectLang(serializeResume(sheetDoc));
  /* 历史快照的语言是快照自身事实。当前文档可能已切成中文；查看英文历史时字体、
     分页和导出仍必须按英文处理，回到最新版后才重新采用当前文档语言。 */
  const resumeLanguage: ResumeLanguage = viewedArtifact?.language
    ?? trLang
    ?? storedResumeLanguage
    ?? inferredResumeLanguage;
  const storedSheetStyle = sheetStyles[sheetKey]
    ?? (isTr && trLang ? sheetStyles[translationSheetKey(activeSourceSet?.id, trLang)] ?? sheetStyles[variant] : undefined)
    ?? (curOpp ? sheetStyles[curOpp.id] : undefined);
  /* 没有保存版式的英文稿从成熟英文默认开始；精确等于上一版自动默认的稿件迁移。
     任何一个字段被用户改过都会原样保留，不会被“新默认”追着覆盖。 */
  const sheetStyle = resumeLanguage === "en"
    ? resolveEnglishDefaultStyle(storedSheetStyle)
    : storedSheetStyle ?? SHEET_DEFAULT;
  const languageDefaultStyle = resumeLanguage === "en" ? ENGLISH_DEFAULT_STYLE : SHEET_DEFAULT;
  useEffect(() => {
    /* 旧工作区与外部导入没有语言字段：只在缺失时识别一次并落盘。之后界面语言变化、
       中英混排比例变化都不会偷偷切换字体库；空白新建则在用户选择语言时直接写入。 */
    if (isTr || sheetEmpty || storedResumeLanguage) return;
    setCurrentResumeLanguage(inferredResumeLanguage);
  }, [inferredResumeLanguage, isTr, sheetEmpty, storedResumeLanguage]);
  /* 版式和正文一样需要可逆。历史只活在当前编辑会话，真正的当前值仍只写工作区；
     因此撤销不会制造第二份数据源，刷新后仍以已同步的 sheetStyles 为准。 */
  const sheetStyleHistory = useRef<Record<string, { items: SheetStyle[]; at: number }>>({});
  const writeSheetStyle = (value: SheetStyle) => {
    setStoreSheetStyle(sheetKey, sameSheetStyle(value, languageDefaultStyle) ? null : value);
  };
  const currentSheetHistory = () => {
    let state = sheetStyleHistory.current[sheetKey];
    if (!state || !sameSheetStyle(state.items[state.at], sheetStyle)) {
      state = { items: [{ ...sheetStyle }], at: 0 };
      sheetStyleHistory.current[sheetKey] = state;
    }
    return state;
  };
  /* 写法保持 useState 的手感（支持传函数），落点是工作区，同时保留最近四十步。 */
  const setSheetStyle = (next: SheetStyle | ((s: SheetStyle) => SheetStyle)) => {
    const v = typeof next === "function" ? next(sheetStyle) : next;
    if (sameSheetStyle(v, sheetStyle)) return;
    const state = currentSheetHistory();
    const items = [...state.items.slice(0, state.at + 1), { ...v }].slice(-40);
    sheetStyleHistory.current[sheetKey] = { items, at: items.length - 1 };
    /* 下一次正文输入必须开一个新节点，不能跨过这次版式修改继续合并到 700ms 内
       的旧输入节点，否则全局撤销顺序会把“文字—版式—文字”误写成两步。 */
    lastHistoryWrite.current = 0;
    writeSheetStyle(v);
    recordDocumentChange(sheetKey, "style");
  };
  const undoSheetStyle = () => {
    const state = currentSheetHistory();
    if (state.at <= 0) return;
    state.at -= 1;
    writeSheetStyle(state.items[state.at]);
  };
  const redoSheetStyle = () => {
    const state = currentSheetHistory();
    if (state.at >= state.items.length - 1) return;
    state.at += 1;
    writeSheetStyle(state.items[state.at]);
  };
  const activeSheetHistory = sheetStyleHistory.current[sheetKey];
  const canUndoSheetStyle = !!activeSheetHistory && activeSheetHistory.at > 0;
  const canRedoSheetStyle = !!activeSheetHistory && activeSheetHistory.at < activeSheetHistory.items.length - 1;
  const canUndoDraft = sheetKey === contentHistoryKey && draftHistoryOwner.current === contentHistoryKey && draftHistoryAt.current > 0;
  const canRedoDraft = sheetKey === contentHistoryKey
    && draftHistoryOwner.current === contentHistoryKey
    && draftHistoryAt.current < draftHistory.current.length - 1;
  const activeDocumentHistory = documentHistory.current[sheetKey];
  const surfaceCanUndo = (surface: StudioHistorySurface) => surface === "content" ? canUndoDraft : canUndoSheetStyle;
  const surfaceCanRedo = (surface: StudioHistorySurface) => surface === "content" ? canRedoDraft : canRedoSheetStyle;
  const canUndoDocument = !!activeDocumentHistory?.undo.some(surfaceCanUndo);
  const canRedoDocument = !!activeDocumentHistory?.redo.some(surfaceCanRedo);
  const undoDocument = () => {
    const state = documentHistoryFor(sheetKey);
    while (state.undo.length) {
      const surface = state.undo.pop()!;
      if (!surfaceCanUndo(surface)) continue;
      if (surface === "content") undoDraft();
      else undoSheetStyle();
      state.redo.push(surface);
      setDocumentHistoryTick((value) => value + 1);
      return;
    }
    setDocumentHistoryTick((value) => value + 1);
  };
  const redoDocument = () => {
    const state = documentHistoryFor(sheetKey);
    while (state.redo.length) {
      const surface = state.redo.pop()!;
      if (!surfaceCanRedo(surface)) continue;
      if (surface === "content") redoDraft();
      else redoSheetStyle();
      state.undo.push(surface);
      setDocumentHistoryTick((value) => value + 1);
      return;
    }
    setDocumentHistoryTick((value) => value + 1);
  };

  /* 快捷键与页头按钮走同一份文档级调度。功能页只改变当前任务，不改变 Ctrl/Cmd+Z
     的含义；Cmd+S 仍只在存在正文草稿时触发明确保存。 */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key === "s" && draft) {
        event.preventDefault();
        if (!savingResume) void saveEdit();
        return;
      }
      if (key !== "z") return;
      event.preventDefault();
      if (event.shiftKey) redoDocument();
      else undoDocument();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [draft, savingResume, sheetKey, canUndoDocument, canRedoDocument]);
  const basePortfolioDoc = useMemo(() => parseResumeWithSkeleton(myResume), [myResume]);
  const portfolioItems = useMemo<StudioResumeItem[]>(() => {
    const documents = sets.filter((resumeSet) => !resumeSet.archivedAt);
    if (!documents.length && !myResume.trim()) return [];
    const truthStories = stories.filter((story) => !story.sample);
    const blockersFor = (candidate: ResumeDoc, opp: Opportunity | null = null) =>
      diagnoseResume(candidate, serializeResume(candidate), { opp, stories: truthStories, t }).filter(isDeliveryBlocker).length;
    const sources = documents.filter((resumeSet) => resumeSet.kind === "base" || resumeSet.kind === "custom");
    const bases = sources.length
      ? sources.map((resumeSet) => {
          const candidate = resumeSet.id === activeSourceSet?.id ? basePortfolioDoc : parseResumeWithSkeleton(resumeSet.text);
          return {
            id: `master:${resumeSet.id}`,
            setId: resumeSet.id,
            resumeFileId: resumeSet.resumeFileId ?? resumeSet.id,
            sourceSetId: resumeSet.id,
            title: resumeSet.name,
            meta: resumeSet.kind === "base"
              ? t("studio_home_base_note")
              : t("studio_home_updated", { at: fmtAt(resumeSet.at, lang) }),
            kind: resumeSet.kind === "base" ? "base" as const : "custom" as const,
            doc: candidate,
            style: sheetStyles[masterSheetKey(resumeSet.id)] ?? SHEET_DEFAULT,
            blockers: blockersFor(candidate),
            history: allVersions.filter((version) => version.setId === resumeSet.id).length,
          };
        })
      : [{
          id: "master",
          title: t("var_master"),
          meta: t("studio_home_base_note"),
          kind: "base" as const,
          doc: basePortfolioDoc,
          style: sheetStyles.master ?? SHEET_DEFAULT,
          blockers: blockersFor(basePortfolioDoc),
        }];
    const items: StudioResumeItem[] = [...bases];
    for (const resumeSet of documents.filter((item) => item.kind === "job")) {
      const target = opportunities.find((opportunity) => opportunity.id === resumeSet.opportunityId) ?? null;
      const source = sources.find((item) => item.id === resumeSet.sourceSetId);
      const tailored = resumeSet.opportunityId
        ? getTailored(resumeSet.opportunityId, getWorkspace(), resumeSet.sourceSetId)
        : undefined;
      const artifact = resolveResumeArtifact(getWorkspace(), { documentId: resumeSet.id });
      const next = parseResumeWithSkeleton(artifact?.text ?? resumeSet.text);
      items.push({
        id: `target:${resumeSet.id}`,
        setId: resumeSet.id,
        variantId: resumeSet.opportunityId,
        resumeFileId: resumeSet.resumeFileId ?? source?.resumeFileId ?? source?.id ?? resumeSet.id,
        sourceSetId: resumeSet.sourceSetId,
        title: target ? `${target.company} — ${target.role}` : resumeSet.name,
        meta: t("studio_home_updated", { at: fmtAt(resumeSet.at, lang) }),
        kind: "target",
        doc: next,
        style: sheetStyles[resumeDocumentSheetKey(resumeSet.id)]
          ?? (target ? sheetStyles[target.id] : undefined)
          ?? SHEET_DEFAULT,
        fit: target ? opportunityCurrentFit(target) ?? undefined : undefined,
        pending: tailored ? tailoredPending(tailored) : 0,
        blockers: blockersFor(next, target),
        history: allVersions.filter((version) => version.setId === resumeSet.id).length,
        stale: !!tailored?.src && !!source && tailored.src !== textHash(source.text),
        sample: target?.sample,
      });
    }
    for (const resumeSet of documents.filter((item) => item.kind === "translation")) {
      const target = resumeSet.translationLanguage ?? (resumeSet.language === "en" ? "en" : "zh");
      const source = sources.find((item) => item.id === resumeSet.sourceSetId);
      const artifact = resolveResumeArtifact(getWorkspace(), { documentId: resumeSet.id });
      const translatedText = artifact?.text ?? resumeSet.text;
      const translatedDoc = parseResume(translatedText);
      items.push({
        id: `translation:${resumeSet.id}`,
        setId: resumeSet.id,
        variantId: `tr-${target}`,
        resumeFileId: resumeSet.resumeFileId ?? source?.resumeFileId ?? source?.id ?? resumeSet.id,
        sourceSetId: resumeSet.sourceSetId,
        title: resumeSet.name || t(target === "en" ? "var_en" : "var_zh"),
        meta: t("studio_home_updated", { at: fmtAt(resumeSet.at, lang) }),
        kind: "translation",
        doc: translatedDoc,
        style: target === "en"
          ? resolveEnglishDefaultStyle(sheetStyles[resumeDocumentSheetKey(resumeSet.id)]
            ?? sheetStyles[translationSheetKey(resumeSet.sourceSetId, target)] ?? sheetStyles[`tr-${target}`])
          : sheetStyles[resumeDocumentSheetKey(resumeSet.id)]
            ?? sheetStyles[translationSheetKey(resumeSet.sourceSetId, target)] ?? sheetStyles[`tr-${target}`] ?? SHEET_DEFAULT,
        blockers: blockersFor(translatedDoc),
        history: allVersions.filter((version) => version.setId === resumeSet.id).length,
        stale: !!resumeSet.translation?.src && !!source && resumeSet.translation.src !== textHash(source.text),
      });
    }
    return items;
  }, [myResume, basePortfolioDoc, opportunities, sheetStyles, stories, activeSourceSet, sets, allVersions, t, lang]);
  /* 排版设置合并为一个稳定的面板。模板、内容与纸张是同一项任务的三个层级，
     不应在顶栏占三颗无文字图标，也不应让三个浮层分别记忆位置。 */
  const [styleTab, setStyleTab] = useState<StyleTab>(readStyleTab);
  const [fontPickerOpen, setFontPickerOpen] = useState(readStyleFontOpen);
  const [compactStyleOpen, setCompactStyleOpen] = useState(false);
  useEffect(() => {
    try {
      localStorage.setItem(STYLE_TAB_KEY, styleTab);
    } catch {
      /* 隐私模式不提供持久化时，当前会话里的 React 状态仍会保留。 */
    }
  }, [styleTab]);
  useEffect(() => {
    try {
      localStorage.setItem(STYLE_FONT_OPEN_KEY, fontPickerOpen ? "1" : "0");
    } catch {
      /* 同上 */
    }
  }, [fontPickerOpen]);
  /* 当前这一版和哪一套模板完全相同（都不同就是他自己调过的） */
  const curTpl = matchTemplate(sheetStyle);
  const curTemplate = TEMPLATES.find((template) => template.id === curTpl) ?? null;
  /* 模块标题的族和收边。旧工作区里存的是五档的 titleStyle，resolveTitle 负责换算；
     一旦他动了这两个下拉，旧值就被摘掉，不留两套并存。 */
  const title = resolveTitle(sheetStyle);
  const okEdges = TITLE_EDGES.filter((e) => titleComboOk(title.face, e));
  const firstOkEdge = (face: TitleFace): TitleEdge =>
    (TITLE_EDGES.find((e) => titleComboOk(face, e)) ?? "none") as TitleEdge;
  const setTitle = (face: TitleFace, edge: TitleEdge) =>
    setSheetStyle((s) => {
      const next: SheetStyle = { ...s, titleFace: face, titleEdge: edge };
      delete next.titleStyle;
      return next;
    });
  const [sheetH, setSheetH] = useState(0);
  const [pages, setPages] = useState(1);
  const [fitting, setFitting] = useState(false);
  /* 一页有多高，读的是当前纸张尺寸——A4 和 Letter 差 17.6mm，写死 A4 的话
     选了 Letter 之后工具条上报的页数会和纸上真的页数对不上。 */
  const pageH = paperPx(sheetStyle.paperSize).h;
  /* 超一页多少：正数就是溢出的毫米数。
     容差 2px：纸的最小高度正好是一页，量出来常常比一页高零点几个像素，
     直接 ceil 会报「2 页，超出 0 毫米」——数字自相矛盾，比不报还糟。 */
  const overflowMm = sheetH > pageH + 2 ? Math.round(((sheetH - pageH) / 96) * 25.4) : 0;
  const deliveryDiagItems = useMemo<DiagItem[]>(() => {
    const items = [...diagItems, ...diagnoseResumePagination(resumeLanguage, pages, t)];
    if (resumeLanguage === "en" && ((sheetStyle.size ?? SHEET_DEFAULT.size) < 9.5 || (sheetStyle.pad ?? SHEET_DEFAULT.pad) < 12.7)) {
      items.push({
        id: "h-en-readable",
        group: "hard",
        sev: "red",
        title: t("dg_en_readable"),
        detail: t("dg_en_readable_d"),
      });
    }
    if (trLang === "en" && trDoc?.pendingReview?.includes("name") && !items.some((item) => item.id === "h-en-name")) {
      items.push({
        id: "h-en-name-review",
        group: "hard",
        sev: "red",
        title: t("dg_en_name_review"),
        detail: t("dg_en_name_review_d"),
        target: "__basic",
      });
    }
    return items;
  }, [diagItems, resumeLanguage, pages, sheetStyle.size, sheetStyle.pad, trLang, trDoc, t]);

  /* 智能一页是双向的：超过一页时在可读底线之上收紧；一页但明显空时，在专业
     上限以内舒展。两条路径都逐档读取浏览器真实分栏结果，不用字符数猜页数。 */
  const fitOnePage = async () => {
    setFitting(true);
    const original = { ...sheetStyle };
    const flow = () =>
      [...document.querySelectorAll<HTMLElement>("#root .studio-doc-mine > .sheet-wrap .sheet.is-page .sheet-flow")]
        .find((el) => el.getBoundingClientRect().width > 0) ?? null;
    const measuredPages = () => {
      const el = flow();
      const flowPages = el && el.clientWidth > 0
        ? Math.max(1, Math.round(el.scrollWidth / el.clientWidth))
        : Number.POSITIVE_INFINITY;
      const renderedPages = document.querySelectorAll(
        "#root .studio-doc-mine > .sheet-wrap .sheet.is-page"
      ).length;
      const natural = document.querySelector<HTMLElement>(
        "#root .studio-doc-mine > .sheet-wrap .sheet.sheet-measure"
      );
      return { flowPages, renderedPages, naturalHeight: natural?.scrollHeight ?? 0 };
    };
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
    /* 字体、CSS 分栏和 ResizeObserver 会分三批落稳。只等两帧会偶尔读到组件刚
       更新样式、页数组还没回填的瞬间 1 页，随后界面又变回 2 页——这正是用户
       看到“提示成功但并没有真的压成一页”的根因。这里同时等字体与观察器，并且
       要求分栏数和真实渲染页数都为 1。 */
    const settle = async () => {
      await document.fonts?.ready;
      await new Promise((r) => window.setTimeout(r, 96));
      await frame();
      return measuredPages();
    };
    try {
      const initial = await settle();
      const initialRatio = initial.naturalHeight > 0 ? initial.naturalHeight / pageH : 1;
      if (initial.flowPages > 1 || initial.renderedPages > 1) {
        /* 超级简历公开说明里的做法是联动计算字号、行距和页边距，而不是按四个
           固定预设盲压。这里再把模块、条目与要点留白拆开：每轮分别试探七个轴的
           下一档，用浏览器真实分页挑“每一分可读性代价换来最多空间”的方向。

           这不是穷举模板或重排内容：用户选的字体、模板、模块顺序与条目结构始终
           不动。搜索也没有固定组合数上限；只要任一轴仍在安全范围内就继续组合，
           直到一页或所有可读底线都用尽。 */
        type Measurement = ReturnType<typeof measuredPages>;
        const isOnePage = (value: Measurement) => value.flowPages === 1 && value.renderedPages === 1;
        const candidateIsOnePage = (value: Measurement) => value.flowPages === 1;
        const pageCount = (value: Measurement) => value.flowPages;
        const settleCandidate = async () => {
          /* 搜索阶段只读分栏本身，一帧就能拿到新样式的 scrollWidth / 自然高度；若
             每个候选都等 ResizeObserver 再回填 React 页数，长简历会白白慢一倍。
             最终选中的组合仍走完整 settle，同时核对分栏数和真实渲染页数。 */
          await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
          return measuredPages();
        };
        let current = original;
        let currentMeasurement = initial;
        let fitted: SheetStyle | null = null;
        while (true) {
          const candidates = nextSheetFitCandidates(current, resumeLanguage);
          if (candidates.length === 0) break;
          let bestFit: { style: SheetStyle; measured: Measurement; cost: number } | null = null;
          let bestProgress: {
            style: SheetStyle;
            measured: Measurement;
            cost: number;
            efficiency: number;
          } | null = null;
          for (const candidate of candidates) {
            writeSheetStyle(candidate.style);
            const measured = await settleCandidate();
            if (candidateIsOnePage(measured)) {
              /* 同轮有多个方向都能进一页时，优先保留字号与页边距；代价相同时选
                 自然高度更高的，避免为了“成功”多压一截。 */
              if (
                !bestFit
                || candidate.cost < bestFit.cost
                || (candidate.cost === bestFit.cost && measured.naturalHeight > bestFit.measured.naturalHeight)
              ) {
                bestFit = { style: candidate.style, measured, cost: candidate.cost };
              }
              continue;
            }
            const reduced = currentMeasurement.naturalHeight - measured.naturalHeight;
            const efficiency = reduced / candidate.cost;
            const currentPages = pageCount(measured);
            const bestPages = bestProgress ? pageCount(bestProgress.measured) : Number.POSITIVE_INFINITY;
            if (
              currentPages < bestPages
              || (currentPages === bestPages && efficiency > (bestProgress?.efficiency ?? Number.NEGATIVE_INFINITY) + 0.01)
              || (
                currentPages === bestPages
                && Math.abs(efficiency - (bestProgress?.efficiency ?? 0)) <= 0.01
                && measured.naturalHeight < (bestProgress?.measured.naturalHeight ?? Number.POSITIVE_INFINITY)
              )
            ) {
              bestProgress = { style: candidate.style, measured, cost: candidate.cost, efficiency };
            }
          }
          if (bestFit) {
            writeSheetStyle(bestFit.style);
            const confirmed = await settle();
            if (isOnePage(confirmed)) fitted = bestFit.style;
            break;
          }
          if (!bestProgress) break;
          current = bestProgress.style;
          currentMeasurement = bestProgress.measured;
        }
        if (fitted) {
          setSheetStyle(fitted);
          const rhythm = Math.min(
            fitted.fitHeaderRhythm ?? fitted.fitRhythm ?? 1,
            fitted.fitSectionRhythm ?? fitted.fitRhythm ?? 1,
            fitted.fitEntryRhythm ?? fitted.fitRhythm ?? 1,
            fitted.fitBulletRhythm ?? fitted.fitRhythm ?? 1
          );
          const tight = fitted.size <= 9.5 || fitted.lh <= 1.22 || fitted.pad <= 12.7 || rhythm <= 0.76;
          toast(t(tight ? "sheet_fit_done_tight" : "sheet_fit_done"), { tone: "success" });
        } else {
          writeSheetStyle(original);
          await settle();
          toast(t("sheet_fit_unreadable"), {
            tone: "error",
            action: { label: t("sheet_fit_edit"), onClick: () => activateStudioMode("content") },
          });
        }
        return;
      }

      if (initialRatio >= SHEET_FILL_FLOOR) {
        toast(t("sheet_fit_balanced"), { tone: "success" });
        return;
      }

      let best: { style: SheetStyle; ratio: number; distance: number } | null = null;
      let current = original;
      let currentMeasurement = initial;
      while (true) {
        const candidates = nextSheetExpandCandidates(current, resumeLanguage);
        if (candidates.length === 0) break;
        let progress: { style: SheetStyle; measured: ReturnType<typeof measuredPages>; efficiency: number } | null = null;
        for (const candidate of candidates) {
          writeSheetStyle(candidate.style);
          await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
          const measured = measuredPages();
          if (measured.flowPages !== 1) continue;
          const ratio = measured.naturalHeight > 0 ? measured.naturalHeight / pageH : initialRatio;
          const distance = Math.abs(SHEET_FILL_TARGET - ratio);
          if (!best || distance < best.distance) best = { style: candidate.style, ratio, distance };
          const gained = measured.naturalHeight - currentMeasurement.naturalHeight;
          const efficiency = gained / candidate.cost;
          if (gained > 0.1 && (!progress || efficiency > progress.efficiency + 0.01)) {
            progress = { style: candidate.style, measured, efficiency };
          }
        }
        if (!progress || (best?.ratio ?? 0) >= SHEET_FILL_TARGET) break;
        current = progress.style;
        currentMeasurement = progress.measured;
      }
      if (best && best.ratio > initialRatio + 0.015) {
        writeSheetStyle(best.style);
        const confirmed = await settle();
        if (confirmed.flowPages !== 1 || confirmed.renderedPages !== 1) {
          writeSheetStyle(original);
          await settle();
          toast(t("sheet_fit_balanced"), { tone: "success" });
          return;
        }
        setSheetStyle(best.style);
        toast(t("sheet_fit_expanded"), { tone: "success" });
      } else {
        writeSheetStyle(original);
        await settle();
        toast(t("sheet_fit_balanced"), { tone: "success" });
      }
    } finally {
      setFitting(false);
    }
  };

  /* 系统打印保留为浏览器不支持本机字体访问时的独立导出入口。 */
  const printSheet = async (): Promise<void> => {
    if (!beginExport("Print")) return;
    setDocView("sheet");
    try {
      /* 等这一帧把稿子画出来再调打印，否则打印的是上一帧 */
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      window.print();
    } catch {
      toast(t("studio_export_failed", { kind: t("studio_export_print") }), {
        tone: "error",
        action: { label: t("retry"), onClick: () => void printSheet() },
      });
    } finally {
      endExport();
    }
  };

  const exportStem = `${sheetDoc.name || me.name || t("studio_title")}-${curOpp ? curOpp.company : isTr ? t(trLang === "en" ? "var_en" : "var_zh") : t("var_master")}`;
  const runPdfExport = async (
    target: ResumeDoc,
    filename = exportStem,
    useHidden: ReadonlySet<string> | undefined = hidden,
    targetLanguage: ResumeOutputLanguage = resumeLanguage
  ): Promise<void> => {
    if (!beginExport("PDF")) return;
    try {
      await prepareResumeFontAccess();
      const { downloadResumePdf } = await import("../lib/resume-pdf");
      const name = await downloadResumePdf({
        doc: target,
        style: sheetStyle,
        hidden: useHidden,
        hiddenSchoolTags,
        avatar,
        language: targetLanguage,
        watermark: resumeWatermarked,
      }, filename);
      toast(t("exported_file", { name }), { tone: "success" });
    } catch (error) {
      const fontAccess = error instanceof Error && (error instanceof ResumeFontAccessError || ("kind" in error && error.kind === "font-access"));
      toast(fontAccess ? t("studio_pdf_font_access") : t("studio_export_failed", { kind: "PDF" }), {
        tone: "error",
        action: { label: t("retry"), onClick: () => void runPdfExport(target, filename, useHidden, targetLanguage) },
      });
    } finally {
      endExport();
    }
  };
  const runWordExport = async (
    target: ResumeDoc,
    filename = exportStem,
    useHidden: ReadonlySet<string> | undefined = hidden,
    targetLanguage: ResumeOutputLanguage = resumeLanguage
  ): Promise<void> => {
    if (!beginExport("Word")) return;
    try {
      const { downloadResumeDocx } = await import("../lib/docx-export");
      const name = await downloadResumeDocx({
        doc: target,
        style: sheetStyle,
        hidden: useHidden,
        hiddenSchoolTags,
        avatar,
        language: targetLanguage,
        watermark: resumeWatermarked,
      }, filename);
      toast(t("exported_file", { name }), { tone: "success" });
    } catch {
      toast(t("studio_export_failed", { kind: "Word" }), {
        tone: "error",
        action: { label: t("retry"), onClick: () => void runWordExport(target, filename, useHidden, targetLanguage) },
      });
    } finally {
      endExport();
    }
  };
  /* 中英对照只对当前基础版提供。岗位稿、译稿和历史快照都有各自的不可变成品身份，
     若在这些页面拿“基础版最新版 + 译稿最新版”合并，会让一次交付混入另一份正文。 */
  const bilingualTranslation = !viewedArtifact
    && currentDocumentSet?.kind === "base"
    && currentDocumentSet.id === activeSourceSet?.id
    ? translations[detectLang(serializeResume(sheetDoc)) === "zh" ? "en" : "zh"]
    : undefined;
  const buildBilingualDoc = async () => {
    /* 用户主动导出时冻结两份独立文档；不要求生成后继续保持版本一致。 */
    const frozenSource = shareArtifact;
    const frozenTranslation = bilingualTranslation;
    if (!frozenTranslation || !frozenSource) return null;
    const { mergeBilingual } = await import("../lib/resume-merge");
    return mergeBilingual(
      parseResumeWithSkeleton(frozenSource.text),
      parseResume(frozenTranslation.text),
    );
  };
  const exportBilingualPdf = async () => {
    const target = await buildBilingualDoc();
    if (target) await runPdfExport(target, `${sheetDoc.name || me.name}-${t("studio_delivery_bilingual")}`, undefined, "mul");
  };
  const exportBilingualWord = async () => {
    const target = await buildBilingualDoc();
    if (target) await runWordExport(target, `${sheetDoc.name || me.name}-${t("studio_delivery_bilingual")}`, undefined, "mul");
  };

  /* 存成图片。PDF 是投递用的，PNG 是发出去看的——微信里发一张图对方不用下载就能读。
     一页一张，见 lib/sheet-png.ts。 */
  const exportPng = async (): Promise<void> => {
    if (!beginExport("PNG")) return;
    setDocView("sheet");
    try {
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const n = await downloadSheetPng(
        deliverySurfaceRef.current ?? document,
        `${me.name}-${curOpp ? curOpp.company : t("var_master")}`,
      );
      toast(t(n > 1 ? "png_saved_n" : "png_saved", { n }), { tone: "success" });
    } catch {
      toast(t("png_failed"), {
        tone: "error",
        action: { label: t("retry"), onClick: () => void exportPng() },
      });
    } finally {
      endExport();
    }
  };

  const deliveryActions: DeliveryActions = {
    pdf: () => void runPdfExport(sheetDoc),
    word: () => void runWordExport(sheetDoc),
    png: exportPng,
    markdown: () => void exportDoc(),
    share: () => setShareOpen(true),
    email: () => setMailOpen(true),
    print: () => void printSheet(),
    ...(bilingualTranslation
      ? {
          bilingualPdf: () => void exportBilingualPdf(),
          bilingualWord: () => void exportBilingualWord(),
        }
      : {}),
  };

  const decide = (id: string, accepted: boolean) => {
    if (doc && curOpp && id === "tsummary") {
      setTailoredDecision(curOpp.id, "summary", accepted, activeSourceSet?.id);
    } else if (doc && curOpp && id.startsWith("t")) {
      const index = Number(id.slice(1));
      setTailoredDecision(curOpp.id, doc.bullets[index]?.id ?? index, accepted, activeSourceSet?.id);
    }
    else setBulletDecision(id, accepted);
  };
  const accept = (id: string) => decide(id, true);
  const reject = (id: string) => decide(id, false);
  const pending = bullets.filter((b) => b.diff);
  const summaryPending = !!doc?.summary && doc.decisions.summary === undefined;
  const pendingCount = pending.length + (summaryPending ? 1 : 0);

  /* 改写：读那条机会已经判过的逐条要求，把简历往「补缺口、把命中说得更硬」的方向调。

     进行态挂在活动层上，不放组件里：这是一次几十秒的模型调用，他很可能中途切去看
     别的机会或者别的屏，回来时既要看得见它还在跑，也要能把它停掉。错误仍留在本地，
     因为那句话要显示在这颗按钮旁边（活动条上那行只说「失败了」，不够处置）。 */
  const activeTailorKey = curOpp && activeSourceSet ? tailorKey(curOpp.id, activeSourceSet.id) : null;
  const tailorRun = useRun(activeTailorKey);
  const tailoring = tailorRun?.phase === "running";
  const [tailorErr, setTailorErr] = useState("");
  const [tailorConfirm, setTailorConfirm] = useState(false);
  const runTailor = () => {
    if (!curOpp || tailoring) return;
    const source = activeSourceIdentity;
    if (!source) return;
    const sourceText = myResume;
    setTailorErr("");
    startTailor(curOpp, sourceText, t, {
      source,
      targetRevision: doc?.revision ?? null,
      openPanel: setAiOpen,
      onSuccess: (result) => toast(t("studio_tailored", { n: result.bullets.length }), { tone: "success" }),
      onError: (error) => setTailorErr(errText(error, t)),
    });
  };
  const requestTailor = () => {
    if (!curOpp || tailoring || !myResume.trim()) return;
    setTailorConfirm(true);
  };

  /* 右栏撤了：改写理由（why）直接进文档里的 diff 卡（见下），一处决策一处依据；
     待定条数进工具条。全采纳挂在改写入口旁。 */
  const acceptAll = () => {
    if (summaryPending) accept("tsummary");
    pending.forEach((b) => accept(b.id));
  };

  const versions = [5, 4, 3, 2, 1].map((n) => ({
    n,
    when: t(`ver${n}_when`),
    author: (n % 2 === 0 ? "ai" : "you") as "ai" | "you",
    summary: t(`ver${n}_sum`),
  }));

  const openStory = (id: string) => nav(`/app/stories?story=${id}`);
  /* 目标岗位的选择发生在「岗位适配」任务面；顶部版本菜单只负责切换。 */
  const createVariant = (opportunity: Opportunity) => {
    const targetDocument = sets.find((item) => item.kind === "job" && item.opportunityId === opportunity.id
      && item.sourceSetId === activeSourceSet?.id);
    if (targetDocument) {
      if (!switchResumeDocument(targetDocument.id)) return;
    } else if (activeSet?.kind === "translation" || activeSet?.kind === "job") {
      if (activeSourceSet && !switchResumeDocument(activeSourceSet.id)) return;
    }
    setVariant(opportunity.id);
    setViewingVer(null);
  };

  const mode: "live" | "master" | "snapshot" = isMaster
    ? "master"
    : viewingVer !== null && viewingVer !== CUR_VER
      ? "snapshot"
      : "live";
  const snap = mode === "snapshot" ? versionSnap(viewingVer as number, t) : null;
  const docSummary = snap ? snap.summary : t("sd_summary_body");

  /* 有 storyId 的是示例文档里那种「取材自哪条经历」，点了跳经历库；
     改写出来的条目标的是「冲着哪条岗位要求」，那不是一个可跳转的对象，用纯文本。 */
  const bulletSrc = (label: string, storyId: string) => {
    if (!label) return null;
    return (
      <span className="doc-bullet-src">
        {storyId ? (
          <SourceChip kind="story" label={label} confidence="high" onClick={() => openStory(storyId)} />
        ) : (
          <span className="doc-bullet-req" title={label}>
            {label}
          </span>
        )}
      </span>
    );
  };

  /* 导航角标表达“有多少项值得看”，不是“有多少项会锁死导出”。岗位缺口和表达建议
     仍应被看见，但只有文件本身无效的结构错误才由 isDeliveryBlocker 阻止交付。 */
  const deliveryIssues = deliveryDiagItems.length;
  const switchResumeDocument = (setId: string) => {
    if (setId === activeSet?.id) return true;
    /* 首页卡片和编辑器顶部菜单必须走同一条切换边界。旧菜单只替换了
       当前文档正文，却保留上一份的 draft 和联系方式输入副本。
       先保留当前恢复稿，再切到目标文档自己的编辑状态。 */
    if (draftChanged && draftDirty.current && draft && !persistDraft(draft)) return false;
    if (!draftDirty.current) clearResumeDraft(contentHistoryKey);
    switchResumeSet(setId);
    draftDirty.current = false;
    setDraftChanged(false);
    setSaveFailed(false);
    setDraftSavedAt(null);
    setBlankDraft(false);
    setDraft(null);
    draftHistory.current = [];
    draftHistoryAt.current = -1;
    draftHistoryOwner.current = masterSheetKey(setId);
    lastHistoryWrite.current = 0;
    return true;
  };
  const openStudioItem = (item: StudioResumeItem) => {
    const switchingDocument = !!item.setId && item.setId !== activeSet?.id;
    if (switchingDocument && item.setId) {
      if (!switchResumeDocument(item.setId)) return;
    }
    setVariant(item.kind === "base" || item.kind === "custom" ? "master" : item.variantId ?? item.id);
    setViewingVer(null);
    setRealVerId(null);
    if (item.kind === "base" || item.kind === "custom") activateStudioMode("content", switchingDocument);
    else if (item.kind === "target") activateStudioMode("fit");
    else {
      activateStudioMode("content");
      setDocViewState("edit");
    }
  };
  const chooseStudioTemplate = (template: (typeof TEMPLATES)[number]) => {
    if (activeSourceSet && activeSourceSet.id !== activeSet?.id && !switchResumeDocument(activeSourceSet.id)) return;
    setStoreSheetStyle(masterSheetKey(activeSourceSet?.id), sameSheetStyle(template.style, SHEET_DEFAULT) ? null : { ...template.style });
    setVariant("master");
    if (myResume.trim()) activateStudioMode("preview");
    else {
      setBlankStep("setup");
      setStudioMode("content");
      setDocViewState("edit");
    }
  };

  if (studioMode === "overview") {
    return (
      <>
        <ResumeStudioHome
          items={portfolioItems}
          previewDoc={myResume.trim() ? basePortfolioDoc : templatePreviewDoc(lang)}
          avatar={avatar}
          onOpen={openStudioItem}
          onImport={importResume}
          onBlank={() => {
          /* 已有简历时「从空白开始」必须是另一份独立简历；
             首次使用则直接编辑当前空底稿，避免平白制造一份空副本。 */
            if (myResume.trim() && !addResume("blank")) return;
            setVariant("master");
            setBlankStep("setup");
            setStudioMode("content");
            setDocViewState("edit");
          }}
          onCopy={() => {
            if (!myResume.trim() || !addResume("copy")) return;
            setStudioMode("content");
            setDocViewState("edit");
          }}
          onRename={(id) => {
            const resumeSet = activeSets.find((item) => item.id === id);
            if (resumeSet) setRenameSet(resumeSet);
          }}
          onDelete={(id) => {
            const resumeSet = activeSets.find((item) => item.id === id);
            if (resumeSet) setDelSet(resumeSet);
          }}
          onArchive={(id) => {
            const resumeSet = activeSets.find((item) => item.id === id);
            if (!resumeSet || !archiveResumeSet(id)) return;
            toast(t("set_archived", { name: resumeSet.name }), { tone: "success" });
            setRealVerId(null);
          }}
          archivedSets={archivedSets}
          onRestoreArchived={(id) => {
            const resumeSet = archivedSets.find((item) => item.id === id);
            if (!resumeSet || !restoreResumeSet(id)) return;
            toast(t("set_restored", { name: resumeSet.name }), { tone: "success" });
          }}
          canDelete={(item) => item.kind === "custom"
            || activeSets.filter((candidate) => candidate.kind === "base").length > 1}
          onTarget={(sourceSetId) => {
            const source = sourceSetId ? sets.find((item) => item.id === sourceSetId) : activeSourceSet;
            if (source && source.id !== activeSet?.id && !switchResumeDocument(source.id)) return;
            setVariant("master");
            setStudioMode("fit");
            setDocViewState("sheet");
          }}
          onTemplate={chooseStudioTemplate}
          translationTarget={trTarget}
          translationBusy={translating}
          onCreateTranslation={(target, sourceSetId) => {
            const source = sourceSetId ? sets.find((item) => item.id === sourceSetId) : activeSourceSet;
            if (source && source.id !== activeSet?.id && !switchResumeDocument(source.id)) return;
            requestTranslate(target);
          }}
        />
        {renameSet && (
          <RenameResumeDialog
            resumeSet={renameSet}
            onClose={() => setRenameSet(null)}
            onDone={(name) => {
              setRenameSet(null);
              toast(t("set_renamed", { name }), { tone: "success" });
            }}
          />
        )}
        {delSet && (
          <ConfirmDialog
            open
            onOpenChange={(open) => !open && setDelSet(null)}
            title={t("set_del_title", { name: delSet.name })}
            body={t("set_del_body")}
            confirmLabel={t("set_del")}
            onConfirm={() => {
              deleteResumeSet(delSet.id);
              toast(t("set_deleted", { name: delSet.name }), { tone: "success" });
              setDelSet(null);
              setRealVerId(null);
            }}
          />
        )}
        {translationConfirmDialog}
      </>
    );
  }

  /* 四步是工作室的一级流程，应当进入全局顶栏的中央槽位，而不是在页面里
     再造一层导航。Portal 让语义与视觉容器保持一致；若外壳尚未挂载，页面仍可
     正常渲染，不会因为找不到宿主而中断。 */
  const topbarHost = typeof document === "undefined" ? null : document.querySelector<HTMLElement>(".topbar");

  return (
    <>
      {topbarHost &&
        createPortal(
          <ResumeModeNav value={studioMode} onChange={activateStudioMode} issueCount={deliveryIssues} />,
          topbarHost
        )}
      <div
        className={`page studio studio-next studio-mode-${studioMode}`}
        data-studio-mode={studioMode}
      >
      {/* One toolbar row: document context and save state stay together on the left;
          version history and the current-mode actions stay secondary on the right. */}
      <div className="page-head">
        <div className="page-head-l">
          {fromRoom ? (
            <Button
              className="studio-context-back"
              variant="ghost"
              size="sm"
              icon={<ArrowLeft size={14} />}
              aria-label={t("studio_back_opportunity")}
              onClick={() => nav(`/app/opportunity/${fromRoom}?tab=materials`)}
            >
              {t("studio_back_opportunity")}
            </Button>
          ) : (
            <button className="studio-home-back" type="button" onClick={() => setStudioMode("overview")} aria-label={t("studio_back_home")}>
              <ArrowLeft size={15} />
              <span>{t("studio_home")}</span>
            </button>
          )}
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button className="studio-switch" type="button">
                {isMaster ? (
                  <FileText size={15} />
                ) : isTr ? (
                  <Languages size={15} />
                ) : curOpp ? (
                  <Mark
                    short={curOpp.companyShort}
                    hue={curOpp.markHue}
                    company={curOpp.company}
                    url={curOpp.url}
                    size={COMPANY_MARK_SIZE.micro}
                  />
                ) : null}
                <span className="studio-switch-l">
                  {/* 有多份主档时按名称显示：工具条上只写「主档」的话，他分不出
                      现在摊在屏幕上的是哪个方向的稿子。 */}
                  {isMaster
                    ? activeSourceSet?.name ?? t("var_master")
                    : isTr
                      ? t(trLang === "en" ? "var_en" : "var_zh")
                      : cur.company}
                </span>
                {/* 裸数字谁也猜不出是什么——写明「匹配 92」 */}
                {!isMaster && !isTr && cur.fit !== null && (
                  <span className="studio-switch-fit">
                    {t("col_fit")} <span className="num tnum">{cur.fit}</span>
                  </span>
                )}
                <ChevronDown size={14} className="studio-switch-chev" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="menu studio-switch-menu" align="start" sideOffset={8}>
                {/* 这个菜单只回答「现在看哪一版」：主档、译文和岗位版本。
                    新建、导入、空白开始和复制现有简历统一收口到「全部简历」。 */}
                {!activeSets.length ? (
                  <DropdownMenu.Item
                    className="menu-item vs-item"
                    onSelect={() => {
                      setVariant("master");
                      setViewingVer(null);
                    }}
                  >
                    <span className="menu-item-check">{isMaster && <Check size={14} />}</span>
                    <FileText size={15} />
                    <span className="grow vs-text">
                      <span className="vs-name">{t("var_master")}</span>
                      <span className="vs-note faint">{t("var_source_note")}</span>
                    </span>
                  </DropdownMenu.Item>
                ) : (
                  <>
                    <div className="menu-label">{t("set_group")}</div>
                    {activeSets.map((ms) => (
                      <DropdownMenu.Item
                        key={ms.id}
                        className="menu-item vs-item"
                        onSelect={() => {
                          if (ms.id !== activeSet?.id && !switchResumeDocument(ms.id)) return;
                          setVariant("master");
                          setViewingVer(null);
                          /* 换了一份主档，正在看的历史快照属于上一份，一并退出 */
                          setRealVerId(null);
                          if (ms.id !== activeSet?.id) toast(t("set_switched", { name: ms.name }), { tone: "success" });
                        }}
                      >
                        <span className="menu-item-check">
                          {isMaster && activeSet?.id === ms.id && <Check size={14} />}
                        </span>
                        <FileText size={15} />
                        <span className="grow vs-text">
                          <span className="vs-name truncate">{ms.name}</span>
                          <span className="vs-note faint">{fmtAt(ms.at, lang)}</span>
                        </span>
                      </DropdownMenu.Item>
                    ))}
                  </>
                )}
                {/* 译文版本挂在主档下面：它们是同一份材料的另一种语言 */}
                {(["en", "zh"] as const)
                  .filter((l) => translations[l])
                  .map((l) => (
                    <DropdownMenu.Item
                      key={l}
                      className="menu-item vs-item"
                      onSelect={() => {
                        const documentId = translations[l]!.id;
                        if (documentId && documentId !== activeSet?.id && !switchResumeDocument(documentId)) return;
                        setVariant("tr-" + l);
                        setViewingVer(null);
                      }}
                    >
                      <span className="menu-item-check">{variant === "tr-" + l && <Check size={14} />}</span>
                      <Languages size={15} />
                      <span className="grow vs-text">
                        <span className="vs-name">{t(l === "en" ? "var_en" : "var_zh")}</span>
                        <span className="vs-note faint">
                          {fmtAt(translations[l]!.at, lang)}
                        </span>
                      </span>
                    </DropdownMenu.Item>
                  ))}
                {!!myResume.trim() && !translations[trTarget] && (
                  <DropdownMenu.Item
                    className="menu-item vs-item vs-create-language"
                    disabled={translating}
                    onSelect={() => requestTranslate(trTarget)}
                  >
                    <span className="menu-item-check" />
                    {translating ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}
                    <span className="grow vs-text">
                      <span className="vs-name">{t(trTarget === "en" ? "tr_create_en" : "tr_create_zh")}</span>
                      <span className="vs-note faint">{t("tr_create_note")}</span>
                    </span>
                  </DropdownMenu.Item>
                )}
                <div className="menu-label">{t("var_variants")}</div>
                {variants.map((v) => (
                  <DropdownMenu.Item
                    key={v.id}
                    className="menu-item vs-item"
                    onSelect={() => {
                      const document = sets.find((item) => item.kind === "job" && item.opportunityId === v.id
                        && item.sourceSetId === activeSourceSet?.id);
                      if (document) {
                        if (document.id !== activeSet?.id && !switchResumeDocument(document.id)) return;
                      } else if ((activeSet?.kind === "translation" || activeSet?.kind === "job") && activeSourceSet) {
                        if (!switchResumeDocument(activeSourceSet.id)) return;
                      }
                      setVariant(v.id);
                      setViewingVer(null);
                    }}
                  >
                    <span className="menu-item-check">{variant === v.id && <Check size={14} />}</span>
                    <Mark
                      short={v.companyShort}
                      hue={v.markHue}
                      company={v.company}
                      url={v.url}
                      size={COMPANY_MARK_SIZE.card}
                    />
                    <span className="grow vs-text">
                      {/* 示例机会得标出来。Variant 上早就有 sample 字段，渲染处一次
                          都没用到——全站另外七处机会列表都写着 SampleTag，只有这里
                          漏了，示例机会在这个下拉里跟他自己建的长得一模一样，
                          连「匹配 92」都照旧摆着。 */}
                      <span className="vs-name">
                        {v.label}
                        {v.sample && <SampleTag />}
                      </span>
                      <span className="vs-note faint truncate" title={v.role}>{v.role}</span>
                    </span>
                    {v.fit !== null && (
                      <span className="vs-fit num" title={t("tool_opp_full_fit", { fit: v.fit })}>{v.fit}</span>
                    )}
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          {/* 文档级快速访问操作：固定跟在文档身份后面，不属于“内容”或“版式”面板。
              切换内容、岗位适配、预览、交付时 DOM 位置不变，按钮按当前文档最近一次
              正文或版式修改执行；这才是 Office 式常驻撤销，而不是把图标散落在面板里。 */}
          <HistoryControls
            onUndo={undoDocument}
            onRedo={redoDocument}
            canUndo={canUndoDocument}
            canRedo={canRedoDocument}
            busy={savingResume || fitting}
          />
          {studioMode === "content" && docView === "edit" && draft && (savingResume || draftChanged || saveFailed) ? (
            <button
              type="button"
              className={`studio-save-control is-${resumeSaveState.tone}`}
              onClick={saveEdit}
              disabled={savingResume}
              aria-live="polite"
            >
              {savingResume ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
              <span>{savingResume ? t("ed_saving") : saveFailed ? t("studio_save_state_retry") : t("save")}</span>
            </button>
          ) : (
            <span
              className={`studio-autosave is-${resumeSaveState.tone}`}
              role="status"
              aria-live="polite"
              title={resumeSaveState.at ? fmtAt(resumeSaveState.at, lang) : resumeSaveState.label}
            >
              {resumeSaveState.tone === "syncing" ? (
                <Loader2 size={14} className="spin" />
              ) : resumeSaveState.tone === "error" ? (
                <CircleAlert size={14} />
              ) : resumeSaveState.tone === "local" || resumeSaveState.tone === "dirty" ? (
                <Clock size={14} />
              ) : (
                <Check size={14} />
              )}
              <span className="studio-autosave-long">{resumeSaveState.label}</span>
              <span className="studio-autosave-short" aria-hidden="true">{resumeSaveState.short}</span>
            </span>
          )}
        </div>

        <div className="page-head-r">
          {/* 版本入口分三种真实情形：
              主档有真历史 → 真版本菜单（快照全文可看可恢复）；
              真改写稿 → 只标注改写时间（那份稿的历史就是它自己）；
              示例文档 → 保留示例的 v1–v5 演示（示例世界的道具，带示例标记）。 */}
          {(isMaster || isTr) && realVersions.length > 0 && (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button className="verhist-trigger" type="button" aria-label={t("ver_history")}>
                  <History size={14} />
                  <span className="verhist-label">{t("ver_history")}</span>
                  <span className="verhist-meta">{realVer ? fmtAt(realVer.at, lang) : t("ver_current")}</span>
                  <ChevronDown size={13} />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content className="menu verhist-menu" align="end" sideOffset={8}>
                  <div className="menu-label">{t("ver_history")}</div>
                  <DropdownMenu.Item className="menu-item vh-item" onSelect={() => setRealVerId(null)}>
                    <span className="menu-item-check">{!realVer && <Check size={14} />}</span>
                    <span className="grow vh-text">
                      <span className="vh-top">
                        <span className="vh-when">{t("ver_current")}</span>
                      </span>
                    </span>
                  </DropdownMenu.Item>
                  {realVersions.map((v) => (
                    <DropdownMenu.Item
                      key={v.id}
                      className="menu-item vh-item"
                      onSelect={() => setRealVerId(v.id)}
                    >
                      <span className="menu-item-check">{realVerId === v.id && <Check size={14} />}</span>
                      <span className="grow vh-text">
                        <span className="vh-top">
                          <span className={`vh-by vh-by-${v.kind === "import" || v.kind === "create" ? "you" : "ai"}`}>
                            {t("ver_kind_" + v.kind)}
                          </span>
                          <span className="vh-when faint">{fmtAt(v.at, lang)}</span>
                        </span>
                        <span className="vh-sum faint truncate">{v.text.trim().split("\n")[0].slice(0, 42)}</span>
                      </span>
                    </DropdownMenu.Item>
                  ))}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          )}
          {!isMaster && !isTr && isReal && (doc?.versions?.length ? (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button className="verhist-trigger" type="button" aria-label={t("ver_history")}>
                  <History size={14} />
                  <span className="verhist-label">{t("ver_history")}</span>
                  <span className="verhist-meta">{jobVer ? fmtAt(jobVer.at, lang) : t("ver_current")}</span>
                  <ChevronDown size={13} />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content className="menu verhist-menu" align="end" sideOffset={8}>
                  <div className="menu-label">{t("ver_history")}</div>
                  <DropdownMenu.Item className="menu-item vh-item" onSelect={() => setJobVerId(null)}>
                    <span className="menu-item-check">{!jobVer && <Check size={14} />}</span>
                    <span className="grow vh-text"><span className="vh-top"><span className="vh-when">{t("ver_current")}</span></span></span>
                  </DropdownMenu.Item>
                  {doc.versions.map((version) => (
                    <DropdownMenu.Item
                      key={version.id ?? `${version.at}:${version.text.length}`}
                      className="menu-item vh-item"
                      onSelect={() => {
                        if (version.id) setJobVerId(version.id);
                      }}
                    >
                      <span className="menu-item-check">{jobVerId === version.id && <Check size={14} />}</span>
                      <span className="grow vh-text">
                        <span className="vh-top">
                          <span className={`vh-by vh-by-${version.kind === "generated" ? "ai" : "you"}`}>{t(`ver_kind_${version.kind}`)}</span>
                          <span className="vh-when faint">{fmtAt(version.at, lang)}</span>
                        </span>
                        <span className="vh-sum faint truncate">{version.text.trim().split("\n")[0].slice(0, 42)}</span>
                      </span>
                    </DropdownMenu.Item>
                  ))}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          ) : (
            <span className="verhist-trigger is-static" title={t("ver_history")}>
              <History size={14} />
              <span className="verhist-meta">{t("tailored_at_short", { d: fmtAt(doc!.at, lang) })}</span>
            </span>
          ))}
          {!isMaster && !isTr && !isReal && (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button className="verhist-trigger" type="button" aria-label={t("ver_history")}>
                  <History size={14} />
                  <span className="verhist-label">{t("ver_history")}</span>
                  <span className="verhist-meta num">v{viewingVer ?? CUR_VER}</span>
                  <ChevronDown size={13} />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content className="menu verhist-menu" align="end" sideOffset={8}>
                  {/* 这五条是词条里的常量（ver1_sum…ver5_sum），跟他的简历、跟他选中的
                      公司都没有关系，其中一条还点名了另一家公司。它们是示例世界的道具，
                      只在这一屏显示示例文档时出现——那就得像别处一样明说是示例，否则
                      读起来就是「我这份稿子的编辑历史」。真历史走上面 isMaster 那一支。 */}
                  <div className="menu-label verhist-label">
                    {t("ver_history")} <SampleTag />
                  </div>
                  {versions.map((v) => {
                    const active = (viewingVer ?? CUR_VER) === v.n;
                    return (
                      <DropdownMenu.Item
                        key={v.n}
                        className="menu-item vh-item"
                        onSelect={() => setViewingVer(v.n === CUR_VER ? null : v.n)}
                      >
                        <span className="menu-item-check">{active && <Check size={14} />}</span>
                        <span className="grow vh-text">
                          <span className="vh-top">
                            <span className="vh-n num">v{v.n}</span>
                            <span className={`vh-by vh-by-${v.author}`}>
                              {v.author === "ai" ? t("ver_by_ai") : t("ver_by_you")}
                            </span>
                            <span className="vh-when faint">{v.when}</span>
                          </span>
                          <span className="vh-sum faint">{v.summary}</span>
                        </span>
                      </DropdownMenu.Item>
                    );
                  })}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          )}
          {/* 版式那一整个下拉挪到工具条右端去了，和导出挨着——面板从那儿往下开，
              盖住的是纸的右侧边缘，不是正中间。见下面的 sheet-tools。 */}
          {/* 页数如实说，一页装不下就说超了几毫米。这条是状态不是设置，
              所以留在工具条上直接可见，不收进下拉——收进去他就不知道超页了。 */}
          {compactToolbar && !sheetEmpty && (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  className="studio-document-more"
                  type="button"
                  aria-label={t("studio_document_more")}
                  title={t("studio_document_more")}
                >
                  <MoreHorizontal size={16} />
                  <span className={pages > 1 ? "is-over" : ""}>{t("sheet_n_pages", { n: pages })}</span>
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  className="menu studio-document-menu"
                  align="end"
                  sideOffset={8}
                  onCloseAutoFocus={(event) => event.preventDefault()}
                >
                  {mobileViewport && (
                    <>
                      <DropdownMenu.Item className="menu-item" disabled={!canUndoDocument || savingResume || fitting} onSelect={undoDocument}>
                        <Undo2 size={15} />
                        <span>{t("undo")}</span>
                      </DropdownMenu.Item>
                      <DropdownMenu.Item className="menu-item" disabled={!canRedoDocument || savingResume || fitting} onSelect={redoDocument}>
                        <Redo2 size={15} />
                        <span>{t("redo")}</span>
                      </DropdownMenu.Item>
                    </>
                  )}
                  <DropdownMenu.Item
                    className="menu-item"
                    onSelect={() => window.setTimeout(() => setCompactStyleOpen(true), 0)}
                  >
                    <SlidersHorizontal size={15} />
                    <span>{t("sheet_style")}</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item className="menu-item" onSelect={() => activateStudioMode("preview")}>
                    <FileText size={15} />
                    <span>{pages > 1 ? t("sheet_over_short", { n: pages, mm: overflowMm }) : t("sheet_n_pages", { n: pages })}</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    className="menu-item"
                    disabled={sheetEmpty || fitting}
                    onSelect={() => window.setTimeout(() => void fitOnePage(), 0)}
                  >
                    {fitting ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}
                    <span>{t(fitting ? "sheet_fitting" : "sheet_fit")}</span>
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          )}
          {!sheetEmpty && studioMode === "preview" ? (
            <button
              className={`sheet-pages studio-fit-page-action ${pages > 1 ? "is-over" : "is-one"}`}
              type="button"
              onClick={() => void fitOnePage()}
              disabled={fitting}
              title={pages > 1 ? t("sheet_over", { n: pages, mm: overflowMm }) : t("sheet_fit_hint")}
            >
              {fitting ? <Loader2 size={14} className="spin" /> : pages > 1 ? <CircleAlert size={14} /> : <Sparkles size={14} />}
              <span>{pages > 1 ? t("sheet_over_short", { n: pages, mm: overflowMm }) : t("sheet_n_pages", { n: pages })}</span>
              <strong>{t(fitting ? "sheet_fitting" : "sheet_fit")}</strong>
            </button>
          ) : !sheetEmpty ? (
            <button
              type="button"
              className={`sheet-pages ${pages > 1 ? "is-over" : ""}`}
              title={pages > 1 ? t("sheet_over", { n: pages, mm: overflowMm }) : t("sheet_one_page")}
              onClick={() => studioMode !== "preview" && activateStudioMode("preview")}
            >
              {pages > 1 ? t("sheet_over_short", { n: pages, mm: overflowMm }) : t("sheet_n_pages", { n: pages })}
            </button>
          ) : null}
          {/* “压缩为一页”只在右侧预览任务面出现一次。页头保留真实页数即可；
              同一个动作上下各放一颗是屏幕出现第三排的主要原因。 */}
          {/* 视图开关：编辑是默认那一面（左边整张纸、右边表单），排版稿和原文随时切得回来。
              原来它在屏内的标题层右边，和标题层一起挪上来了。 */}
          {studioMode === "content" && docView === "edit" && draft ? (
              <>
                {(draftChanged || saveFailed) && (
                  <button
                    className="inbox-plain studio-cancel-edit"
                    type="button"
                    onClick={cancelEdit}
                    disabled={savingResume}
                  >
                    {t("cancel")}
                  </button>
                )}
              </>
            ) : null}
          {/* 诊断：客户端规则判断，不消耗 AI 次数；对着当前看的这份稿。选中岗位变体时
              还会对照那条岗位判过的要求查缺口——这一组它家给不了。
              放页头：主档、译文、岗位变体共用这一个入口。 */}
          {wide && studioMode === "deliver" && !sheetEmpty && (
            <Button size="md" variant="secondary" icon={<ScanSearch size={15} />} onClick={() => setDiagOpen(true)}>
              {t("diag_btn")}
            </Button>
          )}
          {wide && studioMode === "deliver" && !sheetEmpty && (
            <ResumeExportMenu
              busy={exportBusy}
              blocked={deliveryDiagItems.some(isDeliveryBlocker)}
              actions={deliveryActions}
            />
          )}
          {/* 匹配度与按岗位重排。挨着诊断放：两件事都是「拿这份稿子对着那个岗位看」，
              一个查毛病、一个算契合并把最相关的几段提到前面。
              没选岗位时不摆这一颗——面板里只会写一句「先选一个岗位」，
              摆一颗点开只得到一句话的按钮不如不摆。 */}
          {wide && studioMode === "fit" && !sheetEmpty && !!curOpp && (
            <Button size="md" variant="secondary" icon={<Gauge size={15} />} onClick={() => setFitOpen(true)}>
              {t("rfit_menu")}
            </Button>
          )}
          {/* 排版入口只有一个。面板内再按模板、版式、纸张分层；固定在视口内并由面板
              自己滚动，调滑块或向下浏览简历时不会把控件一起滚走。 */}
          {!sheetEmpty && (
            <div className={`sheet-tools ${compactToolbar ? "is-compact-owned" : ""}`}>
              {/* 一、模板画廊。挑一套等于一次把这十几档全设好，之后每一档仍然能单独再调——
                  模板是起点，不是锁。缩略图不是图片，是同一套取值画出来的几根线。 */}
              <StyleMenu
                label={t("sheet_style")}
                activeTab={styleTab}
                onTabChange={setStyleTab}
                asSheet={mobileToolbar}
                asDock={dockedStyle}
                dockHost={typeof document === "undefined" ? null : document.querySelector<HTMLElement>(".studio-style-dock-host")}
                open={compactStyleOpen}
                onOpenChange={setCompactStyleOpen}
                hideTrigger={compactToolbar}
                showTabs={studioMode !== "deliver"}
                mobilePreview={
                  <div className="sheet-menu-preview-strip" aria-hidden="true">
                    <div className="sheet-menu-preview-page">
                      <ResumeSheet
                        doc={sheetDoc}
                        style={sheetStyle}
                        language={resumeLanguage}
                        avatar={avatar}
                        hiddenSchoolTags={hiddenSchoolTags}
                        scale={0.07}
                        fixedPages={1}
                        interactiveLinks={false}
                      />
                    </div>
                    <div className="sheet-menu-preview-copy">
                      <span>{t("sheet_live_preview")}</span>
                      <strong>{curTemplate ? (lang === "zh" ? curTemplate.zh : curTemplate.en) : t("sheet_custom")}</strong>
                      <small>{t("sheet_n_pages", { n: pages })} · {t("sheet_size_" + (sheetStyle.paperSize ?? "a4"))}</small>
                    </div>
                  </div>
                }
              >
              {studioMode === "deliver" ? (
                <div className="sheet-style-summary">
                  <div>
                    <span>{t("sheet_tpl")}</span>
                    <strong>{curTemplate ? (lang === "zh" ? curTemplate.zh : curTemplate.en) : t("sheet_custom")}</strong>
                  </div>
                  <div>
                    <span>{t("sheet_paper")}</span>
                    <strong>{t("sheet_size_" + (sheetStyle.paperSize ?? "a4"))}</strong>
                  </div>
                  <div>
                    <span>{t("sheet_font")}</span>
                    <strong>{t(resumeFontDefinition(sheetStyle.font, resumeLanguage).labelKey)}</strong>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => {
                    setCompactStyleOpen(false);
                    activateStudioMode("preview");
                  }}>
                    {t("sheet_adjust_preview")}
                  </Button>
                </div>
              ) : (
                <>
              {studioMode === "fit" && (
                <p className="sheet-scope-note">{t("sheet_scope_all_versions")}</p>
              )}
              {styleTab === "template" && (
                <div className="tpl-grid">
                  {TEMPLATES.map((tp) => {
                    const tt = resolveTitle(tp.style);
                    return (
                      <button
                        key={tp.id}
                        type="button"
                        className={`tpl ${curTpl === tp.id ? "is-on" : ""}`}
                        onClick={() => setSheetStyle((current) => resumeLanguage === "en" && tp.id === "letter"
                          ? applyEnglishBusinessLayout(current)
                          : { ...tp.style })}
                        title={lang === "zh" ? tp.zhNote : tp.enNote}
                      >
                        <span
                          className={`tpl-mini tf-${tt.face} te-${tt.edge} h-${tp.style.headAlign ?? "left"}`}
                          style={{
                            ["--tpl-accent" as string]: ACCENTS[tp.style.accent ?? "ink"],
                            ["--tpl-paper" as string]: PAPER_TINTS[tp.style.paperTint ?? "white"],
                          }}
                          aria-hidden="true"
                        >
                          <i className="tpl-name" />
                          <i className="tpl-head" />
                          <i className="tpl-h">
                            <i className="tpl-ht" />
                          </i>
                          <i className="tpl-line" />
                          <i className="tpl-line is-short" />
                        </span>
                        <span className="tpl-t">{lang === "zh" ? tp.zh : tp.en}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* 二、纸张本身：多大、什么颜色、什么纹理，以及印不印出来 */}
              {styleTab === "paper" && (
                <div className="sheet-menu-section">
                <div className="sheet-row">
                  <span className="sheet-row-l">{t("sheet_paper_size")}</span>
                  <Segmented ariaLabel={t("sheet_paper_size")}
                    value={sheetStyle.paperSize ?? "a4"}
                    onChange={(v: "a4" | "letter") => setSheetStyle((s) => ({ ...s, paperSize: v }))}
                    size="sm"
                    options={(Object.keys(PAPERS) as (keyof typeof PAPERS)[]).map((k) => ({
                      value: k,
                      label: t("sheet_size_" + k),
                    }))}
                  />
                </div>
                <div className="sheet-row">
                  <span className="sheet-row-l">{t("sheet_tint")}</span>
                  <div className="sheet-swatches">
                    {Object.keys(PAPER_TINTS).map((k) => (
                      <button
                        key={k}
                        type="button"
                        className={`sheet-swatch ${(sheetStyle.paperTint ?? "white") === k ? "is-on" : ""}`}
                        style={{ background: PAPER_TINTS[k] }}
                        aria-label={t("sheet_tint_" + k)}
                        title={t("sheet_tint_" + k)}
                        onClick={() => setSheetStyle((s) => ({ ...s, paperTint: k as SheetStyle["paperTint"] }))}
                      />
                    ))}
                  </div>
                </div>
                <div className="sheet-row is-tex">
                  <span className="sheet-row-l">{t("sheet_tex")}</span>
                  <div className="tex-grid">
                    {TEXTURES.map((tx) => {
                      const thumb = textureThumbUrl(tx);
                      return (
                        <button
                          key={tx}
                          type="button"
                          className={`tex ${(sheetStyle.texture ?? "none") === tx ? "is-on" : ""}`}
                          style={{
                            backgroundColor: PAPER_TINTS[sheetStyle.paperTint ?? "white"],
                            backgroundImage: thumb ? `url("${thumb}")` : undefined,
                          }}
                          aria-label={t("sheet_tex_" + tx)}
                          title={t("sheet_tex_" + tx)}
                          onClick={() => setSheetStyle((s) => ({ ...s, texture: tx }))}
                        >
                          {!thumb && <Minus size={12} />}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {/* 纸色和纹理默认只在屏幕上。打印时纸就在托盘里，再印一层出来的是墨。
                    留这个开关是因为「导出 PDF 发给对方在屏幕上看」这一种用法确实要它。 */}
                <label className="sheet-check">
                  <input
                    type="checkbox"
                    checked={!!sheetStyle.printPaper}
                    onChange={(e) => setSheetStyle((s) => ({ ...s, printPaper: e.target.checked }))}
                  />
                  <span>{t("sheet_print_paper")}</span>
                </label>
                <p className="sheet-note">{t("sheet_print_paper_note")}</p>
                </div>
              )}

              {/* 三、纸上的元素：强调色、模块标题、抬头、经历、技能、基本信息，加字体那一组 */}
              {styleTab === "layout" && (
                <div className="sheet-menu-section">
                <div className="sheet-row">
                  <span className="sheet-row-l">{t("sheet_accent")}</span>
                  <div className="sheet-swatches">
                    {(["ink", "crimson", "indigo", "pine", "plum", "clay"] as const).map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`sheet-swatch ${(sheetStyle.accent ?? "ink") === c ? "is-on" : ""}`}
                        style={{ background: ACCENTS[c] }}
                        aria-label={t("sheet_accent_" + c)}
                        title={t("sheet_accent_" + c)}
                        onClick={() => setSheetStyle((s) => ({ ...s, accent: c }))}
                      />
                    ))}
                  </div>
                </div>
                {/* 模块标题：族 × 收边。两个键相乘出 28 档，所以这里是两个下拉而不是
                    一排按钮——28 个按钮排在面板里，面板就又变回一堵墙。
                    配不出好看结果的那 14 组在这里就是灰的，点不了：让用户挑出一个丑的，
                    他不会怪自己挑得不好。 */}
                <div className="sheet-row">
                  <span className="sheet-row-l">{t("sheet_title")}</span>
                  <Select
                    size="sm"
                    align="end"
                    menuClassName="resume-style-submenu"
                    ariaLabel={t("sheet_title_face")}
                    value={title.face}
                    onChange={(face: TitleFace) =>
                      /* 换族之后原来的收边可能就无效了，顺手落到这个族的第一个有效收边上 */
                      setTitle(face, titleComboOk(face, title.edge) ? title.edge : firstOkEdge(face))
                    }
                    options={TITLE_FACES.map((f) => ({ value: f, label: t("sheet_face_" + f) }))}
                  />
                  <Select
                    size="sm"
                    align="end"
                    menuClassName="resume-style-submenu"
                    ariaLabel={t("sheet_title_edge")}
                    value={title.edge}
                    onChange={(edge: TitleEdge) => setTitle(title.face, edge)}
                    /* 无效的收边直接不出现在这个族的清单里，而不是列出来再置灰：
                       反白那一族六种收边有五种无效，列出来就是五行灰字，
                       他还得自己猜为什么灰。禁掉的理由逐条在 resume-templates 的 TITLE_INVALID。 */
                    options={okEdges.map((e) => ({ value: e, label: t("sheet_edge_" + e) }))}
                    disabled={okEdges.length < 2}
                  />
                </div>
                <div
                  className={`sheet-title-live tf-${title.face} te-${title.edge}`}
                  style={{ ["--sheet-accent" as string]: ACCENTS[sheetStyle.accent ?? "ink"] }}
                  aria-hidden="true"
                >
                  <span>{lang === "zh" ? "工作经历" : "Experience"}</span>
                </div>
                <div className="sheet-row">
                  <span className="sheet-row-l">{t("sheet_head")}</span>
                  <Segmented ariaLabel={t("sheet_head")}
                    value={sheetStyle.headAlign ?? "left"}
                    onChange={(v: "left" | "center" | "right") => setSheetStyle((s) => ({ ...s, headAlign: v }))}
                    size="sm"
                    options={[
                      { value: "left" as const, label: t("sheet_head_left") },
                      { value: "center" as const, label: t("sheet_head_center") },
                      { value: "right" as const, label: t("sheet_head_right") },
                    ]}
                  />
                </div>
                {avatar && (
                  <div className="sheet-row">
                    <span className="sheet-row-l">{t("sheet_photo_shape")}</span>
                    <Select
                      size="sm"
                      align="end"
                      menuClassName="resume-style-submenu"
                      ariaLabel={t("sheet_photo_shape")}
                      value={sheetStyle.avatarShape ?? avatar.shape}
                      onChange={(v: NonNullable<SheetStyle["avatarShape"]>) =>
                        setSheetStyle((s) => ({ ...s, avatarShape: v }))
                      }
                      options={[
                        { value: "circle" as const, label: t("ed_photo_circle") },
                        { value: "rounded" as const, label: t("ed_photo_rounded") },
                        { value: "square" as const, label: t("ed_photo_square") },
                      ]}
                    />
                  </div>
                )}
                <div className="sheet-choice-block">
                  <span className="sheet-choice-label">{t("sheet_entry")}</span>
                  <div className="sheet-choice-grid is-two" role="radiogroup" aria-label={t("sheet_entry")}>
                    {(["one", "two"] as const).map((value) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={(sheetStyle.entryLayout ?? "one") === value}
                        className={`sheet-choice ${(sheetStyle.entryLayout ?? "one") === value ? "is-on" : ""}`}
                        onClick={() => setSheetStyle((s) => ({ ...s, entryLayout: value }))}
                      >
                        <span className={`sheet-choice-entry is-${value}`} aria-hidden="true">
                          <i className="is-company" />
                          <i className="is-role" />
                          <i className="is-date" />
                        </span>
                        <span>{t(`sheet_entry_${value}`)}</span>
                      </button>
                    ))}
                  </div>
                </div>
                {(sheetStyle.entryLayout ?? "one") === "one" && (
                  <div className="sheet-row sheet-role-position">
                    <span className="sheet-row-l">{t("sheet_role_position")}</span>
                    <Segmented ariaLabel={t("sheet_role_position")}
                      value={sheetStyle.entryRolePosition ?? "after-company"}
                      onChange={(value: NonNullable<SheetStyle["entryRolePosition"]>) =>
                        setSheetStyle((style) => ({ ...style, entryRolePosition: value }))
                      }
                      size="sm"
                      options={([
                        { value: "after-company" as const, label: t("sheet_role_after_company") },
                        { value: "center" as const, label: t("sheet_role_center") },
                        { value: "before-date" as const, label: t("sheet_role_before_date") },
                      ])}
                    />
                  </div>
                )}
                {resumeLanguage === "en" && (
                  <div className="sheet-row sheet-education-layout">
                    <span className="sheet-row-l">{t("sheet_education_layout")}</span>
                    <Segmented ariaLabel={t("sheet_education_layout")}
                      value={sheetStyle.educationLayout ?? "standard"}
                      onChange={(value: NonNullable<SheetStyle["educationLayout"]>) =>
                        setSheetStyle((style) => ({ ...style, educationLayout: value }))
                      }
                      size="sm"
                      options={([
                        { value: "standard" as const, label: t("sheet_education_standard") },
                        { value: "degree-first" as const, label: t("sheet_education_degree_first") },
                      ])}
                    />
                  </div>
                )}
                <div className="sheet-choice-block">
                  <span className="sheet-choice-label">{t("sheet_skill")}</span>
                  <div className="sheet-choice-grid is-three" role="radiogroup" aria-label={t("sheet_skill")}>
                    {(["text", "tag", "column"] as const).map((value) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={(sheetStyle.skillStyle ?? "text") === value}
                        className={`sheet-choice ${(sheetStyle.skillStyle ?? "text") === value ? "is-on" : ""}`}
                        onClick={() => setSheetStyle((s) => ({ ...s, skillStyle: value }))}
                      >
                        <span className={`sheet-choice-skill is-${value}`} aria-hidden="true">
                          <i /><i /><i /><i />
                        </span>
                        <span>{t(`sheet_skill_${value}`)}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="sheet-row">
                  <span className="sheet-row-l">{t("sheet_attr")}</span>
                  <Select
                    size="sm"
                    align="end"
                    menuClassName="resume-style-submenu"
                    ariaLabel={t("sheet_attr")}
                    value={sheetStyle.attrLabel ?? "text"}
                    onChange={(v: NonNullable<SheetStyle["attrLabel"]>) =>
                      setSheetStyle((s) => ({ ...s, attrLabel: v }))
                    }
                    options={(["text", "plain", "dot", "box", "tag"] as const).map((v) => ({
                      value: v,
                      label: t("sheet_attr_" + v),
                    }))}
                  />
                </div>
                <div className="sheet-row">
                  <span className="sheet-row-l">{t("sheet_resume_language")}</span>
                  <Segmented ariaLabel={t("sheet_resume_language")}
                    value={resumeLanguage}
                    onChange={(nextLanguage: ResumeLanguage) => {
                      setCurrentResumeLanguage(nextLanguage);
                      setSheetStyle((style) => ({
                        ...style,
                        font: normalizeResumeFont(style.font, nextLanguage),
                      }));
                    }}
                    size="sm"
                    options={([
                      { value: "zh" as const, label: t("sheet_resume_language_zh") },
                      { value: "en" as const, label: t("sheet_resume_language_en") },
                    ])}
                  />
                </div>
                <ResumeFontPicker
                  language={resumeLanguage}
                  value={sheetStyle.font}
                  open={fontPickerOpen}
                  onOpenChange={setFontPickerOpen}
                  onChange={(font) => setSheetStyle((s) => ({ ...s, font }))}
                />
                <div className="sheet-row">
                  <span className="sheet-row-l">{t("sheet_size")}</span>
                  <input
                    type="range" min={8} max={12} step={0.5}
                    value={sheetStyle.size}
                    onChange={(e) => setSheetStyle((s) => ({ ...s, size: Number(e.target.value) }))}
                  />
                  <span className="sheet-row-v num tnum">{sheetStyle.size}</span>
                </div>
                <div className="sheet-row">
                  <span className="sheet-row-l">{t("sheet_lh")}</span>
                  <input
                    type="range" min={1.15} max={1.7} step={0.02}
                    value={sheetStyle.lh}
                    onChange={(e) => setSheetStyle((s) => ({ ...s, lh: Number(e.target.value) }))}
                  />
                  <span className="sheet-row-v num tnum">{sheetStyle.lh.toFixed(2)}</span>
                </div>
                <div className="sheet-row">
                  <span className="sheet-row-l">{t("sheet_pad")}</span>
                  <input
                    type="range" min={10} max={24} step={1}
                    value={sheetStyle.pad}
                    onChange={(e) => setSheetStyle((s) => ({ ...s, pad: Number(e.target.value) }))}
                  />
                  <span className="sheet-row-v num tnum">{sheetStyle.pad}</span>
                </div>
                {/* 两端对齐：中文简历的右边界不齐在纸上很显眼。只作用在成段正文，
                    条目头那一行本来就是「名称 …… 时间」的两端布局，不掺进来。 */}
                <div className="sheet-row">
                  <span className="sheet-row-l">{t("sheet_align")}</span>
                  <Segmented ariaLabel={t("sheet_align")}
                    value={sheetStyle.justify ? "justify" : "left"}
                    onChange={(v: "left" | "justify") => setSheetStyle((s) => ({ ...s, justify: v === "justify" }))}
                    size="sm"
                    options={[
                      { value: "left" as const, label: t("sheet_align_left") },
                      { value: "justify" as const, label: t("sheet_align_justify") },
                    ]}
                  />
                </div>
                {!sameSheetStyle(sheetStyle, languageDefaultStyle) && (
                  <div className="sheet-row is-foot">
                    <button className="inbox-plain" onClick={() => setSheetStyle(languageDefaultStyle)}>
                      {t("sheet_reset")}
                    </button>
                  </div>
                )}
                </div>
              )}
                </>
              )}
              </StyleMenu>
            </div>
          )}
        </div>
      </div>

      {/* 主档时不再有右栏。原来那一栏放的是「主档」标题、一段说明、导入状态和两个
          动作——标题和说明在工具条的版本切换里已经有了，导入状态和动作提到工具条上，
          剩下的是一栏空白占着 280px。

          代价算得很清楚：右栏 280 + 间距 24 = 304px。编辑态里那张纸拿到的宽度是
          「整列 − 外层卡片内边距 72 − 表单栏 400 − 间距 24」，1440 宽的屏上只剩
          352px，而 A4 的排版宽度是 794px，于是缩到 44%——正文小到读不了。
          这一屏的主角是那张纸，先把宽度还给它。 */}
      <div className={`studio-grid ${studioMode === "content" || studioMode === "preview" ? "is-solo" : ""} ${dockedStyle && compactStyleOpen ? "has-style-dock" : ""}`}>
        {studioMode === "fit" && (isMaster || isTr) && (
          <ResumeTargetRail
            opportunities={opportunities}
            readiness={(opportunity) =>
              opportunityReadiness(opportunity, { resumeText: myResume, tailored: tailoredAll }, "resume")
            }
            onPick={(opportunity) => {
              createVariant(opportunity);
              setStudioMode("fit");
              setDocViewState("sheet");
            }}
            onPipeline={() => nav("/app/pipeline?add=1")}
          />
        )}
        {studioMode === "fit" && !isMaster && !isTr && (
        <aside className="studio-jd studio-task-rail">
          {(
            <>
              <div className="studio-col-h">
                <span className="eyebrow">{t("jd_requirements")}</span>
                <FitScore value={cur.fit ?? 0} bar={false} unknown={cur.fit === null} />
              </div>
              {/* 改写入口。上游那条机会的逐条判断已经算好了，这里只是把简历往
                  「补缺口、把命中说得更硬」的方向调一遍。 */}
              <div className={`studio-tailor${myResume.trim() && !getSession() ? " is-access-gated" : ""}`}>
                {!myResume.trim() ? (
                  /* 就地导入。原来这儿写「切到主档导入一份」——人在改写这件事上，
                     却要先自己走去另一个视图，和其它几屏的做法也不一致 */
                  <>
                    <p className="studio-import-note">{t("studio_tailor_need_resume")}</p>
                    <div className="studio-import-acts">
                      <Button variant="secondary" size="sm" icon={<Upload size={14} />} onClick={openResume}>
                        {t("studio_resume_import")}
                      </Button>
                    </div>
                  </>
                ) : !getSession() ? (
                  <>
                    <p className="studio-access-copy">{accessCopy.tailor}</p>
                    <button className="inbox-plain studio-access-action" type="button" onClick={() => nav("/login")}>
                      {t("auth_login_cta")}
                    </button>
                  </>
                ) : isReal ? (
                  <>
                    <span className="studio-import-ok">
                      <Check size={13} /> {t("studio_tailored_at", { n: doc!.bullets.length })}
                    </span>
                    {pendingCount > 1 && (
                      <Button variant="secondary" size="sm" icon={<Check size={13} />} onClick={acceptAll}>
                        {t("accept_all", { n: pendingCount })}
                      </Button>
                    )}
                    <div className="studio-import-acts">
                      <button className="inbox-plain" onClick={requestTailor} disabled={tailoring}>
                        {tailoring ? t("studio_tailoring") : t("studio_retailor")}
                      </button>
                      <button className="inbox-plain" onClick={clearCurrentTailored}>
                        {t("studio_resume_clear")}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="studio-import-note">{t("studio_tailor_note")}</p>
                    <Button
                      variant="primary"
                      size="sm"
                      icon={tailoring ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
                      onClick={requestTailor}
                      disabled={tailoring}
                    >
                      {tailoring ? t("studio_tailoring") : t("studio_tailor")}
                    </Button>
                  </>
                )}
                {tailorErr && (
                  <p className="gen-err">
                    {tailorErr}{" "}
                    {/* 报错不给出路等于让他自己想办法。重试就在这句话后面 */}
                    <button className="inbox-plain" onClick={requestTailor} disabled={tailoring}>
                      {t("retry")}
                    </button>
                  </p>
                )}
                {isReal && !!doc!.cannotCover.length && (
                  <div className="studio-cannot">
                    <span className="eyebrow">{t("studio_cannot_cover")}</span>
                    <ul>
                      {doc!.cannotCover.map((c, i) => (
                        <li key={i}>{c}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
              {isReal && (
                <section className="rs-tailor-review" aria-labelledby="rs-tailor-review-title">
                  <div className="rs-tailor-review-head">
                    <h3 id="rs-tailor-review-title">{t("ai_suggestions")}</h3>
                    {pendingCount > 1 && (
                      <button type="button" onClick={acceptAll}>{t("accept_all", { n: pendingCount })}</button>
                    )}
                  </div>
                  {pendingCount ? (
                    <div className="rs-tailor-list">
                      {summaryPending && (
                        <article key="summary">
                          <span className="rs-tailor-before">{t("studio_summary_current")}</span>
                          <span className="rs-tailor-after"><Sparkles size={13} /> {doc!.summary}</span>
                          {doc!.summaryWhy && <span className="rs-tailor-why"><AiMark /> {doc!.summaryWhy}</span>}
                          <div>
                            <button type="button" onClick={() => reject("tsummary")}><X size={13} /> {t("keep_mine")}</button>
                            <button type="button" className="is-primary" onClick={() => accept("tsummary")}><Check size={13} /> {t("accept")}</button>
                          </div>
                        </article>
                      )}
                      {pending.map((item) => (
                        <article key={item.id}>
                          <span className="rs-tailor-before">{item.diff!.from}</span>
                          <span className="rs-tailor-after"><Sparkles size={13} /> {item.diff!.to}</span>
                          <span className="rs-tailor-why"><AiMark /> {item.diff!.why}</span>
                          {item.story && <span className="rs-tailor-source">{t("jd_requirements")}：{item.story}</span>}
                          <div>
                            <button type="button" onClick={() => reject(item.id)}><X size={13} /> {t("keep_mine")}</button>
                            <button type="button" className="is-primary" onClick={() => accept(item.id)}><Check size={13} /> {t("accept")}</button>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <p className="rs-tailor-clear"><Check size={14} /> {t("all_resolved")}</p>
                  )}
                </section>
              )}
              {reqs.length ? (
                <div className="studio-reqs">
                  {reqs.map((r, i) => (
                    <div key={i} className={`sreq sreq-${r.status}`}>
                      <span className="sreq-ico">
                        {r.status === "strong" ? <Check size={13} /> : r.status === "partial" ? <Minus size={13} /> : <CircleAlert size={13} />}
                      </span>
                      <span className="grow" title={r.evidence}>
                        {r.requirement}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="studio-jd-note faint">{t("studio_no_reqs")}</p>
              )}
              {!!reqs.length && !isReal && <div className="studio-jd-note faint">{t("studio_note")}</div>}
            </>
          )}
        </aside>
        )}

        {studioMode === "deliver" && !sheetEmpty && (
          <ResumeDeliveryRail
            items={deliveryDiagItems}
            pages={pages}
            paper={t("sheet_size_" + (sheetStyle.paperSize ?? "a4"))}
            busy={exportBusy}
            showExport={!wide}
            onIssue={(item) => {
              if (item.group === "jd") activateStudioMode("fit");
              else if (item.target && currentDocumentText && !item.fix) jumpTo(item.target);
              else setDiagOpen(true);
            }}
            onReview={() => setDiagOpen(true)}
            actions={deliveryActions}
          />
        )}

        <div className="studio-style-dock-host" aria-hidden={!(dockedStyle && compactStyleOpen)} />

        <div className="studio-doc-wrap" ref={deliverySurfaceRef}>
          {/* 导入过自己的简历，主档就显示那一份原文；示例人物那份留给变体和历史版本
              继续演示改写流程，不会拿它去搜岗位、判匹配。 */}
          {!isMaster && !isTr && curOpp && doc && jobVer ? (
            <article className="studio-doc studio-doc-mine has-sheet">
              <div className="ver-banner">
                <span className="ver-banner-l">
                  <Clock size={13} />
                  <span>{t("ver_viewing")}</span>
                  <span>{fmtAt(jobVer.at, lang)}</span>
                </span>
                <span className="ver-banner-actions">
                  <button className="ver-banner-btn" onClick={() => setJobVerId(null)}>{t("ver_back_latest")}</button>
                  <button className="ver-banner-btn" onClick={copyViewedVersion}>
                    <FilePlus2 size={12} /> {t("set_add_copy")}
                  </button>
                  <button
                    className="ver-banner-btn is-primary"
                    onClick={() => {
                      if (!jobVer.id) return;
                      if (!restoreTailoredVersion(curOpp.id, jobVer.id, doc.revision, activeSourceSet?.id)) return;
                      toast(t("ver_restored_real"), { tone: "success" });
                      setJobVerId(null);
                    }}
                  >
                    <RotateCcw size={12} /> {t("ver_restore")}
                  </button>
                </span>
              </div>
              <header className="doc-head">
                <div>
                  <div className="doc-name">{curOpp.company}</div>
                  <div className="doc-tagline">
                    <span>{t(`ver_kind_${jobVer.kind}`)}</span>
                    <span>{fmtAt(jobVer.at, lang)}</span>
                  </div>
                </div>
              </header>
              <div className="studio-history-sheet">
                <ResumeSheet
                  doc={sheetDoc}
                  scale={1}
                  style={sheetStyle}
                  language={resumeLanguage}
                  avatar={avatar}
                  hidden={hidden}
                  hiddenSchoolTags={hiddenSchoolTags}
                  onHeight={setSheetH}
                  onPages={setPages}
                  watermark={resumeWatermarked}
                />
              </div>
            </article>
          ) : (isMaster || isTr) && realVer ? (
            /* 在看一个真实历史版本：只读快照 + 恢复。恢复是真动作——把这份快照
               写回当前简历，并作为一个新版本记档。 */
            <article className="studio-doc studio-doc-mine has-sheet">
              <div className="ver-banner">
                <span className="ver-banner-l">
                  <Clock size={13} />
                  <span>{t("ver_viewing")}</span>
                  <span>{fmtAt(realVer.at, lang)}</span>
                </span>
                <span className="ver-banner-actions">
                  <button className="ver-banner-btn" onClick={() => setRealVerId(null)}>
                    {t("ver_back_latest")}
                  </button>
                  <button className="ver-banner-btn" onClick={() => setCompareVer(realVer)}>
                    <GitCompareArrows size={12} /> {t("ver_compare")}
                  </button>
                  <button className="ver-banner-btn" onClick={copyViewedVersion}>
                    <FilePlus2 size={12} /> {t("set_add_copy")}
                  </button>
                  <button className="ver-banner-btn is-danger" onClick={() => setDeleteVer(realVer)}>
                    <Trash2 size={12} /> {t("ver_delete")}
                  </button>
                  <button
                    className="ver-banner-btn is-primary"
                    onClick={() => {
                      if (!currentDocumentSet
                        || !restoreResumeVersion(currentDocumentSet.id, realVer.id, currentDocumentSet.revision)) return;
                      toast(t("ver_restored_real"), { tone: "success" });
                      setRealVerId(null);
                    }}
                  >
                    <RotateCcw size={12} /> {t("ver_restore")}
                  </button>
                </span>
              </div>
              <header className="doc-head">
                <div>
                  <div className="doc-name">{currentDocumentSet?.name ?? t("studio_resume_mine")}</div>
                  <div className="doc-tagline">
                    <span>{t("ver_kind_" + realVer.kind)}</span>
                    <span>{fmtAt(realVer.at, lang)}</span>
                  </div>
                </div>
              </header>
              <div className="studio-history-sheet">
                <ResumeSheet
                  doc={sheetDoc}
                  scale={1}
                  style={sheetStyle}
                  language={resumeLanguage}
                  avatar={avatar}
                  hidden={hidden}
                  hiddenSchoolTags={hiddenSchoolTags}
                  onHeight={setSheetH}
                  onPages={setPages}
                  watermark={resumeWatermarked}
                />
              </div>
            </article>
          ) : isMaster && !myResume.trim() && !draft ? (
            <ResumeBlankStart
              step={blankStep}
              scene={blankScene}
              language={blankLanguage}
              onImport={openResume}
              onChooseBlank={() => {
                setBlankLanguage(lang === "zh" ? "zh" : "en");
                setBlankLanguageExplicit(false);
                setBlankStep("setup");
              }}
              onBack={() => setBlankStep("choose")}
              onSceneChange={setBlankScene}
              onLanguageChange={(language) => {
                setBlankLanguage(language);
                setBlankLanguageExplicit(true);
              }}
              onCreate={startBlankDraft}
            />
          ) : currentDocumentText || (isMaster && draft) ? (
            /* 只要他有自己的简历，看到的就永远是他自己那一份——选了机会还没改写时
               显示的是主档原文（右栏那个「针对这个岗位改写」按钮就在旁边）。
               原来这里限定 isMaster：选了机会又还没改写就掉进下面那个示例分支，
               屏幕上是示例人物的姓名和邮箱，旁边就是绿色的「导出 PDF」——
               他导出去的是一份陌生人的简历。 */
            <article
              className={`studio-doc studio-doc-mine ${docView === "sheet" && !sheetEmpty ? "has-sheet" : ""} ${
                docView === "edit" ? "is-editing" : ""
              }`}
            >
              {translationError && (
                <div className="ver-banner is-error">
                  <span className="ver-banner-l">
                    <CircleAlert size={13} /> {translationError}
                  </span>
                  <span className="ver-banner-actions">
                    <button
                      className="ver-banner-btn is-primary"
                      onClick={() => requestTranslate(trTarget)}
                      disabled={translating}
                    >
                      {t("retry")}
                    </button>
                  </span>
                </div>
              )}
              {isTr && trLang === "en" && trDoc?.pendingReview?.includes("name") && (
                <div className="ver-banner is-attention">
                  <span className="ver-banner-l">
                    <CircleAlert size={13} /> {t("tr_confirm_name")}
                  </span>
                  <span className="ver-banner-actions">
                    <button className="ver-banner-btn is-primary" onClick={() => jumpTo("__basic")}>{t("tr_confirm_name_action")}</button>
                  </span>
                </div>
              )}
              {/* 这里原来有一整层「我的简历 / 找岗位、判断匹配、模拟面试都读这一份」，
                  连同右边的视图开关。两样都挪走了：
                  · 标题层删掉——页名由顶栏的面包屑唯一承担，屏内不再重复一遍页名，
                    那句解释也只是解释，占着一整行的高度不产出任何操作。
                  · 视图开关（排版稿 / 编辑 / 原文）和取消保存提到工具条上，
                    和版本切换、诊断、导出并排——它们是同一类东西。 */}
              {docView === "edit" && draft ? (
                /* 简历在中间占大头，编辑收在右边一栏，改哪一段中间立刻跟着变。
                   原来是反的（左表单、右那张纸）：稿子被挤到右边一条窄列里，
                   而这一屏的主角就是稿子本身——他要看的是它投出去长什么样，
                   表单只是改它的手。 */
                <div className="studio-edit">
                  {/* 320 这一档，纸的缩放到了 0.4 的下限还是比栏宽，只能让这一栏自己横向滑。
                      is-track 是版式卡口认的那个显式标记：「这里故意做成可横滑的一条」，
                      不标就按缺陷报红——这个口子不该默认敞开，所以只在真的滑得动时才挂。 */}
                  <div
                    className={`studio-edit-prev${editPrevW > 0 && editPrevW < 350 ? " is-track" : ""}`}
                    ref={editPrevRef}
                  >
                    <ResumeSheet
                      doc={draft}
                      scale={editScale}
                      style={sheetStyle}
                      language={resumeLanguage}
                      avatar={avatar}
                      hidden={hidden}
                      hiddenSchoolTags={hiddenSchoolTags}
                      onHeight={setSheetH}
                      onPages={setPages}
                      watermark={resumeWatermarked}
                    />
                  </div>
                  <div className="studio-edit-form">
                    <ResumeEditor
                      doc={draft}
                      onChange={updateDraft}
                      focus={editFocus}
                      hidden={hidden}
                      onToggleHidden={toggleHidden}
                      hiddenSchoolTags={hiddenSchoolTags}
                      onToggleSchoolTags={toggleSchoolTags}
                    />
                  </div>
                </div>
              ) : docView === "sheet" && !sheetEmpty ? (
                /* 版式条整条收进工具条上的「版式」下拉了。原来它横在纸和工具条中间，
                   于是这一屏是「工具条 → 标题层 → 版式条 → 纸」四层才见到内容。
                   上面一排下面就该直接是简历。 */
                <ResumeSheet
                  doc={sheetDoc}
                  scale={1}
                  style={sheetStyle}
                  language={resumeLanguage}
                  avatar={avatar}
                  hidden={hidden}
                  hiddenSchoolTags={hiddenSchoolTags}
                  onHeight={setSheetH}
                  onPages={setPages}
                  watermark={resumeWatermarked}
                />
              ) : (
                <pre className="studio-resume-text">{currentDocumentText}</pre>
              )}
            </article>
          ) : (
          <article className="studio-doc">
            {mode === "snapshot" && (
              <div className="ver-banner">
                <span className="ver-banner-l">
                  <Clock size={13} />
                  <span>{t("ver_viewing")}</span>
                  <span>v{viewingVer}</span>
                </span>
                {/* 这里刻意只有「回到最新版」一颗。
                    原来旁边还有「恢复此版本」，点完弹一句绿色的「已把 v3 恢复为最新
                    版本」然后切回当前版——没有 setResumeText、没有写工作区，屏幕上
                    显示的还是 v5 的内容，和那句话直接矛盾。而这些快照本就是示例道具
                    （versionSnap 出的是词条常量），把它「恢复」进他真正的简历更糟。
                    主档和译文的真实恢复在历史横幅上，统一走带文档身份的 restoreResumeVersion。 */}
                <span className="ver-banner-actions">
                  <button className="ver-banner-btn" onClick={() => setViewingVer(null)}>
                    {t("ver_back_latest")}
                  </button>
                </span>
              </div>
            )}

            <header className="doc-head">
              <div>
                <div className="doc-name">
                  {me.name}
                  {/* 这份文档是示例内容时必须自己说明——右栏的证据库标了示例、
                      这里不标，看起来就像「你的简历」凭空多了一份成品 */}
                  {!isReal && <SampleTag />}
                </div>
                <div className="doc-title">{t("sd_title")}</div>
                <div className="doc-tagline">{t("sd_title_tag")}</div>
              </div>
              <div className="doc-contact num faint">
                {/* 跟着示例人物走。写死过 alex@，改名之后简历上就成了新名字配「alex@」 */}
                <span>{me.handle}@greenroom.dev</span>
                {(() => {
                  const [loc, tz] = splitDot(me.location);
                  return (
                    <span className="doc-loc">
                      {loc}
                      {tz && <span className="doc-tz">{tz}</span>}
                    </span>
                  );
                })()}
              </div>
            </header>

            <section className="doc-sec">
              <h4 className="doc-h">{t("doc_summary")}</h4>
              <p className="doc-p">{docSummary}</p>
            </section>

            <section className="doc-sec">
              <h4 className="doc-h">{t("doc_experience")}</h4>
              <div className="doc-role">
                <span className="doc-role-t">
                  {t("sd_role")}
                  <span className="doc-role-org">{t("sd_org")}</span>
                </span>
                <span className="doc-role-d num faint">2023 — 2026</span>
              </div>
              <ul className="doc-bullets">
                {mode === "live" &&
                  bullets.map((b) => (
                    <li key={b.id} id={"bullet-" + b.id} className={`doc-bullet ${b.diff ? "has-diff" : ""}`}>
                      {b.diff ? (
                        <div className="diff">
                          <span className="diff-old">{b.diff.from}</span>
                          <span className="diff-new">
                            <Sparkles size={12} /> <span>{b.diff.to}</span>
                          </span>
                          {/* 为什么这么改，跟着改动本身走。原来只在右栏出现，
                              决策在文档里、依据在三百像素外。 */}
                          {b.diff.why && (
                            <span className="diff-why">
                              <AiMark />
                              <span>{b.diff.why}</span>
                            </span>
                          )}
                          <div className="diff-actions">
                            <button className="diff-btn diff-reject" onClick={() => reject(b.id)}>
                              <X size={12} /> {t("keep_mine")}
                            </button>
                            <button className="diff-btn diff-accept" onClick={() => accept(b.id)}>
                              <Check size={12} /> {t("accept")}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <span>{b.text}</span>
                      )}
                      {bulletSrc(b.story, b.storyId)}
                    </li>
                  ))}
                {mode === "master" &&
                  bullets.map((b) => (
                    <li key={b.id} className="doc-bullet">
                      <span>{b.diff ? b.diff.from : b.text}</span>
                      {bulletSrc(b.story, b.storyId)}
                    </li>
                  ))}
                {mode === "snapshot" &&
                  snap!.bullets.map((b, i) => (
                    <li key={i} className="doc-bullet is-readonly">
                      <span>{b.text}</span>
                      {bulletSrc(storyLabel(b.storyId, t), b.storyId)}
                    </li>
                  ))}
              </ul>
            </section>
          </article>
          )}
        </div>
      </div>

      {shareOpen && shareArtifact && (
        <Suspense fallback={null}>
          <ResumeShareLazy
            open
            onOpenChange={setShareOpen}
            artifact={shareArtifact}
          />
        </Suspense>
      )}
      <ResumeMailDialog
        open={mailOpen}
        onOpenChange={setMailOpen}
        text={serializeResume(sheetDoc)}
        name={sheetDoc.name || me.name}
      />
      <ResumeDiagnosis
        open={diagOpen}
        onOpenChange={setDiagOpen}
        items={deliveryDiagItems}
        hasOpp={!isMaster && !isTr}
        /* 「去改」始终回到事实源基础简历；一键自动修正只在直接查看基础简历时开放。 */
        onJump={currentDocumentText ? jumpTo : undefined}
        onFix={isMaster && myResume ? applyFix : undefined}
      />
      {compareVer && (
        <VersionCompareDialog
          version={compareVer}
          current={currentDocumentText}
          onClose={() => setCompareVer(null)}
          onRestore={() => {
            if (!currentDocumentSet
              || !restoreResumeVersion(currentDocumentSet.id, compareVer.id, currentDocumentSet.revision)) return;
            toast(t("ver_restored_real"), { tone: "success" });
            setCompareVer(null);
            setRealVerId(null);
          }}
        />
      )}
      {translationCandidate && (
        <TranslationCompareDialog
          current={getResumeTranslation(translationCandidate.to, translationCandidate.source.id)?.text ?? ""}
          generated={translationCandidate.result.text}
          onClose={() => setTranslationCandidate(null)}
          onAccept={(preserve) => finishTranslation(translationCandidate, preserve)}
        />
      )}
      {translationConfirmDialog}
      {tailorConfirm && curOpp && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setTailorConfirm(false)}
          title={t(doc ? "studio_retailor_confirm_title" : "studio_tailor_confirm_title")}
          body={t(doc ? "studio_retailor_confirm_body" : "studio_tailor_confirm_body", {
            company: curOpp.company,
            role: curOpp.role,
          })}
          confirmLabel={t(doc ? "studio_retailor" : "studio_tailor")}
          confirmVariant="primary"
          onConfirm={() => {
            setTailorConfirm(false);
            runTailor();
          }}
        />
      )}
      {deleteVer && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setDeleteVer(null)}
          title={t("ver_delete_title")}
          body={t("ver_delete_body", { at: fmtAt(deleteVer.at, lang) })}
          confirmLabel={t("ver_delete")}
          onConfirm={() => {
            if (deleteResumeVersion(deleteVer.id)) toast(t("ver_deleted"), { tone: "success" });
            if (realVerId === deleteVer.id) setRealVerId(null);
            setDeleteVer(null);
          }}
        />
      )}
      {/* 匹配度与重排。job 传当前这条机会——没选岗位时工具条上那颗按钮本来就不摆，
          这里仍然允许 null：面板已经打开又把岗位切没了的话，它自己会写一句
          「先选一个目标岗位」，而不是算出一个没有依据的数。
          采纳和撤回走同一个回调：组件采纳前存了当时的稿子与显隐，撤回就是把那一份
          原样送回来，所以这里不需要自己记一份历史。 */}
      {sheetDoc && (
        <ResumeFit
          open={fitOpen}
          onOpenChange={setFitOpen}
          job={curOpp ?? null}
          resume={currentDocumentText}
          doc={sheetDoc}
          hidden={hidden}
          onApply={(next, keys) => {
            if (!writeCurrentDocumentText(serializeResume(next))) {
              toast(t("ed_save_failed"), { tone: "error" });
              return;
            }
            /* 显隐是逐条存的，所以按差集写：新集合里有的补上、老集合里多出来的撤掉。
               整体覆盖的写法这里没有，也不该为它新开一个。 */
            const want = new Set(keys);
            for (const k of want) if (!hidden.has(k)) setEntryHidden(sheetKey, k, true);
            for (const k of hidden) if (!want.has(k)) setEntryHidden(sheetKey, k, false);
          }}
        />
      )}

      {/* 给打印用的那一份，挂在 body 上（屏幕上不显示，见 sheet.css）。
          打印时整个应用撤掉，只留它——不这么做就得让打印去改整个外壳的布局，
          那条路上侧栏、顶栏、滚动容器都会掺进来。 */}
      {!sheetEmpty &&
        createPortal(
          <div className="print-root">
            {/* @page 的 size 只认关键字，不认 CSS 变量，也不能按类名分支——它是文档级的。
                所以纸张尺寸在这里现写一条规则盖掉 sheet.css 里那条 A4 兜底。
                这一条和屏幕上的分页读的是同一张表（ResumeSheet 的 PAPERS），
                两边取值分家的话，就会出现「屏幕上三页、打印出来两页」。 */}
            <style>{`@page { size: ${PAPERS[sheetStyle.paperSize ?? "a4"].css}; margin: 0 }`}</style>
            <ResumeSheet
              doc={sheetDoc}
              style={sheetStyle}
              language={resumeLanguage}
              avatar={avatar}
              hidden={hidden}
              hiddenSchoolTags={hiddenSchoolTags}
              fixedPages={pages}
              watermark={resumeWatermarked}
            />
          </div>,
          document.body
        )}
      </div>
    </>
  );
}

