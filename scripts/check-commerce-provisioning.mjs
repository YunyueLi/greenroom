#!/usr/bin/env node
import assert from "node:assert/strict";
import { once } from "node:events";
import { PAID_SKUS } from "../worker/src/commercialization/catalog.js";
import { commerceActivationMessage } from "../worker/src/commercialization/commerce-notifications.js";
import { startCommerceEmailPreview } from "./serve-commerce-email-preview.mjs";
import {
  CATALOG_TAG,
  creemDefinition,
  creemMismatches,
  parseArgs,
  reconcileCreem,
} from "./provision-commerce-catalog.mjs";

const checks = [];
function check(name, fn) {
  checks.push([name, fn]);
}

check("只允许 Creem 商品配置", () => {
  assert.equal(parseArgs([]).provider, "creem");
  for (const provider of ["paddle", "afdian", "all"]) assert.throws(() => parseArgs(["--provider", provider]), /provider must be creem/);
});

check("目录固定为十三个 SKU", () => {
  assert.equal(PAID_SKUS.length, 13);
});

check("Creem 月度与年度周期、美元金额及含税模式准确", () => {
  const month = creemDefinition("month");
  const annual = creemDefinition("annual");
  const pass = creemDefinition("pass");
  assert.equal(month.body.price, 2_400);
  assert.equal(month.body.billing_type, "recurring");
  assert.equal(month.body.billing_period, "every-month");
  assert.equal(annual.body.price, 17_900);
  assert.equal(annual.body.billing_period, "every-year");
  assert.equal(pass.body.price, 10_900);
  assert.equal(pass.body.billing_type, "onetime");
  const byok = creemDefinition("byok_lifetime");
  assert.equal(byok.body.price, 999);
  assert.equal(byok.body.billing_type, "onetime");
  assert.match(byok.body.description, /Lifetime BYOK access/);
  assert.match(byok.body.description, /No platform Credits included/);
  assert.equal(pass.body.billing_period, undefined);
  for (const sku of PAID_SKUS) {
    const body = creemDefinition(sku).body;
    assert.equal(body.currency, "USD");
    assert.equal(body.tax_mode, "inclusive");
    assert.equal(body.tax_category, "saas");
    assert.match(body.image_url, /^https:\/\/greenroom\.ungetsu\.net\/art\/commerce\/(monthly|annual|pass|topup|byok)\.jpg$/);
    assert.equal(body.name.includes(" · "), false);
    assert.equal(body.description.includes("Catalog reference:"), false);
    assert.match(body.description, /\n- \*\*/);
    assert.match(body.description, /Refunds may be requested within 7 days/);
  }
});

check("Creem 首次创建与重复执行保持幂等", async () => {
  const products = [];
  let sequence = 0;
  const first = await reconcileCreem({
    existingProducts: products,
    apply: true,
    createProduct: async (body) => {
      const product = { ...body, id: `prod_test_${++sequence}`, status: "active" };
      products.push(product);
      return product;
    },
  });
  assert.equal(first.complete, true);
  assert.equal(first.actions.filter((item) => item.action === "create").length, 13);
  const second = await reconcileCreem({ existingProducts: products });
  assert.equal(second.complete, true);
  assert.equal(second.actions.every((item) => item.action === "reuse"), true);
  assert.deepEqual(second.mapping, first.mapping);
});

check("Creem 经济字段漂移时失败关闭", async () => {
  const definition = creemDefinition("month");
  const product = { ...definition.body, id: "prod_mismatch", status: "active", tax_mode: "exclusive" };
  await assert.rejects(() => reconcileCreem({ existingProducts: [product] }), /tax_mode/);
});

check("Creem 接受一次性商品返回的 once 周期规范化", async () => {
  const definition = creemDefinition("pass");
  const product = {
    ...definition.body,
    id: "prod_onetime_once",
    status: "active",
    billing_period: "once",
  };
  const result = await reconcileCreem({ existingProducts: [product] });
  assert.equal(result.actions.find((item) => item.sku === "pass")?.action, "reuse");
});

check("Creem 接受平台图片代理改写且仍校验原始素材地址", async () => {
  const definition = creemDefinition("month");
  const product = {
    ...definition.body,
    id: "prod_proxied_image",
    status: "active",
    image_url: `https://creem.io/api/images?url=${encodeURIComponent(definition.body.image_url)}`,
  };
  const result = await reconcileCreem({ existingProducts: [product] });
  assert.equal(result.actions.find((item) => item.sku === "month")?.action, "reuse");
});

check("BYOK 专属素材允许已核对的商户上传地址，拒绝其他封面", () => {
  const definition = creemDefinition("byok_lifetime");
  const product = { ...definition.body, status: "active",
    image_url: "https://nucn5fajkcc6sgrd.public.blob.vercel-storage.com/byok-272dycGbnhSEBvrrYT6IrBVx7MDlUV.jpg" };
  assert.deepEqual(creemMismatches(product, definition), []);
  assert.ok(creemMismatches({ ...product, image_url: "https://example.com/wrong.jpg" }, definition).some(item => item.startsWith("image_url:")));
});

check("生产写入需要双重显式确认", () => {
  assert.throws(() => parseArgs(["--environment", "production", "--apply"]), /confirm-production/);
  const options = parseArgs(["--environment", "production", "--apply", "--confirm-production"]);
  assert.equal(options.apply, true);
  assert.equal(options.confirmProduction, true);
});

check("会员开通邮件与本地画廊共用生产模板", async () => {
  for (const sku of PAID_SKUS) {
    const message = commerceActivationMessage(
      { SITE_ORIGIN: "https://greenroom.ungetsu.net" },
      { sku },
    );
    assert.ok(message);
    assert.match(message.subject, /Your Greenroom access is ready/);
    assert.match(message.html, /MEMBERSHIP CONFIRMED/);
    assert.match(message.html, /https:\/\/greenroom\.ungetsu\.net\/art\/commerce\/(monthly|annual|pass|topup|byok)\.jpg/);
    assert.match(message.text, /查看订阅、Credits 有效期、续费与退款/);
    assert.equal(message.html.includes(" · ") || message.text.includes(" · "), false);
  }
  const server = startCommerceEmailPreview({ port: 0 });
  await once(server, "listening");
  const address = server.address();
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    const gallery = await fetch(`${origin}/`);
    assert.equal(gallery.status, 200);
    assert.match(await gallery.text(), /生产投递模板的本地只读验收/);
    const email = await fetch(`${origin}/api/email?sku=annual_student`);
    assert.equal(email.status, 200);
    const content = await email.json();
    assert.match(content.html, /\/art\/commerce\/annual\.jpg/);
    assert.doesNotMatch(content.html, /https:\/\/greenroom\.ungetsu\.net\/art\/commerce\/annual\.jpg/);
    const art = await fetch(`${origin}/art/commerce/annual.jpg`);
    assert.equal(art.status, 200);
    assert.equal(art.headers.get("content-type"), "image/jpeg");
    assert.ok((await art.arrayBuffer()).byteLength > 10_000);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

for (const [name, fn] of checks) {
  await fn();
  console.log(`✓ ${name}`);
}

console.log(`商业化商品配置卡口通过：${checks.length}/${checks.length}`);
