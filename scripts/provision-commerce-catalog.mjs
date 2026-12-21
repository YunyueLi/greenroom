#!/usr/bin/env node
/**
 * Provision or audit the Greenroom Commercialization V1 catalog in Creem.
 *
 * Safety model:
 * - dry-run is the default;
 * - without a provider key, dry-run is fully offline;
 * - `--apply` is the only mode that sends POST requests;
 * - production writes additionally require `--confirm-production`;
 * - existing tagged resources are reused only when every economic field matches;
 * - mismatches and duplicate identities fail closed instead of being updated in place.
 *
 * Provider API references used by this implementation:
 * - Creem Products API: https://docs.creem.io/api-reference/endpoint/create-product
 */
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { PAID_SKUS, SKU } from "../worker/src/commercialization/catalog.js";

export const CATALOG_TAG = "commercialization-v1";
export const DEFAULT_SUCCESS_URL = "https://greenroom.ungetsu.net/activate?paid=1";
export const DEFAULT_ASSET_ORIGIN = "https://greenroom.ungetsu.net";
// The merchant UI hosts its uploaded cover separately from the product site.
const UPLOADED_COVERS = Object.freeze({
  byok_lifetime: "https://nucn5fajkcc6sgrd.public.blob.vercel-storage.com/byok-272dycGbnhSEBvrrYT6IrBVx7MDlUV.jpg",
});

const ART_FAMILY = Object.freeze({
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
});

const CREEM_NAMES = Object.freeze({
  byok_lifetime: "Greenroom BYOK Lifetime",
  month: "Greenroom Monthly",
  month_student: "Greenroom Monthly — Student",
  annual: "Greenroom Annual",
  annual_student: "Greenroom Annual — Student",
  pass: "Greenroom Graduate Recruitment Season Pass",
  pass_student: "Greenroom Graduate Recruitment Season Pass — Student",
  topup_1k: "Greenroom 1,000-Credit Top-Up",
  topup_3k: "Greenroom 3,000-Credit Top-Up",
  topup_5k: "Greenroom 5,000-Credit Top-Up",
  refill_300: "Greenroom 300-Credit Emergency Refill",
  pass_upgrade: "Greenroom Monthly-to-Recruitment-Season-Pass Upgrade",
  pass_upgrade_student: "Greenroom Monthly-to-Recruitment-Season-Pass Upgrade — Student",
});

const EN_DESCRIPTIONS = Object.freeze({
  byok_lifetime: "Lifetime BYOK access to existing Greenroom core workflows. Model provider charges, hosted models and transcription are separate.",
  month: "Monthly Greenroom access with 1,800 credits per billing period.",
  month_student: "Student monthly Greenroom access with 1,800 credits per billing period. Eligibility verification is required.",
  annual: "Annual Greenroom access with 21,600 credits issued as twelve monthly grants of 1,800 credits.",
  annual_student: "Student annual Greenroom access with 21,600 credits issued as twelve monthly grants of 1,800 credits. Eligibility verification is required.",
  pass: "Ninety days of Greenroom access with 8,500 credits.",
  pass_student: "Student ninety-day Greenroom pass with 8,500 credits. Eligibility verification is required.",
  topup_1k: "A 1,000-credit top-up for an active Greenroom member. Credits remain valid for 180 days.",
  topup_3k: "A 3,000-credit top-up for an active Greenroom member. Credits remain valid for 180 days.",
  topup_5k: "A 5,000-credit top-up for an active Greenroom member. Credits remain valid for 180 days.",
  refill_300: "A contextual 300-credit emergency refill for an eligible active Greenroom member.",
  pass_upgrade: "Upgrade an eligible monthly plan to the ninety-day pass with 6,700 additional credits.",
  pass_upgrade_student: "Upgrade an eligible student monthly plan to the student ninety-day pass with 6,700 additional credits.",
});

