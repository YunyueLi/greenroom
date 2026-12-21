import { useEffect, useState } from "react";
import { Undo2, Redo2 } from "lucide-react";
import { currentResumeUpdatedAt, getWorkspace, masterSheetKey, type ResumeIdentity } from "../../data/store";
import { getSession } from "../../lib/auth";
import { parseResume, type ResumeDoc } from "../../lib/resume-doc";
import { useLang, type Lang } from "../../i18n";
import type { ResumeTranslationResult } from "../../lib/resume-translate";

export type DocView = "sheet" | "raw" | "edit";
export type ExportKind = "PDF" | "Word" | "PNG" | "Text" | "Print";
export type StudioHistorySurface = "content" | "style";
export type StudioHistoryOrder = { undo: StudioHistorySurface[]; redo: StudioHistorySurface[] };
export type StyleTab = "template" | "layout" | "paper";
export const VIEW_KEY = "gr_studio_view";
export const STYLE_TAB_KEY = "gr_studio_style_tab";
export const STYLE_FONT_OPEN_KEY = "gr_studio_style_font_open";

/* 「发送到微信」那一屏。二维码编码器加快照那一套有几百行，多数人不会点它，
   不该躺在这一屏的首屏包里。 */

export function readDocView(): DocView {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    if (v === "sheet" || v === "raw" || v === "edit") return v;
  } catch {
    /* 隐私模式读不到：按默认来 */
  }
  return "edit";
}

export function readStyleTab(): StyleTab {
  try {
    const value = localStorage.getItem(STYLE_TAB_KEY);
    if (value === "template" || value === "layout" || value === "paper") return value;
  } catch {
    /* 隐私模式读不到：按模板页开始 */
  }
  return "template";
}

export function readStyleFontOpen(): boolean {
  try {
    return localStorage.getItem(STYLE_FONT_OPEN_KEY) === "1";
  } catch {
    return false;
  }
}

/** 版本时间戳的展示格式（ISO → 「7月30日 11:02」/ "Jul 30 11:02"） */
export function fmtAt(iso: string, lang: Lang): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return lang === "zh"
    ? `${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}`
    : `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })} ${hh}:${mm}`;
}

export type Bullet = {
  id: string;
  text: string;
  story: string;
  storyId: string;
  diff: null | { from: string; to: string; why: string };
};

export type Variant = {
  id: string;
  label: string;
  company: string;
  companyShort: string;
  markHue: string;
  role: string;
  url?: string;
  fit: number | null;
  sample?: boolean;
};

export type SavedResumeDraft = { text: string; at: string; blank: boolean; pending?: boolean };
export type TranslationCandidate = {
  to: "en" | "zh";
  result: ResumeTranslationResult;
  sourceHash: string;
  source: ResumeIdentity;
  existingAt: string | null;
};
export const RESUME_DRAFT_KEY = "gr_resume_studio_draft_v1";

export function translationSheetKey(setId: string | undefined, lang: "en" | "zh") {
  return `${masterSheetKey(setId)}:tr-${lang}`;
}

export function initialDraftScope() {
  return masterSheetKey(getWorkspace().activeSetId);
}

export function resumeDraftKey(scope = initialDraftScope()) {
  return `${RESUME_DRAFT_KEY}:${getSession()?.user_id ?? "signed-out"}:${scope}`;
}

export function readResumeDraft(scope = initialDraftScope(), formalAt = currentResumeUpdatedAt(getWorkspace())): SavedResumeDraft | null {
  try {
    const key = resumeDraftKey(scope);
    let raw = localStorage.getItem(key);
    let sourceKey = key;
    /* 旧版草稿只有一个全局 key。仅当本机工作区明确属于当前登录账号时迁移，
       防止切换账号后把上一位用户未提交的简历带进来。 */
    if (!raw && scope === initialDraftScope()) {
      const owner = JSON.parse(localStorage.getItem("gr_owner") || "null") as { uid?: string } | null;
      if (owner?.uid && owner.uid === getSession()?.user_id) {
        const accountLegacyKey = `${RESUME_DRAFT_KEY}:${getSession()?.user_id ?? "signed-out"}`;
        const accountLegacy = localStorage.getItem(accountLegacyKey);
        if (accountLegacy) {
          raw = accountLegacy;
          sourceKey = accountLegacyKey;
        } else {
          raw = localStorage.getItem(RESUME_DRAFT_KEY);
          sourceKey = RESUME_DRAFT_KEY;
        }
      }
    }
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedResumeDraft>;
    if (typeof parsed.text !== "string" || !parsed.text.trim() || typeof parsed.at !== "string") return null;
    const recoveryMs = Date.parse(parsed.at);
    if (!Number.isFinite(recoveryMs)) {
      localStorage.removeItem(key);
      if (sourceKey !== key) localStorage.removeItem(sourceKey);
      return null;
    }
    /* 旧缓存仍按保存时间迁移。新缓存显式标记尚未确认，不能因后台同步更新时间
       而丢弃用户停放在另一份文档中的输入；只有对应正文确认保存后才清除。 */
    if (!parsed.pending && !parsed.blank && formalAt && Date.parse(formalAt) >= recoveryMs) {
      localStorage.removeItem(key);
      if (sourceKey !== key) localStorage.removeItem(sourceKey);
      localStorage.removeItem(RESUME_DRAFT_KEY);
      return null;
    }
    return { text: parsed.text, at: parsed.at, blank: !!parsed.blank, pending: parsed.pending === true };
  } catch {
    return null;
  }
}

