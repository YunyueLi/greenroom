import type { Opportunity, Stage } from "../data/types";
import type { Lang } from "../i18n";
import { updateOpportunity } from "../data/store";

type T = (key: string, vars?: Record<string, string | number>) => string;

export const OPPORTUNITY_STAGES: Stage[] = [
  "sourced",
  "matched",
  "tailored",
  "applied",
  "screening",
  "interviewing",
  "offer",
  "closed",
];

function timelineDate(lang: Lang, date = new Date()): string {
  if (lang === "zh") return `${date.getMonth() + 1}月${date.getDate()}日`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/**
 * Build the complete patch for a stage change. Every caller uses this function so the
 * pipeline stage, activity time, archive origin, and timeline cannot drift apart.
 */
export function opportunityStagePatch(o: Opportunity, to: Stage, t: T, lang: Lang): Partial<Opportunity> {
  if (to === o.stage) return {};
  return {
    stage: to,
    updated: t("just_now"),
    timeline: [...o.timeline, { date: timelineDate(lang), event: t("tl_stage_set", { s: t("stage_" + to) }) }],
    ...(to === "closed" ? { prevStage: o.stage } : {}),
  };
}

export function changeOpportunityStage(o: Opportunity, to: Stage, t: T, lang: Lang): boolean {
  const patch = opportunityStagePatch(o, to, t, lang);
  if (!Object.keys(patch).length) return false;
  updateOpportunity(o.id, patch);
  return true;
}