const CREEM_REFUND_NOTE = "Refunds may be requested within 7 days if no more than 20% of the Credits issued by this order have been used.";

/* Creem renders product descriptions as Markdown on its hosted checkout. Keep
   the public description useful to a buyer; catalog identity remains in the
   immutable product name and Worker mapping rather than leaking an internal
   marker into checkout copy. */
const CREEM_DESCRIPTIONS = Object.freeze({
  byok_lifetime: `**Your models. Your preparation. One purchase.**

- **Lifetime BYOK access** to existing Greenroom core workflows
- Resume writing, job research, mock interviews and interview assistance
- Bring your own API keys and pay your model provider directly
- No platform Credits included; hosted models and transcription are sold separately
- One-time purchase with no renewal
- Delivered to your signed-in Greenroom account

Refunds may be requested within 7 days of activation. A full refund revokes this license.`,
  month: `**A calm monthly rhythm for focused job-search work.**

- **1,800 Credits** issued every month
- Each grant remains valid for **62 days**
- Renews monthly until canceled
- Delivered to your signed-in Greenroom account

${CREEM_REFUND_NOTE}`,
  month_student: `**The complete monthly plan at the verified student price.**

- **1,800 Credits** issued every month
- Each grant remains valid for **62 days**
- Verified student eligibility is required
- Renews monthly until canceled
- Delivered to your signed-in Greenroom account

${CREEM_REFUND_NOTE}`,
  annual: `**A full year of Greenroom, paced in useful monthly grants.**

- **21,600 Credits** across the year
- **1,800 Credits** issued each month
- Each grant remains valid for **62 days**
- Renews annually until canceled
- Delivered to your signed-in Greenroom account

${CREEM_REFUND_NOTE}`,
  annual_student: `**A full year of Greenroom at the verified student price.**

- **21,600 Credits** across the year
- **1,800 Credits** issued each month
- Each grant remains valid for **62 days**
- Verified student eligibility is required
- Renews annually until canceled
- Delivered to your signed-in Greenroom account

${CREEM_REFUND_NOTE}`,
  pass: `**A focused 90-day runway for an active job search.**

- **8,500 Credits** issued at purchase
- **90 days** of Graduate Recruitment Season Pass access
- One-time purchase with no renewal
- Delivered to your signed-in Greenroom account

${CREEM_REFUND_NOTE}`,
  pass_student: `**A focused 90-day runway at the verified student price.**

- **8,500 Credits** issued at purchase
- **90 days** of Graduate Recruitment Season Pass access
- Verified student eligibility is required
- One-time purchase with no renewal
- Delivered to your signed-in Greenroom account

${CREEM_REFUND_NOTE}`,
  topup_1k: `**Extra Credits for an active Greenroom plan.**

- **1,000 Credits** issued at purchase
- Credits remain valid for **180 days**
- Requires an active Greenroom plan
- One-time purchase with no renewal
- Delivered to your signed-in Greenroom account

${CREEM_REFUND_NOTE}`,
  topup_3k: `**Extra Credits for an active Greenroom plan.**

- **3,000 Credits** issued at purchase
- Credits remain valid for **180 days**
- Requires an active Greenroom plan
- One-time purchase with no renewal
- Delivered to your signed-in Greenroom account

${CREEM_REFUND_NOTE}`,
  topup_5k: `**Extra Credits for an active Greenroom plan.**

- **5,000 Credits** issued at purchase
- Credits remain valid for **180 days**
- Requires an active Greenroom plan
- One-time purchase with no renewal
- Delivered to your signed-in Greenroom account

${CREEM_REFUND_NOTE}`,
  refill_300: `**A small emergency refill when an active plan runs short.**

- **300 Credits** issued at purchase
- Credits remain valid for **30 days**
- Up to two eligible refills per month
- Available only through Greenroom's verified shortfall flow
- One-time purchase with no renewal
- Delivered to your signed-in Greenroom account

${CREEM_REFUND_NOTE}`,
  pass_upgrade: `**Upgrade an eligible monthly plan to the Graduate Recruitment Season Pass.**

- **6,700 additional Credits** issued at purchase
- The 90-day pass is counted from the original monthly purchase date
- Available within the first **7 days** of the monthly plan
- One-time upgrade; monthly renewal stops
- Delivered to your signed-in Greenroom account

${CREEM_REFUND_NOTE}`,
  pass_upgrade_student: `**Upgrade an eligible student monthly plan to the student 90-day pass.**

- **6,700 additional Credits** issued at purchase
- The 90-day pass is counted from the original monthly purchase date
- Available within the first **7 days** of the monthly plan
- Verified student eligibility is required
- One-time upgrade; monthly renewal stops
- Delivered to your signed-in Greenroom account

${CREEM_REFUND_NOTE}`,
});

