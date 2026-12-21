#!/usr/bin/env node
/**
 * Greenroom 商业化 V1 静态卡口。
 *
 * 商品真值只存在于 worker/src/commercialization/catalog.js。前端快照由生成器产出，
 * 支付渠道只负责把 provider product/price id 映射回这里的 SKU。这个检查保护四条边界：
 * 1. 已批准的 V1 价格、Credits、期限与限制没有漂移；
 * 2. 前端展示快照与服务端目录完全同步；
 * 3. 页面覆盖新账号体验、学生价、通行证、订阅、应急补充、邀请奖励、退款与订单管理；
 * 4. Creem 回调先验原始报文，并由服务端商品映射和签名意图确定履约对象。
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  LEGACY_SKUS,
  PAID_SKUS,
  PRIMARY_SKUS,
  SKU,
  STUDENT_SKUS,
  TOPUP_SKUS,
  expectedPaymentMinor,
  publicCatalog,
} from "../worker/src/commercialization/catalog.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts) => readFileSync(join(ROOT, ...parts), "utf8");
const failures = [];
const check = (condition, message, detail = "") => {
  if (!condition) failures.push(`${message}${detail ? ` — ${detail}` : ""}`);
};
const hasAll = (source, needles, message) => {
  for (const needle of needles) check(source.includes(needle), `${message}：缺少 ${needle}`);
};

const approved = {
  byok_lifetime: [0, 0, 0, 0, 68, 9.99, 68, 9.99],
  month: [1_800, 1_800, 62, 31, 89, 24, 109, 29],
  month_student: [1_800, 1_800, 62, 31, 79, 19, 109, 29],
  annual: [21_600, 1_800, 62, 366, 799, 179, 1_068, 288],
  annual_student: [21_600, 1_800, 62, 366, 699, 149, 1_068, 288],
  pass: [8_500, 8_500, 90, 90, 329, 109, 499, 149],
  pass_student: [8_500, 8_500, 90, 90, 269, 89, 499, 149],
  topup_1k: [1_000, 1_000, 180, 0, 99, 19, 139, 24],
  topup_3k: [3_000, 3_000, 180, 0, 179, 49, 327, 72],
  topup_5k: [5_000, 5_000, 180, 0, 279, 79, 545, 120],
  refill_300: [300, 300, 30, 0, 39, 7, 39, 7],
  pass_upgrade: [6_700, 6_700, 90, 90, 240, 85, 240, 85],
  pass_upgrade_student: [6_700, 6_700, 90, 90, 190, 70, 190, 70],
};

check(PAID_SKUS.length === 13, "公开商品必须包含 13 个", PAID_SKUS.join(", "));
check(LEGACY_SKUS.length === 3, "历史履约商品必须保留为 3 个隐藏 SKU", LEGACY_SKUS.join(", "));
check(PRIMARY_SKUS.join(",") === "month,pass,annual", "三项标准主商品顺序错误");
check(STUDENT_SKUS.join(",") === "month_student,pass_student,annual_student", "学生商品清单错误");
check(TOPUP_SKUS.join(",") === "topup_1k,topup_3k,topup_5k", "加油包清单错误");
check(Object.keys(publicCatalog()).every((sku) => !LEGACY_SKUS.includes(sku)), "公开目录泄露了历史商品");

for (const [sku, want] of Object.entries(approved)) {
  const spec = SKU[sku];
  check(!!spec, `服务端目录缺少 ${sku}`);
  if (!spec) continue;
  const got = [
    spec.credits,
    spec.grantCredits,
    spec.creditTtlDays,
    spec.entitlementDays,
    spec.cny,
    spec.usd,
    spec.listCny,
    spec.listUsd,
  ];
  check(got.every((value, index) => value === want[index]), `${sku} 的已批准商业参数发生漂移`, `got=${got.join("/")}`);
  check(expectedPaymentMinor(sku, "CNY") === (spec.cny === null ? null : Math.round(spec.cny * 100)), `${sku} 的人民币收款校验错误`);
  check(expectedPaymentMinor(sku, "USD") === Math.round(spec.usd * 100), `${sku} 的美元收款校验错误`);
  check(expectedPaymentMinor(sku, "USD", 2) === null, `${sku} 允许了多份数量，可能导致超发或超退`);
  check(spec.listCny >= spec.cny && spec.listUsd >= spec.usd, `${sku} 的展示锚点低于实际售价`);
}

for (const family of ["month", "annual", "pass"]) {
  const regular = SKU[family];
  const student = SKU[`${family}_student`];
  check(student.studentOnly, `${family} 学生档未受学生身份限制`);
  check(student.credits === regular.credits && student.grantCredits === regular.grantCredits, `${family} 学生档权益与标准档不一致`);
  check(student.cny < regular.cny && student.usd < regular.usd, `${family} 学生档没有真实优惠`);
}
check(SKU.annual.scheduleGrants === 11 && SKU.annual_student.scheduleGrants === 11, "年度方案必须首发 1,800，随后按月发放 11 次");
check(SKU.refill_300.maxPerMonth === 2 && SKU.refill_300.visibility === "contextual", "应急补充必须只在 Credits 余额不足时出现且每月最多 2 次");
check(SKU.pass_upgrade.upgradeWindowDays === 7 && SKU.pass_upgrade_student.upgradeWindowDays === 7, "月度转通行证窗口必须为 7 天");
check(TOPUP_SKUS.every((sku) => SKU[sku].requiresEntitlement), "加油包必须仅供有效付费权益用户购买");
for (const currency of ["cny", "usd"]) {
  const unit = TOPUP_SKUS.map((sku) => SKU[sku][currency] / SKU[sku].credits);
  check(unit[0] > unit[1] && unit[1] > unit[2], `${currency.toUpperCase()} 加油包每 Credit 单价没有随包量下降`);
}

const generated = spawnSync(process.execPath, [join(ROOT, "scripts", "gen-commerce-catalog.mjs"), "--check"], {
  cwd: ROOT,
  encoding: "utf8",
});
check(generated.status === 0, "前端商品快照与服务端目录不一致", (generated.stderr || generated.stdout || "").trim());

const worker = [
  read("worker", "src", "index.js"),
  read("worker", "src", "payments", "index.js"),
  read("worker", "src", "billing", "credits.js"),
  read("worker", "src", "billing", "gate.js"),
].join("\n");
const configSchema = read("worker", "src", "config", "schema.js");
const wrangler = read("worker", "wrangler.jsonc");
const pricingScreen = read("app-v2", "src", "screens", "Pricing.tsx");
const landing = read("app-v2", "src", "screens", "Landing.tsx");
const pricing = pricingScreen + read("app-v2", "src", "components", "commerce", "PlanSelection.tsx") + read("app-v2", "src", "lib", "use-plan-purchase.ts");
const settings = [
  read("app-v2", "src", "components", "shell", "Settings.tsx"),
  read("app-v2", "src", "components", "settings", "PlanPane.tsx"),
].join("\n");
const activate = read("app-v2", "src", "screens", "Activate.tsx");
const pay = read("app-v2", "src", "lib", "pay.ts");
const paymentUrlPolicy = read("app-v2", "src", "lib", "payment-url-policy.js");
const copy = read("app-v2", "src", "lib", "commercialization-copy.ts");
const i18n = read("app-v2", "src", "i18n.tsx");
const app = read("app-v2", "src", "App.tsx");
const studentUi = read("app-v2", "src", "components", "commercialization", "StudentVerification.tsx");
const studentWorker = [
  read("worker", "src", "commercialization", "student-verification.js"),
  read("worker", "src", "commercialization", "student-verification", "shared.js"),
  read("worker", "src", "commercialization", "student-verification", "institutions.js"),
  read("worker", "src", "commercialization", "student-verification", "application.js"),
  read("worker", "src", "commercialization", "student-verification", "review.js"),
  read("worker", "src", "commercialization", "student-verification", "notifications.js"),
].join("\n");
const studentAutomation = read("worker", "src", "commercialization", "student-verification-automation.js");
const studentMigration = read("worker", "migrations", "0005_student_verification_v2.sql");
const studentAutomationMigration = read("worker", "migrations", "0009_student_verification_automation.sql");
const studentNotificationMigration = read("worker", "migrations", "0010_student_verification_notifications.sql");
const privacyZh = read("docs", "legal", "privacy.md");
const privacyEn = read("docs", "legal", "privacy.en.md");

hasAll(pricing, [
  "month", "pass", "annual", "month_student", "`${plan}_student`",
  "topup_1k", "topup_3k", "topup_5k", "refill_300", "pass_upgrade",
  "StudentVerification", "catalogSpec", "startCheckout", "marketCurrency",
], "定价页未覆盖 V1 商品/入口");
hasAll(pricingScreen, ["<PlanSelection", 'usePlanPurchase("pricing")'], "价目页必须使用共用选择与购买入口");
hasAll(landing, ["<PlanSelection", 'usePlanPurchase("home")'], "首页必须可以直接选择与购买方案");
hasAll(settings, ["StudentVerification", "ReferralPanel", "creditLots", "refillTitle"], "账户方案页未覆盖 V1 权益");
hasAll(activate, ["openPortal", "requestRefund", "issued_credits", "consumed_credits", "eligible"], "订单页缺少订阅或退款闭环");
hasAll(pay, ["COMMERCE_CATALOG", "catalogSpec", "availableSkus", "marketCurrency", "country === \"CN\"", "/api/pay/checkout", "/api/pay/refund", "/api/pay/portal"], "前端付款层未使用统一目录/区域定价/服务端能力状态");
hasAll(pay, ['j?.channel === "creem"', '"portal"'], "客户门户仅接受服务端确认的 Creem 渠道");
hasAll(paymentUrlPolicy, ['channel !== "creem"', "www.creem.io", "url.username", "url.port"], "支付回跳必须限定渠道和 URL 结构");
check(!pricing.includes("Billing region") && !pricing.includes("结算地区"), "公开定价页不应暴露区域币种切换器");
hasAll(copy, ["300 Credits", "14 天", "基础功能，免费使用", "简历编辑、模板、预览与导出", "Core features, free to use", "Resume editing, templates, preview and export", "30 天", "within 7 days"], "商业化双语文案缺少关键承诺");
check(!copy.includes("额度"), "商业化中文文案仍使用旧计费术语“额度”");
check(
  !copy.includes("每 1,000 Credits 单价") && !copy.includes("per 1,000 Credits"),
  "加油包文案不得展示或推导每 1,000 Credits 单价",
);
check(!i18n.includes("未用完的 Credits 不作废"), "校招季通行证文案不得承诺到期 Credits 继续有效");
hasAll(i18n, [
  "通行证权益与未使用的 Credits 同时失效",
  "any unused Credits expire",
], "校招季通行证问答未准确说明 90 天到期边界");
hasAll(copy, [
  "境外院校可使用与学校匹配的机构邮箱自动验证",
  "matching institutional email can be verified automatically",
], "学生优惠文案未准确说明境外院校邮箱自动验证边界");
hasAll(studentUi, [
  "searchStudentInstitutions", "submitStudentApplication", "uploadStudentEvidence",
  "startStudentEmailVerification", "confirmStudentEmailVerification", "MonthField",
  "cm-month-selects", "<Select",
  "application/pdf,image/png,image/jpeg", "school_email_supported",
], "学生资格前端未覆盖学校名录、月份、材料与辅助邮箱流程");
check(!studentUi.includes("type=\"month\""), "学生资格月份不得退回浏览器原生控件，应复用应用 Select 组件");
hasAll(studentWorker, [
  "moe-schools-2026.json", "academic-domain-denylist.json", "institution-token-v1",
  "AES-GCM", "MAX_EVIDENCE_BYTES", "school-email-code-v1", "evidence_count",
  "www.chsi.com.cn", "auto-checking", "manual-review", "review-note-required",
  "studentVerificationNoticeMessage", "processStudentVerificationNotices",
  "application_submitted", "application_verified", "application_rejected",
], "学生资格服务端缺少权威名录、签名选择、加密、限额或人工审核边界");
hasAll(studentMigration, ["student_email_challenge", "student_evidence", "student_verification_audit", "legacy-valid-until-expiry"], "学生资格迁移不完整");
hasAll(studentAutomation, ["classifyChsiReport", "CHSI_BROWSER", "captcha-required", "processStudentVerificationAlerts", "review-overdue"], "学信网自动核验缺少保守匹配、人工降级、提醒或超时闭环");
hasAll(studentAutomationMigration, ["student_verification_job", "lease_until", "review_deadline", "overdue_notified_at", "auto-checking"], "学生自动核验队列迁移不完整");
hasAll(studentNotificationMigration, [
  "student_verification_notice", "application_submitted", "application_verified",
  "application_rejected", "UNIQUE (submission_id,kind)", "next_attempt_at",
], "学生资格状态邮件队列迁移不完整");
for (const art of [
  "student-review-submitted-v1.jpg",
  "student-review-approved-v1.jpg",
  "student-review-update-v1.jpg",
]) {
  check(existsSync(join(ROOT, "app-v2", "public", "email-art", art)), `学生资格邮件缺少素材 ${art}`);
}
hasAll(privacyZh, ["审核完成后 7 日删除", "最迟于提交后 30 日删除", "境外院校申请", "验证码验证成功后自动通过", "仅授权人员可访问"], "中文隐私政策未如实披露学生资格处理");
hasAll(privacyEn, ["deleted seven days after", "no later than 30 days", "outside mainland China", "approved automatically after successful code verification", "accessible only to authorised personnel"], "英文隐私政策未如实披露学生资格处理");
hasAll(app, ["useReferralAttribution", "useReferralAttribution();"], "全站没有接入邀请归因");
check(!/(倒计时|countdown|timeLeft)/i.test(pricing), "定价页出现了不可验证的倒计时促销");

for (const route of [
  "/api/pay/config",
  "/api/pay/checkout",
  "/api/pay/hook/creem",
  "/api/pay/refund",
  "/api/pay/portal",
  "/api/student/institutions",
  "/api/student",
  "/api/student/email/start",
  "/api/student/email/verify",
  "/api/student/evidence",
  "/admin/student/context",
  "/admin/student/evidence",
  "/admin/student/review",
]) check(worker.includes(`route === "${route}"`), `Worker 缺少 ${route}`);

for (const [channel, verify] of [["creem", "creemVerify"]]) {
  const hook = worker.indexOf(`route === "/api/pay/hook/${channel}"`);
  const raw = worker.indexOf("const raw = rawPost ||", hook);
  const verified = worker.indexOf(`${verify}(env, raw, sig)`, raw);
  const parsed = worker.indexOf("JSON.parse(raw)", verified);
  check(hook >= 0 && raw > hook && verified > raw && parsed > verified, `${channel} 回调没有按原始报文 → 验签 → 解析的顺序处理`);
}
check(!/request\.json\s*\(/.test(worker.replace(/\/\*[\s\S]*?\*\//g, "")), "Worker 又直接读取 request.json()，会破坏支付回调原始报文验签");
hasAll(worker, [
  "providerCatalog(env, channel)", "catalogComplete", "verifiedCommerceIntent", "claim_sig",
  "expectedPaymentMinor", "createEligibleCommerceIntent", "paymentUnits",
], "支付履约缺少服务端商品映射、签名意图或金额约束");
check(/function creemSku\([\s\S]*products\[sku\] === pid/.test(worker), "Creem SKU 没有从服务端 product id 映射");
hasAll(configSchema, ["CREEM_CATALOG_JSON", "COMMERCE_SIGNING_SECRET", "PAID_SKUS"], "支付配置 schema 未强制完整 V1 目录");
hasAll(configSchema, ["STUDENT_VERIFICATION_SECRET", "RESEND_API_KEY", "STUDENT_EVIDENCE"], "学生验证配置 schema 未强制密钥、邮件服务或私有材料绑定");
hasAll(wrangler, ["CREEM_CATALOG_JSON"], "wrangler 缺少 V1 支付公开配置");

check(!existsSync(join(ROOT, "app-v2", "src", "screens", "Pay.tsx")), "旧站内支付承载页必须移除");
for (const [name, source] of [["Worker", worker], ["前端支付", pay], ["配置", configSchema], ["部署配置", wrangler]]) {
  check(!/paddle|afdian|爱发电/i.test(source), `${name} 不得恢复已退役支付渠道`);
}

check(!activate.includes("claimOrder") && !i18n.includes("填写订单号"), "退役认领入口和对应指引不得留在产品中");
check(!i18n.includes("Payment is complete. If the credits"), "缺失签名意图的返回页不得宣称支付完成");

if (failures.length) {
  console.error(`商业化 V1 卡口不通过，共 ${failures.length} 处：\n`);
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  process.exit(1);
}

console.log(`商业化 V1 卡口通过：${PAID_SKUS.length} 个公开 SKU、${LEGACY_SKUS.length} 个隐藏履约 SKU，前后端目录与支付安全边界一致。`);
