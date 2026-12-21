#!/usr/bin/env node
/** Keep the published manual's numerical tables aligned with the product catalog.
 * Generated blocks remain readable Markdown; --check fails on a stale block. */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SKU, REFERRAL_REWARDS } from '../worker/src/commercialization/catalog.js';
const root = fileURLToPath(new URL('../', import.meta.url));
const ts = await import(pathToFileURL(join(root, 'app-v2/node_modules/typescript/lib/typescript.js')));
const configPath = join(root, 'worker/wrangler.jsonc');
const config = ts.parseConfigFileTextToJson(configPath, readFileSync(configPath, 'utf8'));
if (config.error) throw new Error('Cannot read production payment flags');
const vars = config.config.vars;
if (vars.PAY_CREEM_CHECKOUT_ENABLED !== '1' || vars.CREEM_TEST !== '0') {
  throw new Error('Payment availability changed: review public legal disclosures and manual settlement currencies before regenerating.');
}
const cache = join(root, 'app-v2/node_modules/.cache/manual-facts.mjs');
mkdirSync(dirname(cache), { recursive: true });
const { build } = await import(pathToFileURL(join(root, 'app-v2/node_modules/esbuild/lib/main.js')));
await build({ stdin: { contents: 'export { tr } from "./i18n"; export { ACTION_TOTAL } from "./lib/credits"; export { skuName } from "./lib/commercialization-copy";', resolveDir: join(root, 'app-v2/src'), loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: cache, external: ['react'], define: { 'import.meta.env': '{}' }, logLevel: 'error' });
const { tr, ACTION_TOTAL, skuName } = await import(pathToFileURL(cache));
const n = value => value.toLocaleString('en-US');
const price = (s, list = false) => `¥${n(s[list ? 'listCny' : 'cny'])} / $${n(s[list ? 'listUsd' : 'usd'])}`;
const table = (headers, rows) => [headers, headers.map(() => '---'), ...rows].map(row => `| ${row.join(' | ')} |`).join('\n');
let stale = false;
for (const lang of ['zh', 'en']) {
  const zh = lang === 'zh';
  const grant = s => s.family === 'annual' ? (zh ? `全年 ${n(s.credits)}，每月发放 ${n(s.grantCredits)}` : `${n(s.credits)} per year, issued as ${n(s.grantCredits)} each month`) : s.family === 'month' ? (zh ? `每个结算周期 ${n(s.grantCredits)}` : `${n(s.grantCredits)} each billing period`) : n(s.credits);
  const validity = s => zh ? `${s.creditTtlDays} 日${s.recurring ? '／批' : ''}` : `${s.creditTtlDays} days${s.recurring ? ' per lot' : ''}`;
  const headers = zh ? ['方案', '标准价', '方案价', 'Credits', 'Credits 有效期'] : ['Plan', 'Standard price', 'Plan price', 'Credits', 'Credit validity'];
  const blocks = {
    plans: table(headers, ['month', 'annual', 'pass'].map(id => { const s = SKU[id]; return [skuName(lang, id), price(s, true), price(s), grant(s), validity(s)]; })),
    student: table(zh ? ['方案', '人民币学生价（规划）', '美元学生价', 'Credits'] : ['Plan', 'Planned student price (CNY)', 'Student price (USD)', 'Credits'], ['month_student', 'annual_student', 'pass_student'].map(id => { const s = SKU[id]; return [skuName(lang, id), `¥${n(s.cny)}`, `$${n(s.usd)}`, grant(s)]; })),
    extras: table(zh ? ['商品', '标准价', '方案价', 'Credits', '有效期与条件'] : ['Product', 'Standard price', 'Plan price', 'Credits', 'Validity and conditions'], ['topup_1k', 'topup_3k', 'topup_5k', 'refill_300', 'pass_upgrade', 'pass_upgrade_student'].map(id => {
      const s = SKU[id];
      const condition = s.kind === 'upgrade' ? (zh ? `原月度开通后 ${s.upgradeWindowDays} 日内；原开通日起 ${s.entitlementDays} 日到期` : `Within ${s.upgradeWindowDays} days of monthly activation; expires ${s.entitlementDays} days after that activation`) : `${validity(s)}${zh ? "；" : "; "}${s.kind === 'refill' ? (zh ? `有效付费方案且存在操作缺口；每月最多 ${s.maxPerMonth} 次` : `active paid plan and verified shortfall; at most ${s.maxPerMonth} per month`) : (zh ? '须有有效付费方案' : 'active paid plan required')}`;
      const name = s.kind === 'upgrade' ? (zh ? `月度升级通行证${s.studentOnly ? '（学生专享）' : ''}` : `Monthly-to-pass upgrade${s.studentOnly ? ' (student)' : ''}`) : s.kind === 'refill' ? (zh ? '应急补充' : 'Emergency refill') : (zh ? `${n(s.credits)} Credits 加油包` : `${n(s.credits)}-Credit top-up`);
      return [name, price(s, true), price(s), n(s.credits), condition];
    })),
    referrals: table(zh ? ['触发条件', '受邀人', '邀请人', '发放时间'] : ['Trigger', 'Referred user', 'Inviter', 'Issued'], Object.entries(REFERRAL_REWARDS).map(([id, r]) => [id === 'experience' ? (zh ? '首个真实任务' : 'First real task') : skuName(lang, id), n(r.invitee), n(r.inviter), id === 'experience' ? (zh ? '任务完成后' : 'After task completion') : (zh ? '订单有效满 7 日后' : 'After the order remains valid for 7 days')])),
    actions: table(zh ? ['操作', '参考 Credits'] : ['Action', 'Estimated Credits'], ACTION_TOTAL.map(r => [tr(lang, r.k), r.credits === 0 ? (zh ? '免费' : 'Free') : `${n(r.credits)}${r.from ? (zh ? ' 起' : ' and up') : ''}`])),
  };
  const file = join(root, `docs/manual/credits${zh ? '' : '.en'}.md`);
  const old = readFileSync(file, 'utf8');
  let next = old;
  for (const [key, body] of Object.entries(blocks)) {
    const re = new RegExp(`<!-- facts:${key} -->[\\s\\S]*?<!-- /facts:${key} -->`);
    if (!re.test(next)) throw new Error(`${file}: missing facts:${key} block`);
    next = next.replace(re, `<!-- facts:${key} -->\n${body}\n<!-- /facts:${key} -->`);
  }
  if (next !== old) {
    if (process.argv.includes('--check')) { console.error(`Stale manual facts: ${file}`); stale = true; }
    else writeFileSync(file, next);
  }
}
if (stale) process.exit(1);
console.log('Bilingual manual tables match the catalog and action estimates.');