const ZH_DESCRIPTIONS = Object.freeze({
  byok_lifetime: "一次买断现有核心工作流的 BYOK 使用权；模型费用向服务商支付，托管模型、转写等平台服务另行计费。",
  month: "每个结算周期发放 1,800 Credits，月度权益周期为 31 天。",
  month_student: "每个结算周期发放 1,800 Credits；购买前须完成有效学生资格认证。",
  annual: "年度共 21,600 Credits，按月分十二次发放，每次 1,800 Credits。",
  annual_student: "学生年度共 21,600 Credits，按月分十二次发放；购买前须完成有效学生资格认证。",
  pass: "一次购买获得 90 天权益与 8,500 Credits。",
  pass_student: "学生一次购买获得 90 天权益与 8,500 Credits；购买前须完成有效学生资格认证。",
  topup_1k: "有效会员可购买的 1,000 Credits 加油包，Credits 自发放日起 180 天内有效。",
  topup_3k: "有效会员可购买的 3,000 Credits 加油包，Credits 自发放日起 180 天内有效。",
  topup_5k: "有效会员可购买的 5,000 Credits 加油包，Credits 自发放日起 180 天内有效。",
  refill_300: "仅在系统确认 Credits 余额不足时，向符合条件的有效会员提供 300 Credits 应急补充。",
  pass_upgrade: "符合条件的月度方案可升级为 90 天校招季通行证，并获得额外 6,700 Credits。",
  pass_upgrade_student: "符合条件的学生月度方案可升级为学生 90 天校招季通行证，并获得额外 6,700 Credits。",
});

function entryFor(sku) {
  const spec = SKU[sku];
  if (!spec || !PAID_SKUS.includes(sku)) throw new Error(`Unknown V1 SKU: ${sku}`);
  return spec;
}

function marker(sku) {
  return { greenroom_catalog: CATALOG_TAG, sku };
}

function recurringCycle(spec) {
  if (!spec.recurring) return null;
  return spec.family === "annual"
    ? { interval: "year", frequency: 1 }
    : { interval: "month", frequency: 1 };
}

export function creemDefinition(sku, successUrl = DEFAULT_SUCCESS_URL) {
  const spec = entryFor(sku);
  const catalogReference = `Catalog reference: greenroom-v1/${sku}.`;
  const body = {
    name: CREEM_NAMES[sku],
    description: CREEM_DESCRIPTIONS[sku],
    price: Math.round(spec.usd * 100),
    currency: "USD",
    billing_type: spec.recurring ? "recurring" : "onetime",
    tax_mode: "inclusive",
    tax_category: "saas",
    default_success_url: successUrl,
    image_url: `${DEFAULT_ASSET_ORIGIN}/art/commerce/${ART_FAMILY[sku]}.jpg`,
  };
  if (spec.recurring) body.billing_period = spec.family === "annual" ? "every-year" : "every-month";
  return { sku, name: body.name, marker: catalogReference, body };
}

