import type { Lang } from "../i18n";
import { commerceCopy } from "./commercialization-copy";

/**
 * 三个托管方案、独立 BYOK 选项及其场景素材。
 *
 * 价格、额度与有效期仍以生成的 commerce catalog 为唯一事实源；这里仅集中管理
 * 稳定的展示顺序和设置页专用插图，避免价目页与应用内方案页各自定义一套。
 */
export const PRIMARY_PLAN_IDS = ["month", "pass", "annual"] as const;

export type PrimaryPlanId = (typeof PRIMARY_PLAN_IDS)[number];
export const PRICING_PLAN_IDS = ["byok", ...PRIMARY_PLAN_IDS] as const;
export type PricingPlanId = (typeof PRICING_PLAN_IDS)[number];

/** 首页、完整价目与静态正文共用展示内容；数值仍从商品目录读取。 */
export function commercePlanData(lang: Lang) {
  const c = commerceCopy(lang);
  return {
    byok: {
      name: lang === "zh" ? "自选模型版" : "BYOK Lifetime",
      lead: lang === "zh" ? "连接自己的模型服务，使用现有核心工作流" : "Use your own model service across existing core workflows",
      grant: lang === "zh" ? "现有核心工作流的 BYOK 使用权" : "BYOK access to existing core workflows",
      badge: lang === "zh" ? "一次买断" : "One-time purchase",
      term: lang === "zh" ? "永久授权" : "Lifetime access",
    },
    month: { name: c.planMonth, lead: c.planMonthLead, grant: c.monthGrant, badge: c.continuousDiscount, term: c.perMonth },
    pass: { name: c.planPass, lead: c.planPassLead, grant: c.passGrant, badge: c.recommended, term: c.days90 },
    annual: { name: c.planAnnual, lead: c.planAnnualLead, grant: c.annualGrant, badge: c.bestSaving, term: c.perYear },
  } as const;
}

export const COMMERCE_PLAN_SELECTOR_ART: Record<PrimaryPlanId, string> = {
  month: "/art/plan-selector-month.webp",
  pass: "/art/plan-selector-pass.webp",
  annual: "/art/plan-selector-annual.webp",
};

/**
 * 对外定价页复用商品的方形剧场版画，四个选项保持统一比例。
 * 应用内设置页继续使用上面的统一横版素材，避免两个场景相互覆盖视觉语义。
 */
export const COMMERCE_MARKETING_PLAN_ART: Record<PricingPlanId, string> = {
  month: "/art/commerce/monthly.webp",
  pass: "/art/commerce/pass.webp",
  annual: "/art/commerce/annual.webp",
  byok: "/art/commerce/byok.webp",
};

export const COMMERCE_TRIAL_ART = "/art/tier-free.webp";