/**
 * 正文编辑和版式编辑虽然维护两套底层历史，但对用户来说都是同一份文档的
 * “撤销 / 重做”。控件只在文档身份旁出现一次，切换任务页不改变位置和层级。
 */
export function HistoryControls({
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  busy = false,
}: {
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  busy?: boolean;
}) {
  const { t } = useLang();
  return (
    <div className="studio-history-controls" role="group" aria-label={`${t("undo")} / ${t("redo")}`}>
      <button className="studio-history-btn" type="button" aria-label={t("undo")} title={t("undo")} onClick={onUndo} disabled={busy || !canUndo}>
        <Undo2 size={15} />
      </button>
      <button className="studio-history-btn" type="button" aria-label={t("redo")} title={t("redo")} onClick={onRedo} disabled={busy || !canRedo}>
        <Redo2 size={15} />
      </button>
    </div>
  );
}

export function clearResumeDraft(scope = initialDraftScope()) {
  try {
    localStorage.removeItem(resumeDraftKey(scope));
    if (scope === initialDraftScope()) {
      localStorage.removeItem(`${RESUME_DRAFT_KEY}:${getSession()?.user_id ?? "signed-out"}`);
      localStorage.removeItem(RESUME_DRAFT_KEY);
    }
  } catch {
    /* 隐私模式禁写：内存里的稿子照常可用 */
  }
}

export function templatePreviewDoc(lang: Lang): ResumeDoc {
  if (lang === "en") {
    return {
      name: "Caspian",
      contacts: ["Shanghai", "caspian@example.com", "+86 186 0000 0000"],
      sections: [
        {
          title: "Summary",
          entries: [],
          loose: ["AI-native product lead who turns ambiguous model capabilities into reliable workflows with measurable user value."],
        },
        {
          title: "Experience",
          loose: [],
          entries: [
            {
              head: "Lattice Works",
              role: "AI Product Lead",
              dept: "Intelligence Workspace",
              city: "Shanghai",
              meta: "Jun 2023 — Present",
              bullets: [
                "Defined and launched an AI workspace adopted by four business units and 2,400 weekly active users.",
                "Built a 1,800-trace evaluation suite, lifting verified task completion from 61% to 86% while cutting critical errors by 68%.",
                "Led design, applied AI and engineering through progressive rollout, human review and audit-ready evidence trails.",
              ],
            },
            {
              head: "Harbor Systems",
              role: "Senior Product Manager",
              dept: "Workflow Products",
              city: "Shenzhen",
              meta: "Sep 2020 — May 2023",
              bullets: [
                "Synthesized research with 47 enterprise teams into a workflow strategy that grew paid activation by 18.6%.",
                "Introduced outcome-based experiments and a shared metric dictionary, increasing monthly learning cycles from 4 to 13.",
              ],
            },
          ],
        },
        {
          title: "Projects",
          loose: [],
          entries: [{
            head: "Evidence-backed AI Workspace",
            role: "Cross-functional Lead",
            meta: "Feb 2024 — Oct 2024",
            bullets: [
              "Combined source-grounded generation, structured review and production monitoring in one traceable product loop.",
              "Reduced time to first verified deliverable by 43% without removing human approval from high-impact decisions.",
            ],
          }],
        },
        {
          title: "Education",
          loose: [],
          entries: [{ head: "University of Edinburgh", role: "Design Informatics", dept: "M.Sc.", meta: "2019 — 2020", bullets: [] }],
        },
        {
          title: "Skills",
          entries: [],
          loose: ["Product: strategy, discovery, systems thinking, experimentation", "AI: evaluation design, agent workflows, human-in-the-loop systems", "Data: SQL, Amplitude, Python"],
        },
        {
          title: "Additional Information",
          entries: [],
          loose: [
            "Awards: AI Product Practice Award, 2024",
            "Languages: Mandarin (native); English (professional working proficiency)",
          ],
        },
      ],
    };
  }
  return {
    name: "Caspian",
    contacts: ["上海", "caspian@example.com", "186 0000 0000"],
    sections: [
      {
        title: "个人总结",
        entries: [],
        loose: ["专注 AI-Native 产品，擅长把不确定的模型能力转化为可靠工作流，并用可验证结果衡量用户价值。"],
      },
      {
        title: "工作经历",
        loose: [],
        entries: [
          {
            head: "棱镜智能 Lattice Works",
            role: "AI 产品负责人",
            dept: "智能工作空间",
            city: "上海",
            meta: "2023.06 — 至今",
            bullets: [
              "定义并上线企业智能工作空间，覆盖 4 个业务单元，周活跃用户达到 2,400 人。",
              "搭建 1,800 条真实任务评测集，将可验证任务完成率从 61% 提升至 86%，关键错误降低 68%。",
              "带领设计、应用 AI 与工程团队落地渐进式发布、人工复核和证据审计链路。",
            ],
          },
          {
            head: "港湾系统 Harbor Systems",
            role: "高级产品经理",
            dept: "工作流产品",
            city: "深圳",
            meta: "2020.09 — 2023.05",
            bullets: [
              "整合 47 家企业团队的研究证据制定工作流策略，推动付费激活率提升 18.6%。",
              "建立结果导向的实验机制与统一指标字典，将月度有效学习循环从 4 轮提升至 13 轮。",
            ],
          },
        ],
      },
      {
        title: "项目经历",
        loose: [],
        entries: [{
          head: "可验证 AI 工作空间",
          role: "跨职能负责人",
          meta: "2024.02 — 2024.10",
          bullets: [
            "将可信生成、结构化复核与线上监控整合为可追踪的发布流程。",
            "首份可验证交付物的完成时间缩短 43%，高影响决策仍保留人工审批。",
          ],
        }],
      },
      {
        title: "教育经历",
        loose: [],
        entries: [{ head: "爱丁堡大学", role: "设计信息学（理学硕士）", meta: "2019.09 — 2020.11", bullets: [] }],
      },
      {
        title: "专业技能",
        entries: [],
        loose: ["产品：战略、用户研究、系统设计、实验验证", "AI：评测设计、智能体工作流、人在回路系统", "数据：SQL、Amplitude、Python"],
      },
      { title: "认可与语言", entries: [], loose: ["2024 年度 AI 产品实践奖", "普通话（母语）｜英语（工作沟通）"] },
    ],
  };
}

