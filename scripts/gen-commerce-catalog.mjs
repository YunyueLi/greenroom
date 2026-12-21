#!/usr/bin/env node
/*
 * 把 Worker 中的商业化商品目录生成为前端只读兜底数据。
 *
 * 价目页必须在支付渠道尚未接通、公共配置暂时不可达时仍能准确展示价格；但价格又
 * 不能在前后端各维护一份。这个生成物只负责展示，购买资格与可售状态仍完全由
 * /api/pay/config 和 /api/pay/checkout 决定。
 *
 * 用法：node scripts/gen-commerce-catalog.mjs
 *       node scripts/gen-commerce-catalog.mjs --check
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SKU } from "../worker/src/commercialization/catalog.js";

const OUT = fileURLToPath(new URL("../app-v2/src/data/commerce-catalog.generated.ts", import.meta.url));
const CHECK = process.argv.includes("--check");

const publicCatalog = Object.fromEntries(
  Object.entries(SKU)
    .filter(([, spec]) => spec.visibility !== "legacy")
    .map(([id, spec]) => [id, {
      family: spec.family,
      kind: spec.kind,
      visibility: spec.visibility,
      credits: spec.credits,
      grantCredits: spec.grantCredits,
      creditTtlDays: spec.creditTtlDays,
      entitlementDays: spec.entitlementDays,
      recurring: spec.recurring,
      studentOnly: spec.studentOnly,
      requiresEntitlement: spec.requiresEntitlement,
      cny: spec.cny,
      usd: spec.usd,
      listCny: spec.listCny,
      listUsd: spec.listUsd,
      discountKind: spec.discountKind,
      maxPerMonth: spec.maxPerMonth || null,
      upgradeWindowDays: spec.upgradeWindowDays || null,
    }]),
);

const next = [
  "/* 由 scripts/gen-commerce-catalog.mjs 从 Worker 商品目录生成。不要手改。 */",
  "export const COMMERCE_CATALOG = " + JSON.stringify(publicCatalog, null, 2) + " as const;",
  "",
  "export type CommerceSku = keyof typeof COMMERCE_CATALOG;",
  "",
].join("\n");

if (CHECK) {
  let current = "";
  try {
    current = readFileSync(OUT, "utf8");
  } catch {
    console.error("商业化商品目录生成物不存在，请先运行 node scripts/gen-commerce-catalog.mjs。");
    process.exit(1);
  }
  if (current !== next) {
    console.error("前端商业化商品目录与 Worker 不一致，请运行 node scripts/gen-commerce-catalog.mjs 更新。");
    process.exit(1);
  }
  console.log(`商业化商品目录一致：${Object.keys(publicCatalog).length} 个公开 SKU。`);
} else {
  writeFileSync(OUT, next);
  console.log(`已生成 ${Object.keys(publicCatalog).length} 个公开 SKU。`);
}