function jsonEqual(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function show(value) {
  if (value === undefined) return "undefined";
  return JSON.stringify(value);
}

function mismatch(field, actual, expected) {
  return jsonEqual(actual, expected) ? null : `${field}: got ${show(actual)}, expected ${show(expected)}`;
}

function compact(values) {
  return values.filter(Boolean);
}

function canonicalCreemImageUrl(value) {
  const text = String(value || "");
  try {
    const url = new URL(text);
    if (url.origin === "https://creem.io" && url.pathname === "/api/images") {
      return url.searchParams.get("url") || text;
    }
  } catch {
    // Keep the original value so a malformed URL still fails closed below.
  }
  return text;
}

export function creemMismatches(actual, definition) {
  const expected = definition.body;
  // Creem normalizes one-time products to `billing_period: "once"` in API
  // responses even though the create payload must omit `billing_period`.
  // Treat both representations as the same economic configuration.
  const actualBillingPeriod = expected.billing_type === "onetime" && actual?.billing_period === "once"
    ? null
    : actual?.billing_period ?? null;
  return compact([
    mismatch("name", actual?.name, expected.name),
    mismatch("description", actual?.description, expected.description),
    mismatch("price", Number(actual?.price), expected.price),
    mismatch("currency", actual?.currency, expected.currency),
    mismatch("billing_type", actual?.billing_type, expected.billing_type),
    mismatch("billing_period", actualBillingPeriod, expected.billing_period ?? null),
    mismatch("tax_mode", actual?.tax_mode, expected.tax_mode),
    mismatch("tax_category", actual?.tax_category, expected.tax_category),
    mismatch("default_success_url", actual?.default_success_url, expected.default_success_url),
    mismatch("image_url", canonicalCreemImageUrl(actual?.image_url) === UPLOADED_COVERS[definition.sku]
      ? expected.image_url : canonicalCreemImageUrl(actual?.image_url), expected.image_url),
    mismatch("status", actual?.status, "active"),
  ]);
}

function assertProviderId(provider, kind, value) {
  const patterns = provider === "creem"
    ? { product: /^prod_[A-Za-z0-9_-]+$/ }
    : {};
  if (!patterns[kind]?.test(String(value || ""))) {
    throw new Error(`${provider} returned an invalid ${kind} id`);
  }
}

function sameMarker(value, sku) {
  return value?.greenroom_catalog === CATALOG_TAG && value?.sku === sku;
}

function oneOrNone(values, label) {
  if (values.length > 1) throw new Error(`${label}: duplicate provider resources; resolve them before provisioning`);
  return values[0] || null;
}

function failMismatch(provider, sku, resource, differences) {
  if (!differences.length) return;
  throw new Error(`${provider} ${resource} for ${sku} does not match Greenroom V1:\n- ${differences.join("\n- ")}`);
}

export async function reconcileCreem({
  existingProducts = [],
  apply = false,
  createProduct = null,
  successUrl = DEFAULT_SUCCESS_URL,
} = {}) {
  const actions = [];
  const mapping = {};
  for (const sku of PAID_SKUS) {
    const definition = creemDefinition(sku, successUrl);
    const candidates = existingProducts.filter((item) =>
      item?.name === definition.name || String(item?.description || "").includes(definition.marker));
    let product = oneOrNone(candidates, `Creem product ${sku}`);
    if (product) {
      failMismatch("Creem", sku, "product", creemMismatches(product, definition));
      assertProviderId("creem", "product", product.id);
      mapping[sku] = product.id;
      actions.push({ sku, resource: "product", action: "reuse", id: product.id, name: definition.name });
      continue;
    }
    actions.push({ sku, resource: "product", action: "create", id: null, name: definition.name });
    if (!apply) continue;
    if (typeof createProduct !== "function") throw new Error("Creem apply mode requires createProduct");
    product = await createProduct(definition.body);
    failMismatch("Creem", sku, "created product", creemMismatches(product, definition));
    assertProviderId("creem", "product", product.id);
    mapping[sku] = product.id;
    actions[actions.length - 1].id = product.id;
  }
  return { provider: "creem", actions, mapping, complete: Object.keys(mapping).length === PAID_SKUS.length };
}

function redact(value, secret) {
  const text = String(value || "");
  return secret ? text.split(secret).join("[redacted]") : text;
}

async function requestJson(url, { method = "GET", headers = {}, body, secret }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(url, {
      method,
      headers: { Accept: "application/json", ...headers, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const raw = await response.text();
    if (!response.ok) {
      const detail = redact(raw.slice(0, 1_500), secret);
      throw new Error(`${method} ${new URL(url).pathname} failed with ${response.status}${detail ? `: ${detail}` : ""}`);
    }
    try {
      return raw ? JSON.parse(raw) : {};
    } catch {
      throw new Error(`${method} ${new URL(url).pathname} returned invalid JSON`);
    }
  } finally {
    clearTimeout(timer);
  }
}

function creemBase(environment) {
  return environment === "production" ? "https://api.creem.io" : "https://test-api.creem.io";
}

async function listCreemProducts(base, apiKey) {
  const items = [];
  for (let page = 1; page <= 100; page += 1) {
    const url = new URL("/v1/products/search", base);
    url.searchParams.set("page_number", String(page));
    url.searchParams.set("page_size", "100");
    const result = await requestJson(url, { headers: { "x-api-key": apiKey }, secret: apiKey });
    if (!Array.isArray(result.items)) throw new Error("Creem product list returned an invalid items array");
    items.push(...result.items);
    const next = result.pagination?.next_page;
    if (!next || next === page) return items;
    if (!Number.isInteger(Number(next)) || Number(next) <= page) throw new Error("Creem product pagination is invalid");
    page = Number(next) - 1;
  }
  throw new Error("Creem product pagination exceeded 100 pages");
}

function providerKey(provider) {
  return provider === "creem" ? process.env.CREEM_API_KEY || "" : "";
}

function validateKey(provider, environment, key) {
  if (!key) throw new Error(`CREEM_API_KEY is required in apply mode`);
  const valid = provider === "creem" && (environment === "production"
    ? key.startsWith("creem_") && !key.startsWith("creem_test_")
    : key.startsWith("creem_test_"));
  if (!valid) throw new Error(`${provider} API key does not match the selected ${environment} environment`);
}

function validateSuccessUrl(value, environment) {
  let url;
  try { url = new URL(value); } catch { throw new Error("--success-url must be an absolute URL"); }
  const localTest = environment === "test" && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol !== "https:" && !localTest) throw new Error("--success-url must use HTTPS (localhost HTTP is allowed only in test mode)");
  if (environment === "production" && ["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("production success URL cannot use localhost");
  return url.toString();
}

export function parseArgs(argv) {
  const options = {
    provider: "creem",
    environment: "test",
    apply: false,
    confirmProduction: false,
    offline: false,
    json: false,
    help: false,
    successUrl: DEFAULT_SUCCESS_URL,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const take = (name) => {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error(`${name} requires a value`);
      index += 1;
      return value;
    };
    if (arg === "--provider") options.provider = take(arg);
    else if (arg.startsWith("--provider=")) options.provider = arg.slice("--provider=".length);
    else if (arg === "--environment") options.environment = take(arg);
    else if (arg.startsWith("--environment=")) options.environment = arg.slice("--environment=".length);
    else if (arg === "--success-url") options.successUrl = take(arg);
    else if (arg.startsWith("--success-url=")) options.successUrl = arg.slice("--success-url=".length);
    else if (arg === "--apply") options.apply = true;
    else if (arg === "--confirm-production") options.confirmProduction = true;
    else if (arg === "--offline") options.offline = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!["creem"].includes(options.provider)) throw new Error("--provider must be creem");
  if (!["test", "production"].includes(options.environment)) throw new Error("--environment must be test or production");
  if (options.apply && options.offline) throw new Error("--apply and --offline cannot be used together");
  if (options.apply && options.environment === "production" && !options.confirmProduction) {
    throw new Error("production writes require both --apply and --confirm-production");
  }
  options.successUrl = validateSuccessUrl(options.successUrl, options.environment);
  return options;
}

function usage() {
  return `Greenroom Commercialization V1 catalog provisioner

Usage:
  node scripts/provision-commerce-catalog.mjs [options]

Options:
  --provider creem              Provider to audit or provision (default: creem)
  --environment test|production Provider environment (default: test)
  --success-url URL             Creem post-payment return URL
  --offline                     Do not read provider state; render the expected plan only
  --apply                       Create missing resources; never updates existing resources
  --confirm-production          Second confirmation required for production writes
  --json                        Emit machine-readable output
  --help                        Show this help

Credentials are read only from CREEM_API_KEY. They are never printed.
Dry-run is the default. If a credential is absent, dry-run automatically remains offline.`;
}

async function runCreem(options, key) {
  const base = creemBase(options.environment);
  const remote = !!key && !options.offline;
  const existingProducts = remote ? await listCreemProducts(base, key) : [];
  const result = await reconcileCreem({
    existingProducts,
    apply: options.apply,
    successUrl: options.successUrl,
    createProduct: async (body) => requestJson(new URL("/v1/products", base), {
      method: "POST", headers: { "x-api-key": key }, body, secret: key,
    }),
  });
  return { ...result, source: remote ? "provider" : "offline", envVar: "CREEM_CATALOG_JSON" };
}

function outputResult(result) {
  const completeMapping = result.complete ? JSON.stringify(result.mapping) : null;
  return { ...result, envValue: completeMapping };
}

function printHuman(report) {
  const mode = report.apply ? "APPLY" : "DRY RUN";
  console.log(`Greenroom ${CATALOG_TAG} · ${report.environment} · ${mode}`);
  for (const result of Object.values(report.providers)) {
    console.log(`\n${result.provider.toUpperCase()} · ${result.source === "provider" ? "provider state audited" : "offline expected plan"}`);
    for (const action of result.actions) {
      const symbol = action.action === "reuse" ? "=" : "+";
      console.log(`  ${symbol} ${action.action.toUpperCase()} ${action.resource.padEnd(7)} ${action.sku}${action.id ? ` -> ${action.id}` : ""}`);
    }
    if (result.envValue) console.log(`\n${result.envVar}=${result.envValue}`);
    else console.log(`\n${result.envVar} is available only after all ${PAID_SKUS.length} mappings exist.`);
  }
  if (!report.apply) console.log("\nNo provider resources were created or updated.");
}

export async function runCli(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.help) {
    console.log(usage());
    return { help: true };
  }
  const providers = [options.provider];
  if (options.apply) {
    // Validate the credential and audit current state before any provider write.
    for (const provider of providers) validateKey(provider, options.environment, providerKey(provider));
    // Audit every selected provider before the first POST. Each apply pass reads again and
    // revalidates immediately before creating, so this is an additional cross-provider
    // preflight rather than a stale substitute for per-resource checks.
    const auditOptions = { ...options, apply: false };
    for (const provider of providers) {
      const key = providerKey(provider);
      await runCreem(auditOptions, key);
    }
  }
  const report = {
    catalog: CATALOG_TAG,
    environment: options.environment,
    apply: options.apply,
    providers: {},
  };
  for (const provider of providers) {
    const key = providerKey(provider);
    if (key && !options.offline) validateKey(provider, options.environment, key);
    const result = await runCreem(options, key);
    report.providers[provider] = outputResult(result);
  }
  if (options.json) console.log(JSON.stringify(report, null, 2));
  else printHuman(report);
  return report;
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (invokedPath === fileURLToPath(import.meta.url)) {
  runCli().catch((error) => {
    console.error(`Catalog provisioning failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
