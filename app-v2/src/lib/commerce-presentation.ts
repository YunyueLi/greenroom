import { COMMERCE_CATALOG, type CommerceSku } from "../data/commerce-catalog.generated";

export type CommerceLanguage = "zh" | "en";
export type CommerceVisualFamily = "monthly" | "pass" | "annual" | "topup" | "byok";

const VISUAL_FAMILY: Record<CommerceSku, CommerceVisualFamily> = {
  byok_lifetime: "byok",
  month: "monthly",
  month_student: "monthly",
  annual: "annual",
  annual_student: "annual",
  pass: "pass",
  pass_student: "pass",
  topup_1k: "topup",
  topup_3k: "topup",
  topup_5k: "topup",
  refill_300: "topup",
  pass_upgrade: "pass",
  pass_upgrade_student: "pass",
};

const NAMES: Record<CommerceSku, Record<CommerceLanguage, string>> = {
  byok_lifetime: { zh: "Greenroom BYOK 永久授权", en: "Greenroom BYOK Lifetime" },
  month: { zh: "Greenroom 连续包月", en: "Greenroom Monthly" },
  month_student: { zh: "Greenroom 学生连续包月", en: "Greenroom Student Monthly" },
  annual: { zh: "Greenroom 连续包年", en: "Greenroom Annual" },
  annual_student: { zh: "Greenroom 学生连续包年", en: "Greenroom Student Annual" },
  pass: { zh: "Greenroom 90 天校招季通行证", en: "Greenroom Graduate Recruitment Season Pass" },
  pass_student: { zh: "Greenroom 学生 90 天校招季通行证", en: "Greenroom Graduate Recruitment Season Pass — Student" },
  topup_1k: { zh: "Greenroom 1,000 Credits 加油包", en: "Greenroom 1,000 Credits Top-Up" },
  topup_3k: { zh: "Greenroom 3,000 Credits 加油包", en: "Greenroom 3,000 Credits Top-Up" },
  topup_5k: { zh: "Greenroom 5,000 Credits 加油包", en: "Greenroom 5,000 Credits Top-Up" },
  refill_300: { zh: "Greenroom 300 Credits 应急补充", en: "Greenroom Emergency 300 Credits" },
  pass_upgrade: { zh: "Greenroom 校招季通行证升级", en: "Greenroom Graduate Recruitment Season Pass Upgrade" },
  pass_upgrade_student: { zh: "Greenroom 学生校招季通行证升级", en: "Greenroom Graduate Recruitment Season Pass Upgrade — Student" },
};

function number(value: number) {
  return value.toLocaleString("en-US");
}

function description(sku: CommerceSku, lang: CommerceLanguage): string {
  const spec = COMMERCE_CATALOG[sku];
  if (sku === "byok_lifetime") return lang === "zh"
    ? "一次买断，使用自带模型完成现有核心工作流。模型费用向服务商支付；托管模型与转写等平台服务另行计费。"
    : "One-time access to existing core workflows with your own model. Pay your provider for model use; hosted models and transcription are billed separately.";
  if (lang === "zh") {
    if (sku === "annual" || sku === "annual_student") {
      return `全年共 ${number(spec.credits)} Credits，按月分十二次发放，每次 ${number(spec.grantCredits)} Credits。`;
    }
    if (sku === "month" || sku === "month_student") {
      return `每月发放 ${number(spec.grantCredits)} Credits，每批 Credits 自发放日起 ${spec.creditTtlDays} 天内有效。`;
    }
    if (sku === "pass" || sku === "pass_student") {
      return `一次发放 ${number(spec.grantCredits)} Credits，校招季通行证自购买日起 ${spec.entitlementDays} 天内有效。`;
    }
    if (sku === "pass_upgrade" || sku === "pass_upgrade_student") {
      return `再发放 ${number(spec.grantCredits)} Credits，校招季通行证权益自原月度方案购买日起共 ${spec.entitlementDays} 天。`;
    }
    return `一次发放 ${number(spec.grantCredits)} Credits，自发放日起 ${spec.creditTtlDays} 天内有效。`;
  }
  if (sku === "annual" || sku === "annual_student") {
    return `${number(spec.credits)} Credits per year, issued in twelve monthly grants of ${number(spec.grantCredits)} Credits.`;
  }
  if (sku === "month" || sku === "month_student") {
    return `${number(spec.grantCredits)} Credits each month. Every grant remains valid for ${spec.creditTtlDays} days.`;
  }
  if (sku === "pass" || sku === "pass_student") {
    return `${number(spec.grantCredits)} Credits issued at once, with ${spec.entitlementDays} days of Graduate Recruitment Season Pass access.`;
  }
  if (sku === "pass_upgrade" || sku === "pass_upgrade_student") {
    return `${number(spec.grantCredits)} additional Credits and ${spec.entitlementDays} days of Graduate Recruitment Season Pass access from the original monthly purchase date.`;
  }
  return `${number(spec.grantCredits)} Credits issued at once and valid for ${spec.creditTtlDays} days.`;
}

function billing(sku: CommerceSku, lang: CommerceLanguage): string {
  if (sku === "month" || sku === "month_student") {
    return lang === "zh" ? "按月自动续费，可随时管理或取消" : "Renews monthly until canceled";
  }
  if (sku === "annual" || sku === "annual_student") {
    return lang === "zh" ? "按年自动续费，可随时管理或取消" : "Renews annually until canceled";
  }
  if (sku === "pass_upgrade" || sku === "pass_upgrade_student") {
    return lang === "zh" ? "一次购买，原月度方案停止后续续费" : "One-time purchase; monthly renewal stops";
  }
  return lang === "zh" ? "一次购买，不自动续费" : "One-time purchase; no renewal";
}

function validity(sku: CommerceSku, lang: CommerceLanguage): string {
  if (sku === "byok_lifetime") return lang === "zh" ? "永久授权" : "Lifetime access";
  const spec = COMMERCE_CATALOG[sku];
  if (sku === "month" || sku === "month_student" || sku === "annual" || sku === "annual_student") {
    return lang === "zh" ? `每批 Credits ${spec.creditTtlDays} 天` : `${spec.creditTtlDays} days per Credits grant`;
  }
  if (sku === "pass_upgrade" || sku === "pass_upgrade_student") {
    return lang === "zh" ? `原购买日起共 ${spec.entitlementDays} 天` : `${spec.entitlementDays} days from the original purchase`;
  }
  const days = spec.entitlementDays || spec.creditTtlDays;
  return lang === "zh" ? `自发放日起 ${days} 天` : `${days} days from issue`;
}

export function commercePresentation(sku: CommerceSku, lang: CommerceLanguage) {
  const spec = COMMERCE_CATALOG[sku];
  const visual = VISUAL_FAMILY[sku];
  return {
    sku,
    spec,
    visual,
    name: NAMES[sku][lang],
    description: description(sku, lang),
    billing: billing(sku, lang),
    validity: validity(sku, lang),
    art: `/art/commerce/${visual}.webp`,
    providerArt: `/art/commerce/${visual}.jpg`,
    creditsLabel: sku === "byok_lifetime" ? (lang === "zh" ? "自带模型，按服务商用量付费" : "Model usage billed by your provider") : `${number(spec.grantCredits)} Credits`,
  };
}

export function isCommerceSku(value: unknown): value is CommerceSku {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(COMMERCE_CATALOG, value);
}