export const CUR_VER = 5;

type T = (key: string, vars?: Record<string, string | number>) => string;

// story id ↔ evidence-chip label (kept in sync with the demo stories)
export function storyLabel(id: string, t: T): string {
  return id === "growth-loop" ? t("ev_growth") : id === "sdk-platform" ? t("ev_sdk") : t("ev_agent");
}

// Read-only snapshot of a past version. Shows the resume evolving: v1 is the raw
// import (2 bullets, plain summary), each later version adds/ tailors content, up
// to v5 (the live, editable doc handled separately).
export function versionSnap(n: number, t: T): { summary: string; bullets: { text: string; storyId: string }[] } {
  const A = "agent-harness";
  const G = "growth-loop";
  if (n >= 4)
    return {
      summary: t("sd_summary_body"),
      bullets: [
        { text: t("sb1"), storyId: A },
        { text: t("sb2"), storyId: A },
        { text: t("sb3"), storyId: G },
        { text: t("sb4"), storyId: A },
      ],
    };
  if (n === 3)
    return {
      summary: t("ver_sum_early"),
      bullets: [
        { text: t("sb1"), storyId: A },
        { text: t("sb2"), storyId: A },
        { text: t("sb3"), storyId: G },
        { text: t("sb4"), storyId: A },
      ],
    };
  if (n === 2)
    return {
      summary: t("ver_sum_early"),
      bullets: [
        { text: t("sb1"), storyId: A },
        { text: t("sb3"), storyId: G },
        { text: t("sb4"), storyId: A },
      ],
    };
  return {
    summary: t("ver_sum_raw"),
    bullets: [
      { text: t("sb1"), storyId: A },
      { text: t("sb3"), storyId: G },
    ],
  };
}

/** 小视口不等于手机：Codex 内嵌预览和桌面分屏也可能只有四百像素，但仍由鼠标
 * 操作。只有粗指针设备才使用底部 Sheet；同宽桌面继续使用锚定 Popover。 */
export function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches
  );
  useEffect(() => {
    const media = window.matchMedia("(pointer: coarse)");
    const read = () => setCoarse(media.matches);
    read();
    media.addEventListener("change", read);
    return () => media.removeEventListener("change", read);
  }, []);
  return coarse;
}

