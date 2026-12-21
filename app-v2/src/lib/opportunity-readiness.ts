import type { Opportunity } from "../data/types";
import type { TailoredDoc } from "../data/store";
import { matchEmptyResumeSkeleton, parseResumeWithSkeleton } from "./resume-skeletons";

/**
 * 机会能否进入下一阶段，只能有一个判据。
 *
 * 管线和简历工作室负责把材料补齐，因此始终展示全部未关闭机会；模拟面试与
 * 实战助手也展示同一批机会，但只有基础材料齐全的机会可以开始。这样用户能看见
 * 自己的全部机会，也能在当前上下文里知道缺什么，而不是被各页面不同的筛选规则
 * 静默藏掉。
 */
export type OpportunitySurface = "resume" | "mock" | "live";
export type MaterialGap = "resume" | "jd" | "analysis" | "questions";

export interface OpportunityMaterials {
  resumeText: string;
  tailored?: Record<string, TailoredDoc>;
}

export interface OpportunityReadiness {
  surface: OpportunitySurface;
  canOpen: boolean;
  canStart: boolean;
  gaps: MaterialGap[];
  recommended: "tailored" | null;
  completed: number;
  required: number;
}

/** 系统骨架和一句占位都不算基础简历；与首次导入的最低判断保持一致。 */
export function hasUsableResume(text: string): boolean {
  const value = text.trim();
  if (value.length <= 20) return false;
  const doc = parseResumeWithSkeleton(value);
  if (matchEmptyResumeSkeleton(doc)) return false;
  const body = doc.sections.some(
    (section) =>
      section.loose.some((line) => line.trim()) ||
      section.entries.some(
        (entry) =>
          entry.head.trim() ||
          entry.meta.trim() ||
          entry.role?.trim() ||
          entry.dept?.trim() ||
          entry.city?.trim() ||
          entry.bullets.some((line) => line.trim()),
      ),
  );
  return body || (doc.name.trim().length > 0 && doc.contacts.some((item) => item.trim()));
}

/** 40 字与岗位导入、解析入口使用同一底线；短到只剩岗位名的文本不算职位描述。 */
export function hasUsableJobDescription(opportunity: Opportunity): boolean {
  return opportunity.jd.trim().length >= 40;
}

export function opportunityPool(opportunities: Opportunity[]): Opportunity[] {
  return opportunities.filter((opportunity) => opportunity.stage !== "closed");
}

export function opportunityReadiness(
  opportunity: Opportunity,
  materials: OpportunityMaterials,
  surface: OpportunitySurface,
): OpportunityReadiness {
  const gaps: MaterialGap[] = [];
  if (!hasUsableResume(materials.resumeText)) gaps.push("resume");
  if (!hasUsableJobDescription(opportunity)) gaps.push("jd");
  if (!opportunity.requirements.length) gaps.push("analysis");
  if (surface === "mock" && !opportunity.questions.length) gaps.push("questions");

  const required = surface === "mock" ? 4 : 3;
  return {
    surface,
    canOpen: true,
    canStart: gaps.length === 0,
    gaps,
    recommended: materials.tailored?.[opportunity.id] ? null : "tailored",
    completed: required - gaps.length,
    required,
  };
}

export function firstReadyOpportunity(
  opportunities: Opportunity[],
  materials: OpportunityMaterials,
  surface: Exclude<OpportunitySurface, "resume">,
): Opportunity | undefined {
  const pool = opportunityPool(opportunities);
  return pool.find((opportunity) => opportunityReadiness(opportunity, materials, surface).canStart) ?? pool[0];
}
