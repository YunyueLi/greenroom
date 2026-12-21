#!/usr/bin/env node
/**
 * 应用内方案页浏览器回归。
 *
 * 测试只在浏览器启动前注入隔离会话，并拦截本机页面发往 Worker 的只读请求；不会
 * 连接真实账号、支付渠道或学生材料服务。生产构建不包含这些数据。
 */
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const requireFromApp = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = requireFromApp("puppeteer-core");
const base = process.argv.find((value) => value.startsWith("http")) || "http://127.0.0.1:4317";
const shotsIndex = process.argv.indexOf("--shots");
const shots = shotsIndex >= 0 ? process.argv[shotsIndex + 1] : null;
const focusPricing = process.argv.includes("--focus-pricing");
const cloudAuth = process.argv.includes("--cloud-auth");
const navigationOnly = process.argv.includes("--navigation-only");
const checkoutRequests = [];
let pricingCountry = "CN";
const focusActions = process.argv.includes("--focus-actions");
const focusUnlimited = process.argv.includes("--focus-unlimited");
const focusStudentModal = process.argv.includes("--focus-student-modal");
const delayCredits = process.argv.includes("--delay-credits");
const requestedViewport = process.argv.includes("--desktop-only")
  ? "desktop"
  : process.argv.includes("--mobile-only") ? "mobile" : null;
if (shots) await mkdir(shots, { recursive: true });

const now = new Date();
const iso = (days) => new Date(now.getTime() + days * 86400000).toISOString();
const credits = {
  balance: 1540,
  tier: "month",
  entitlement: {
    tier: "month",
    expires: iso(25),
    plan: "month",
    provider: "creem",
    subscription_id: "sub_local_preview",
    cancel_at_period_end: 0,
  },
  next_expiry: iso(14),
  lots: [
    { source: "trial", granted: 300, remaining: 300, expires_at: iso(14), created_at: iso(0) },
    { source: "month", granted: 1800, remaining: 1240, expires_at: iso(55), created_at: iso(-5) },
  ],
  student: { status: "none", verified: false },
  grant_new: 300,
  trial_days: 14,
  ledger: [
    { action: "month", amount: 1800, at: iso(-5), balance_after: 1800, ref: "local-preview" },
    { action: "mock", amount: -60, at: iso(-2), balance_after: 1740, ref: "local-preview" },
  ],
};
const freeCredits = {
  ...credits,
  tier: "free",
  entitlement: null,
  next_expiry: iso(14),
  lots: [{ source: "trial", granted: 300, remaining: 300, expires_at: iso(14), created_at: iso(0) }],
  ledger: [{ action: "trial", amount: 300, at: iso(0), balance_after: 300, ref: "local-preview" }],
};
const unlimitedCredits = {
  ...freeCredits,
  balance: 300,
  tier: "unlimited",
  entitlement: null,
};
const studentCredits = {
  ...credits,
  student: {
    status: "verified",
    verified: true,
    institution: "上海交通大学",
    verified_at: iso(-30),
    expires_at: iso(270),
  },
};
let currentCredits = credits;
let anonymousAuth = false;
let delayedCreditsServed = false;
const student = {
  student: {
    status: "none",
    verified: false,
    school_email_supported: false,
    evidence_count: 0,
  },
};
const studentState = (status, extra = {}) => ({
  status,
  verified: status === "verified",
  institution: "Test University Singapore",
  institution_country: "SG",
  enrollment_start_month: "2024-08",
  graduation_month: "2028-06",
  verification_method: "provider",
  school_email_supported: true,
  evidence_count: 0,
  ...extra,
});
const referral = {
  code: "GREENROOM",
  share_url: "https://greenroom.ungetsu.net/?ref=GREENROOM",
  referred: { accepted: 2, experienced: 1 },
  rewards: [],
  earned_credits: 300,
  rules: {
    experience_referrals_per_month: 10,
    paid_referrals_per_month: 10,
    purchase_delay_days: 8,
    rewards: {
      experience: { invitee: 200, inviter: 100 },
      month: { invitee: 300, inviter: 300 },
      pass: { invitee: 500, inviter: 800 },
      annual: { invitee: 1000, inviter: 1500 },
    },
  },
};

const failures = [];
const institutionRequests = [];
const interceptedRequests = [];
const check = (condition, message) => {
  console.log(`${condition ? "  ✓" : "  ✗"} ${message}`);
  if (!condition) failures.push(message);
};

const browser = await puppeteer.launch({
  executablePath: process.env.GR_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: "new",
  args: ["--no-sandbox"],
});

try {
  const page = await browser.newPage();
  const errors = [];
  const failedResponses = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("response", (response) => {
    if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.url()}`);
  });
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  await page.evaluateOnNewDocument((useCloudAuth) => {
    // Embedded product previews inherit the top page's storage and must not
    // replace the signed-out fixture with a synthetic signed-in account.
    if (window.top !== window) return;
    window.__publicScrollTrace = [];
    for (const event of ['scroll','popstate']) window.addEventListener(event,()=>{
      window.__publicScrollTrace.push({event,path:location.pathname,key:history.state?.key,y:scrollY});
      window.__publicScrollTrace = window.__publicScrollTrace.slice(-30);
    });
    const payload = btoa(JSON.stringify({
      sub: "00000000-0000-4000-8000-000000000001",
      email: "preview@greenroom.local",
      exp: 2_000_000_000,
      /* 方案页回归测试的是已完成账号验证后的工作区。明确使用 aal2 测试令牌，
         避免主线 MFA 门禁把商业化回归误导向二次验证页面。 */
      aal: "aal2",
    })).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
    localStorage.setItem("gr_session", JSON.stringify({
      access_token: `eyJhbGciOiJub25lIn0.${payload}.signature`,
      user_id: "00000000-0000-4000-8000-000000000001",
      email: "preview@greenroom.local",
      expires_at: 2_000_000_000,
      ...(useCloudAuth ? {provider:"cloudflare",aal:"aal2"} : {}),
    }));
    /* 本回归从「账号资料已完成首次同步」的稳定工作区开始；账号隔离与首次同步由
       各自的边界测试负责，这里不能让缺少本地 Supabase 构建变量阻塞方案页验收。 */
    localStorage.setItem("gr_owner", JSON.stringify({
      uid: "00000000-0000-4000-8000-000000000001",
      hydrated: true,
    }));
    localStorage.setItem("gr_prefs", JSON.stringify({ lang: "zh", theme: "light" }));
    localStorage.setItem("gr_lang", "zh");
    if (new URLSearchParams(location.search).get("fixture_signed_out") === "1") {
      localStorage.removeItem("gr_session");
      localStorage.removeItem("gr_owner");
    }
  }, cloudAuth);
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/auth/v1/") || url.pathname.startsWith("/rest/v1/") || url.pathname.startsWith("/api/auth/")) {
      interceptedRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
    }
    if (url.pathname === "/api/auth/get-session") {
      const headers = {
        "Access-Control-Allow-Origin": new URL(base).origin,
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
      };
      if (request.method() === "OPTIONS") return request.respond({status:204,headers});
      return request.respond({status:200,contentType:"application/json",headers,body:JSON.stringify(anonymousAuth ? {user:null,session:null} : {
        user:{id:"00000000-0000-4000-8000-000000000001",email:"preview@greenroom.local",name:"Test Candidate"},
        session:{expiresAt:new Date(2_000_000_000_000).toISOString(),mfaVerified:true},
      })});
    }
    /* 生产项目可能通过 Supabase 默认域名或自定义认证域名提供同一个用户端点。
       浏览器回归只拦截精确的 `/auth/v1/user`，不要把域名写死，否则换自定义域名后
       测试会误入真实 MFA 挑战，反而覆盖不到待验收的方案页。 */
    if (url.pathname === "/auth/v1/user") {
      const headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Authorization, Content-Type, apikey",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
      };
      if (request.method() === "OPTIONS") return request.respond({ status: 204, headers });
      return request.respond({
        status: 200,
        contentType: "application/json",
        headers,
        body: JSON.stringify({
          id: "00000000-0000-4000-8000-000000000001",
          email: "preview@greenroom.local",
          app_metadata: {},
          user_metadata: {},
          aal: "aal1",
          factors: [],
        }),
      });
    }
    if (url.pathname.startsWith("/rest/v1/")) {
      const headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Authorization, Content-Type, apikey, Prefer",
        "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
      };
      if (request.method() === "OPTIONS") return request.respond({ status: 204, headers });
      return request.respond({
        status: 200,
        contentType: "application/json",
        headers,
        body: "[]",
      });
    }
    const localWorkerRequest = ["127.0.0.1", "localhost"].includes(url.hostname) &&
      (url.pathname.startsWith("/api/") || url.pathname === "/__local/student/institutions");
    if (url.origin !== "https://greenroom-api.ungetsu.net" && !localWorkerRequest) return request.continue();
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
    };
    if (request.method() === "OPTIONS") return request.respond({ status: 204, headers: cors });
    if (focusPricing && url.pathname === "/api/pay/checkout") {
      const checkout = JSON.parse(request.postData());
      checkoutRequests.push(checkout);
      return request.respond({ status: 409, contentType: "application/json", headers: cors, body: JSON.stringify({ error: checkout.sku === "byok_lifetime" ? "byok-already-owned" : "active-plan-exists" }) });
    }
    const body = url.pathname === "/api/pay/config"
      ? {
          version: "commercialization-v1",
          sku: {},
          country: focusPricing ? pricingCountry : "CN",
          channels: {
            afdian: { live: false, currency: "CNY", url: {}, claim: false, availableSkus: [] },
            creem: { live: focusPricing, currency: "USD", claim: false, availableSkus: focusPricing ? ["byok_lifetime", "month", "pass", "annual", "month_student", "pass_student", "annual_student", "topup_1k", "topup_3k", "topup_5k"] : [] },
            paddle: { live: false, currency: "CNY", claim: false, clientToken: "", availableSkus: [] },
          },
          campaign: null,
        }
      : url.pathname === "/api/credits"
      ? currentCredits
      : url.pathname === "/api/pay/orders"
        ? {
            orders: [{
              id: 1,
              channel: "paddle",
              ext_id: "tx:local-month",
              sku: "month",
              units: 1,
              amount: 89,
              currency: "CNY",
              status: "claimed",
              at: iso(-5),
              claimed_at: iso(-5),
              period_start: iso(-5),
              period_end: iso(25),
              subscription_id: "sub_local_preview",
              refund: {
                status: null,
                requested_at: null,
                issued_credits: 1800,
                consumed_credits: 560,
                eligible: true,
              },
            }],
          }
      : url.pathname === "/api/student"
        ? student
        : url.pathname === "/api/student/institutions" || url.pathname === "/__local/student/institutions"
          ? (() => {
            institutionRequests.push({
              country: url.searchParams.get("country"),
              query: url.searchParams.get("q"),
            });
            return {
              ok: true,
              source_available: true,
              institutions: url.searchParams.get("country") === "SG"
                ? [{
                    id: "012345678",
                    source: "ror-v2",
                    name: "Test University Singapore",
                    country: "SG",
                    country_name: "Singapore",
                    locality: "Singapore",
                    level: "education",
                    school_email_supported: true,
                    school_email_domains: ["test.edu.sg"],
                    institution_token: "local-test-university-singapore",
                  }]
                : [
                    { id: "10248", source: "moe-cn-2026", name: "上海交通大学", country: "CN", country_name: "中国大陆", locality: "上海", level: "本科", school_email_supported: false, school_email_domains: [], institution_token: "local-shanghai-jiao-tong" },
                    { id: "10252", source: "moe-cn-2026", name: "上海理工大学", country: "CN", country_name: "中国大陆", locality: "上海", level: "本科", school_email_supported: false, school_email_domains: [], institution_token: "local-shanghai-ust" },
                    { id: "10254", source: "moe-cn-2026", name: "上海海事大学", country: "CN", country_name: "中国大陆", locality: "上海", level: "本科", school_email_supported: false, school_email_domains: [], institution_token: "local-shanghai-maritime" },
                  ],
            };
          })()
        : url.pathname === "/api/referral"
          ? referral
          : null;
    const response = body
      ? { status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(body) }
      : { status: 404, contentType: "application/json", headers: cors, body: "{}" };
    if (delayCredits && url.pathname === "/api/credits" && !delayedCreditsServed) {
      delayedCreditsServed = true;
      setTimeout(() => void request.respond(response), 2_000);
      return;
    }
    return request.respond(response);
  });

  if (focusPricing) {
    for (const [width, height, lang, country] of (navigationOnly ? [] : [[1440,1000,"zh","CN"],[1440,1000,"zh","US"],[1280,900,"zh","CN"],[1101,900,"en","US"],[960,800,"en","US"],[390,844,"en","CN"],[360,568,"en","US"],[390,844,"zh","CN"]])) {
      pricingCountry = country;
      const expectedPrice = country === "CN" ? "¥68" : "US$9.99";
      await page.setViewport({width, height, deviceScaleFactor: 1});
      await page.goto(base + `/pricing?fixture_case=${width}-${height}-${lang}-${country}#byok`, {waitUntil: "domcontentloaded"});
      await page.waitForSelector("#byok[aria-checked='true']");
      await page.evaluate(lang => {
        localStorage.setItem("gr_lang", lang);
        window.dispatchEvent(new StorageEvent("storage", {key:"gr_lang",newValue:lang}));
      }, lang);
      await page.waitForFunction(lang => document.documentElement.lang.startsWith(lang), {}, lang);
      const layout = await page.evaluate(() => ({
        cards:[...document.querySelectorAll(".cm-plan-card")].map(e=>({id:e.id,width:e.getBoundingClientRect().width})),
        overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
        price:document.querySelector("#byok .cm-plan-price").textContent,
        features:document.querySelectorAll(".cm-scope-card").length,
        completeFeatures:[...document.querySelectorAll(".cm-scope-card")].every(card => card.querySelector('.cm-scope-banner h2') && card.querySelectorAll('li').length === 2 && card.querySelector('a[href^="/app"]')),
        roundedFeatures:[...document.querySelectorAll(".cm-scope-card")].every(card => getComputedStyle(card).borderRadius === '16px'),
        duplicateIntro:document.querySelectorAll(".cm-trial, .cm-product-scope > header").length,
        header:(()=>{const brand=document.querySelector('.lp-mark').getBoundingClientRect(),actions=document.querySelector('.lp-nav-actions').getBoundingClientRect(),nav=document.querySelector('.lp-nav');return {separated:brand.right+8<=actions.left,height:nav.getBoundingClientRect().height,button:document.querySelector('.lp-nav-actions .lp-pill').getBoundingClientRect().height,blur:getComputedStyle(nav).backdropFilter};})(),
      }));
      check(layout.cards.length === 4 && layout.cards[0].id === "byok" && layout.features === 4 && layout.completeFeatures && layout.roundedFeatures && layout.duplicateIntro === 0, `${width}px ${lang}/${country}：四项圆角完整功能卡、自选模型排第一，无重复说明区`);
      check(layout.overflow <= 1 && layout.price.includes(expectedPrice), `${width}px ${lang}/${country}：无页面溢出，独立地区价 ${expectedPrice}`);
      check(layout.header.separated && layout.header.height === 56 && layout.header.button === 36 && layout.header.blur === 'blur(8px)', `${width}px ${lang}/${country}：轻透顶栏比例正确，品牌与操作没有挤压`);
      if ((width === 1440 && country === 'CN') || width === 360) {
        await page.addScriptTag({path:requireFromApp.resolve('axe-core/axe.min.js')});
        const violations = await page.evaluate(async()=> (await axe.run({include:[['.lp-nav'],['.cm-product-scope'],['.cm-checkout-bar']]},{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}})).violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})));
        check(violations.length === 0,`${width}px ${lang}/${country}：顶栏、四项功能卡与购买说明无自动无障碍缺陷${violations.length ? ` ${JSON.stringify(violations)}` : ''}`);
      }
      if(width>1100) check(layout.cards[0].width > layout.cards[1].width * 1.2, `${width}px：当前方案完整展开，其他方案收窄侧转`);
      if (width > 1100) {
        const baselines = await page.evaluate(() => [...document.querySelectorAll('.cm-checkout-plan-name, .cm-checkout-prices > strong, .cm-checkout-details li > span')].map(element => {
          const probe = document.createElement('i');
          probe.style.cssText = 'display:inline-block;width:0;height:0;padding:0;margin:0;vertical-align:baseline';
          element.append(probe);
          const y = probe.getBoundingClientRect().top;
          probe.remove();
          return y;
        }));
        check(baselines.length === 3 && Math.max(...baselines) - Math.min(...baselines) < 1, `${width}px ${lang}/${country}：方案名、成交价与付款说明共用文字基线 (${baselines.map(y=>y.toFixed(1)).join('/')})`);
      }
      if (width > 1100) {
        const clipped = [];
        for (const id of ["byok", "cm-plan-pass", "cm-plan-annual"]) {
          await page.$eval(`#${id}`, e => e.scrollIntoView({block:"center"}));
          await page.click(`#${id}`);
          await page.waitForFunction(() => !document.getAnimations().some(animation => animation.playState === "running" && animation.effect?.target?.closest?.(".cm-plan-grid")));
          clipped.push(...await page.evaluate(() => [...document.querySelectorAll(".cm-plan-card")].flatMap(card => {
            const box = card.getBoundingClientRect();
            const issues = [];
            if (box.left < -1 || box.right > innerWidth + 1) issues.push(`${card.id}:viewport`);
            for (let parent = card.parentElement; parent; parent = parent.parentElement) {
              if (!/^(hidden|clip)$/.test(getComputedStyle(parent).overflowX)) continue;
              const clip = parent.getBoundingClientRect();
              if (box.left < clip.left - 1 || box.right > clip.right + 1) issues.push(`${card.id}:${parent.className}`);
            }
            if (getComputedStyle(card).borderRadius !== "0px") issues.push(`${card.id}:rounded`);
            return issues;
          })));
        }
        check(clipped.length === 0, `${width}px：首张、中间与末张选中时所有直角卡片边缘完整${clipped.length ? ` (${clipped.join(", ")})` : ""}`);
        await page.click("#byok");
      }
      await page.focus("#byok");
      await page.keyboard.press("ArrowLeft");
      await page.waitForSelector("#cm-plan-annual[aria-checked='true']");
      await page.keyboard.press("Home");
      await page.waitForSelector("#byok[aria-checked='true']");
      check(await page.$eval("#byok", e => e === document.activeElement), `${width}px ${lang}/${country}：方向键与 Home 的焦点、选择保持一致`);
      await page.$eval('.cm-segment', e => e.scrollIntoView({block:'center'}));
      await page.click('.cm-segment button:nth-child(2)');
      await page.waitForSelector('.cm-segment button:nth-child(2)[aria-checked="true"]');
      check(await page.$eval('#byok .cm-plan-price', (e,price) => e.textContent.includes(price),expectedPrice), `${width}px ${lang}/${country}：学生价不更改买断商品或地区价格`);
      await page.$eval('.cm-checkout-bar', e => e.scrollIntoView({block:'center'}));
      const before = checkoutRequests.length;
      if(country === "CN") {
        check(await page.$eval('.cm-checkout-bar button',e=>e.disabled) && checkoutRequests.length === before, `${width}px ${lang}：人民币渠道未开放时禁止静默转成美元订单`);
      } else {
        await page.click('.cm-checkout-bar button');
        await page.waitForSelector('.cm-page-error');
        const request = checkoutRequests.at(-1);
        check(request?.sku === "byok_lifetime" && request.channel === "creem" && request.return_path === "/app/settings/model", `${width}px ${lang}/${country}：提交正确商品与模型设置回跳`);
      }
      if (shots) {
        await page.$eval('.cm-plan-grid', e=>e.scrollIntoView({block:"start"}));
        await page.screenshot({path:join(shots,`pricing-byok-${width}-${lang}-${country}.png`),fullPage:false});
      }
      check(await page.$$eval('.cm-topup button', (buttons,cn) => buttons.length === 3 && buttons.every(button => button.disabled === cn && button.textContent.trim().length < 20), country === "CN"), `${width}px ${lang}/${country}：加油包操作简洁，沿用地区与会员购买限制`);
      await page.goto(base + `/?fixture_case=home-${width}-${lang}-${country}#plans`, {waitUntil:"domcontentloaded"});
      await page.waitForSelector('.cm-home-plans #byok[aria-checked="true"]');
      await page.$eval('.cm-home-plans .cm-plan-grid', element=>element.scrollIntoView({block:'center'}));
      await page.evaluate(lang => {
        localStorage.setItem("gr_lang", lang);
        window.dispatchEvent(new StorageEvent("storage", {key:"gr_lang",newValue:lang}));
      }, lang);
      await page.waitForFunction(() => {
        const image = document.querySelector('.cm-home-plans .cm-plan-card[aria-checked="true"] .cm-plan-art img');
        return image?.complete && image.naturalWidth > 0;
      });
      const home = await page.evaluate(() => ({
        plans:[...document.querySelectorAll('.cm-home-plans .cm-plan-card')].map(card=>({id:card.dataset.plan,square:getComputedStyle(card).borderRadius === '0px',price:card.querySelector('.cm-plan-price').textContent})),
        overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
      }));
      check(home.plans.map(p=>p.id).join('|') === 'byok|month|pass|annual' && home.plans.every(p=>p.square) && home.plans[0].price.includes(expectedPrice) && home.overflow <= 1, `${width}px ${lang}/${country}：首页直接展示同源四方案和地区价格`);
      if ((width === 1440 && country === 'CN') || width === 360) {
        await page.addScriptTag({ path: requireFromApp.resolve('axe-core/axe.min.js') });
        const violations = await page.evaluate(async () => (await axe.run({ include: [['.cm-home-plans']] }, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })).violations.map(violation => violation.id));
        check(violations.length === 0, `${width}px：首页方案选择与购买入口无自动无障碍缺陷${violations.length ? ` (${violations.join(', ')})` : ''}`);
      }
      await page.focus('#byok');
      await page.keyboard.press('ArrowLeft');
      await page.waitForSelector('#cm-plan-annual[aria-checked="true"]');
      check(await page.evaluate(()=>location.pathname === '/' && document.querySelector('.cm-checkout-plan-name').textContent === document.querySelector('#cm-plan-annual .cm-plan-name').textContent),`${width}px ${lang}/${country}：首页切换年度方案并更新购买摘要，全程留在首页`);
      await page.keyboard.press('Home');
      await page.waitForSelector('#byok[aria-checked="true"]');
      await page.$eval('.cm-home-plans .cm-segment',e=>e.scrollIntoView({block:'center'}));
      await page.click('.cm-home-plans .cm-segment button:nth-child(2)');
      check(await page.$eval('#byok .cm-plan-price',(e,price)=>e.textContent.includes(price),expectedPrice),`${width}px：首页可切换学生优惠，买断地区价保持不变`);
      await page.$eval('.cm-home-plans .cm-checkout-bar',e=>e.scrollIntoView({block:'center'}));
      const homeBefore = checkoutRequests.length;
      if (country === "CN") {
        check(await page.$eval('.cm-home-plans .cm-checkout-bar button',e=>e.disabled) && checkoutRequests.length === homeBefore,`${width}px：首页人民币渠道不可用时不创建美元订单`);
      } else {
        await page.click('.cm-home-plans .cm-checkout-bar button');
        await page.waitForSelector('.cm-home-plans .cm-page-error');
        const checkout = checkoutRequests.at(-1);
        check(await page.evaluate(()=>location.pathname === '/') && checkout?.sku === 'byok_lifetime' && checkout.channel === 'creem' && checkout.return_path === '/app/settings/model',`${width}px：首页直接提交 BYOK 商品并就地展示结算结果`);
        await page.$eval('.cm-home-plans .cm-segment',e=>e.scrollIntoView({block:'center'}));
        await page.click('.cm-home-plans .cm-segment button:first-child');
        await page.$eval('#cm-plan-month',e=>e.scrollIntoView({block:'center'}));
        await page.click('#cm-plan-month');
        await page.waitForSelector('#cm-plan-month[aria-checked="true"]');
        await page.$eval('.cm-home-plans .cm-checkout-bar',e=>e.scrollIntoView({block:'center'}));
        await page.click('.cm-home-plans .cm-checkout-bar button');
        await page.waitForSelector('.cm-home-plans .cm-page-error');
        check(checkoutRequests.at(-1)?.sku === 'month' && !checkoutRequests.at(-1)?.return_path,`${width}px：首页可以直接提交月度方案，使用相同付款模块`);
        await page.$eval('.cm-home-plans .cm-segment',e=>e.scrollIntoView({block:'center'}));
        await page.click('.cm-home-plans .cm-segment button:nth-child(2)');
        const beforeVerification = checkoutRequests.length;
        await page.$eval('.cm-home-plans .cm-checkout-bar',e=>e.scrollIntoView({block:'center'}));
        await page.click('.cm-home-plans .cm-checkout-bar button');
        await page.waitForSelector('.cm-home-plans .cm-student');
        check(checkoutRequests.length === beforeVerification && await page.evaluate(()=>location.pathname === '/'),`${width}px：首页学生购买就地进入资格验证，不跳转完整价格页或提前下单`);
      }
    }

    currentCredits = freeCredits;
    pricingCountry = "US";
    await page.goto(base + '/pricing?fixture_case=free-topup#byok',{waitUntil:'domcontentloaded'});
    await page.waitForSelector('.cm-topup button');
    await page.waitForFunction(() => document.querySelectorAll('.cm-topup button:disabled').length === 3);
    check(await page.$$eval('.cm-topup button', buttons=>buttons.every(button=>button.disabled)), '无付费权益时加油包保持不可购买，即使地区渠道可用');
    currentCredits = credits;

    for (const width of [1440, 390]) {
      await page.setViewport({width,height:844,deviceScaleFactor:1});
      await page.goto(base + `/?fixture_case=scroll-${width}`,{waitUntil:'domcontentloaded'});
      await page.waitForSelector('.cm-home-plans .cm-plan-selection');
      await page.evaluate(()=>document.fonts.ready);
      await page.$eval('.cm-home-plans .cm-plan-selection',element=>element.scrollIntoView({block:'center'}));
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const homeY = await page.evaluate(()=>scrollY);
      if (width < 900) {
        await page.click('.lp-nav-menu-trigger');
        await page.waitForSelector('.lp-site-menu [href="/pricing"]');
        await page.click('.lp-site-menu [href="/pricing"]');
      } else await page.click('.lp-nav-mid [href="/pricing"]');
      await page.waitForSelector('.cm-price-hero');
      await page.waitForFunction(()=>scrollY < 2);
      check(homeY > 500 && await page.evaluate(()=>scrollY < 2),`${width}px：从首页下部点击价格，独立页面从顶部开始`);
      await page.$eval('.cm-costs',element=>element.scrollIntoView({block:'center'}));
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const priceY = await page.evaluate(()=>scrollY);
      await page.goBack({waitUntil:'domcontentloaded'});
      await page.waitForSelector('.cm-home-plans .cm-plan-selection');
      await page.waitForFunction(y=>Math.abs(scrollY-y)<2,{},homeY);
      check(true,`${width}px：后退恢复首页原来的滚动位置`);
      await page.goForward({waitUntil:'domcontentloaded'});
      await page.waitForSelector('.cm-costs');
      try { await page.waitForFunction(y=>Math.abs(scrollY-y)<2,{},priceY); }
      catch (error) { console.error('Forward scroll diagnostic',await page.evaluate(expected=>({expected,actual:scrollY,trace:window.__publicScrollTrace}),priceY)); throw error; }
      check(true,`${width}px：前进恢复价格页自己的滚动位置`);
      await page.reload({waitUntil:'domcontentloaded'});
      await page.waitForSelector('.cm-costs');
      await page.waitForFunction(y=>Math.abs(scrollY-y)<2,{},priceY);
      check(true,`${width}px：刷新后仍恢复当前价格页的位置`);
      await page.click('.lp-mark');
      await page.waitForSelector('.lp-hero');
      await page.waitForFunction(()=>scrollY < 2);
      check(true,`${width}px：普通导航回首页重新从顶部开始`);
      await page.goto(base + `/pricing?fixture_case=anchor-${width}#cm-plan-pass`,{waitUntil:'domcontentloaded'});
      await page.waitForSelector('#cm-plan-pass[aria-checked="true"]');
      await page.waitForFunction(()=>{
        const card=document.querySelector('#cm-plan-pass');
        const top=card.getBoundingClientRect().top;
        const header=document.querySelector('.lp-nav').getBoundingClientRect().bottom;
        return top>=header && top<header+40;
      });
      check(true,`${width}px：方案深链定位到顶栏下方，并选中对应方案`);
      if (width < 900) {
        const before = await page.evaluate(()=>scrollY);
        await page.focus('#cm-plan-pass');
        await page.keyboard.press('ArrowRight');
        await page.waitForSelector('#cm-plan-annual[aria-checked="true"]');
        try { await page.waitForFunction(()=>{
          const deck=document.querySelector('.cm-plan-grid').getBoundingClientRect(),card=document.querySelector('#cm-plan-annual').getBoundingClientRect();
          return Math.abs(card.left+card.width/2-deck.left-deck.width/2)<2;
        },{timeout:5000}); }
        catch (error) { console.error('Deck scroll diagnostic',await page.evaluate(()=>{
          const deck=document.querySelector('.cm-plan-grid'),card=document.querySelector('#cm-plan-annual');
          return {scrollY,scrollLeft:deck.scrollLeft,scrollWidth:deck.scrollWidth,deck:deck.getBoundingClientRect().toJSON(),card:card.getBoundingClientRect().toJSON(),padding:getComputedStyle(deck).padding,offsets:[deck.offsetLeft,card.offsetLeft],selected:card.getAttribute('aria-checked')};
        })); throw error; }
        check(await page.evaluate(y=>Math.abs(scrollY-y)<2,before),'手机：方案横向切换只滚动卡片区域，不带动整页');
      }
    }

    if (!navigationOnly) {
      currentCredits = { ...freeCredits, byok: { allowed: true, source: "lifetime" } };
      await page.goto(base + '/?fixture_case=home-owned#plans', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.cm-home-plans .cm-checkout-bar a[href="/app/settings/model"]');
      check(await page.$eval('.cm-home-plans .cm-checkout-bar', element => !element.querySelector('button')), '首页已购 BYOK 直接进入模型设置，避免重复购买');
      currentCredits = credits;

      anonymousAuth = true;
      await page.goto(base + '/?fixture_signed_out=1#plans', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.cm-home-plans #byok[aria-checked="true"]');
      await page.waitForSelector('.cm-home-plans .cm-checkout-bar button:not([disabled])');
      await page.focus('#byok');
      await page.keyboard.press('End');
      await page.waitForSelector('.cm-home-plans #cm-plan-annual[aria-checked="true"]');
      await page.$eval('.cm-home-plans .cm-segment', element => element.scrollIntoView({ block: 'center' }));
      await page.click('.cm-home-plans .cm-segment button:nth-child(2)');
      await page.waitForSelector('.cm-home-plans .cm-student a[href^="/login?next="]');
      check(await page.$eval('.cm-home-plans .cm-student a[href^="/login?next="]', element => new URL(element.href).searchParams.get('next') === '/?student=1&plan=annual#plans'), '首页学生验证的登录入口也保留当前首页方案');
      await page.$eval('.cm-home-plans .cm-checkout-bar', element => element.scrollIntoView({ block: 'center' }));
      const beforeLogin = checkoutRequests.length;
      await page.click('.cm-home-plans .cm-checkout-bar button');
      await page.waitForFunction(() => location.pathname === '/login');
      const destination = await page.evaluate(() => new URLSearchParams(location.search).get('next'));
      check(destination === '/?student=1&plan=annual#plans' && checkoutRequests.length === beforeLogin, '首页未登录购买保留年度方案和学生选项，先登录且不创建订单');
      anonymousAuth = false;
      const returnUrl = new URL(destination, base);
      returnUrl.searchParams.set('fixture_case', 'home-login-return');
      await page.goto(returnUrl.href, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.cm-home-plans #cm-plan-annual[aria-checked="true"]');
      check(await page.$eval('.cm-home-plans .cm-segment button:nth-child(2)', element => element.getAttribute('aria-checked') === 'true'), '登录回跳目标恢复首页方案与学生选项');
    }

  } else {
  const verifyUnlimitedCurrentPage = async (name) => {
    await page.waitForSelector(".set-plan-unlimited .set-plan-selection-status", { timeout: 12_000 });
    const result = await page.evaluate(() => ({
      status: document.querySelector(".set-plan-selection-status")?.textContent?.replace(/\s+/g, " ").trim(),
      selectionCopy: document.querySelector(".set-plan-selection-copy")?.textContent?.replace(/\s+/g, " ").trim(),
      topups: document.querySelectorAll(".cm-app-topup-card").length,
      planCards: document.querySelectorAll(".set-plan-card").length,
      renewalButtons: document.querySelectorAll(".cm-account .btn").length,
      disabledPlanActions: document.querySelectorAll(".set-plan-selection .btn:disabled").length,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));
    check(
      result.status?.includes("无限使用权益已生效") &&
        result.selectionCopy?.includes("无需再购买方案或 Credits 加油包"),
      `${name}：无限权益账号明确显示当前权益，不再伪装成另一档付费方案`,
    );
    check(
      result.topups === 0 && result.planCards === 0 && result.renewalButtons === 0 && result.disabledPlanActions === 0,
      `${name}：无限权益账号不展示不可购买的方案卡、加油包、续费或死按钮`,
    );
    check(result.overflow <= 1, `${name}：无限权益状态下页面无横向溢出`);
    if (shots) await page.screenshot({ path: join(shots, `plan-settings-unlimited-${name}.png`), fullPage: true });
  };
  const verifyUnlimitedState = async (name) => {
    currentCredits = unlimitedCredits;
    await page.goto(base + "/app/settings/plan", { waitUntil: "domcontentloaded" });
    await verifyUnlimitedCurrentPage(name);
  };

  const openStudentVerificationInSettingsModal = async () => {
    student.student = studentState("none");
    currentCredits = credits;
    await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
    await page.goto(base + "/app", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".rail-profile", { timeout: 12_000 });
    await page.click(".rail-profile");
    await page.waitForSelector(".menu-profile", { timeout: 3_000 });
    const openedSettings = await page.evaluate(() => {
      const item = [...document.querySelectorAll(".menu-profile .menu-item")]
        .find((element) => element.textContent?.trim() === "设置");
      if (!(item instanceof HTMLElement)) return false;
      item.click();
      return true;
    });
    if (!openedSettings) throw new Error("账号菜单中找不到设置入口");
    await page.waitForSelector(".set", { timeout: 3_000 });
    const openedPlan = await page.evaluate(() => {
      const item = [...document.querySelectorAll(".set-nav-item")]
        .find((element) => element.textContent?.includes("订阅与 Credits"));
      if (!(item instanceof HTMLElement)) return false;
      item.click();
      return true;
    });
    if (!openedPlan) throw new Error("设置弹窗中找不到订阅与 Credits");
    await page.waitForSelector(".cm-plan-destinations", { timeout: 12_000 });
    await page.click(".cm-plan-destination:nth-child(2)");
    await page.waitForSelector(".set .cm-student-form", { timeout: 3_000 });
  };

  const verifyStudentModalSelectors = async () => {
    await openStudentVerificationInSettingsModal();
    const countryAlignment = await page.evaluate(() => {
      const country = document.querySelector(".set .cm-region-field .search-select-trigger")?.getBoundingClientRect();
      const enrollment = document.querySelector(".set .cm-study-dates .cm-month-field")?.getBoundingClientRect();
      if (!country || !enrollment) return null;
      return {
        leftDelta: Math.abs(country.left - enrollment.left),
        widthDelta: Math.abs(country.width - enrollment.width),
      };
    });
    check(
      !!countryAlignment && countryAlignment.leftDelta < 1 && countryAlignment.widthDelta < 1,
      "设置弹窗：国家选择框与入学月份列严格对齐",
    );

    await page.click(".set .cm-region-field .search-select-trigger");
    await page.waitForSelector(".search-select-popover", { timeout: 3_000 });
    if (shots) {
      await new Promise((resolve) => setTimeout(resolve, 220));
      await page.screenshot({ path: join(shots, "plan-settings-student-modal-country.png"), fullPage: false });
    }
    const countrySurface = await page.evaluate(() => {
      const popover = document.querySelector(".search-select-popover");
      const list = document.querySelector(".search-select-list");
      const box = list?.getBoundingClientRect();
      const hit = box && document.elementFromPoint(box.left + box.width / 2, box.top + Math.min(48, box.height / 2));
      return {
        bodyPointerEvents: getComputedStyle(document.body).pointerEvents,
        popoverPointerEvents: popover ? getComputedStyle(popover).pointerEvents : "missing",
        hitInside: !!hit?.closest(".search-select-popover"),
      };
    });
    check(
      countrySurface.popoverPointerEvents !== "none" && countrySurface.hitInside,
      `设置弹窗：国家下拉位于可点击表面（body=${countrySurface.bodyPointerEvents}, popover=${countrySurface.popoverPointerEvents}）`,
    );

    const beforeScroll = await page.$eval(".search-select-list", (element) => element.scrollTop);
    await page.hover(".search-select-list");
    await page.mouse.wheel({ deltaY: 720 });
    await new Promise((resolve) => setTimeout(resolve, 120));
    const afterScroll = await page.$eval(".search-select-list", (element) => element.scrollTop);
    check(afterScroll > beforeScroll, "设置弹窗：国家列表可用鼠标或触控板滚动");

    await page.$eval(".search-select-list", (element) => { element.scrollTop = 0; });
    const firstCountry = await page.$eval(".search-select-option", (element) => element.textContent?.trim() ?? "");
    await page.click(".search-select-option");
    const countryChanged = await page.waitForFunction(
      (label) => document.querySelector(".set .cm-region-field .search-select-trigger")?.textContent?.trim().includes(label),
      { timeout: 1_500 },
      firstCountry.replace(/[A-Z]{2}$/, "").trim(),
    ).then(() => true, () => false);
    check(countryChanged, "设置弹窗：国家选项可点击并更新当前值");

    const monthSelectors = [...await page.$$(".set .cm-study-dates .sel")];
    check(monthSelectors.length === 4, "设置弹窗：入学与毕业年月四个选择器均存在");
    for (let index = 0; index < monthSelectors.length; index += 1) {
      const trigger = (await page.$$(".set .cm-study-dates .sel"))[index];
      const before = await trigger.evaluate((element) => element.textContent?.trim() ?? "");
      await trigger.click();
      await page.waitForSelector(".menu:not(.search-select-popover) [role='menuitemradio']", { timeout: 3_000 });
      const surfaceReady = await page.waitForFunction(() => {
        const menu = document.querySelector(".menu:not(.search-select-popover)");
        const item = [...(menu?.querySelectorAll("[role='menuitemradio']") ?? [])]
          .find((candidate) => {
            const rect = candidate.getBoundingClientRect();
            return rect.bottom > 0 && rect.top < window.innerHeight;
          });
        const box = item?.getBoundingClientRect();
        if (!(menu instanceof HTMLElement) || !(item instanceof HTMLElement) || !box) return false;
        const hit = box && document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return getComputedStyle(menu).pointerEvents !== "none"
          && getComputedStyle(item).pointerEvents !== "none"
          && !!hit?.closest(".menu:not(.search-select-popover)");
      }, { timeout: 1_500 }).then(() => true, () => false);
      const menuSurface = await page.evaluate((selectorIndex) => {
        const menu = document.querySelector(".menu:not(.search-select-popover)");
        const trigger = [...document.querySelectorAll(".set .cm-study-dates .sel")][selectorIndex];
        const item = [...(menu?.querySelectorAll("[role='menuitemradio']") ?? [])]
          .find((candidate) => {
            const rect = candidate.getBoundingClientRect();
            return rect.bottom > 0 && rect.top < window.innerHeight;
          });
        const box = item?.getBoundingClientRect();
        const hit = box && document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return {
          pointerEvents: menu ? getComputedStyle(menu).pointerEvents : "missing",
          hitInside: !!hit?.closest(".menu:not(.search-select-popover)"),
          hit: hit ? hit.outerHTML.slice(0, 180) : "none",
          itemPointerEvents: item ? getComputedStyle(item).pointerEvents : "missing",
          wrapperPointerEvents: menu?.parentElement ? getComputedStyle(menu.parentElement).pointerEvents : "missing",
          setPointerEvents: menu?.closest(".set") ? getComputedStyle(menu.closest(".set")).pointerEvents : "missing",
          widthDelta: menu instanceof HTMLElement && trigger instanceof HTMLElement
            ? Math.abs(menu.offsetWidth - trigger.offsetWidth)
            : null,
          menuRect: menu ? JSON.stringify(menu.getBoundingClientRect().toJSON()) : "missing",
          itemRect: box ? JSON.stringify(box.toJSON()) : "missing",
        };
      }, index);
      if (shots && index === 0) {
        await page.screenshot({ path: join(shots, "plan-settings-student-modal-year.png"), fullPage: false });
      }
      check(
        surfaceReady,
        `设置弹窗：第 ${index + 1} 个年月菜单位于可点击表面`,
      );
      check(
        menuSurface.widthDelta !== null && menuSurface.widthDelta < 1,
        `设置弹窗：第 ${index + 1} 个年月菜单与触发框严格等宽（差 ${menuSurface.widthDelta ?? "missing"}px）`,
      );
      if (!surfaceReady) {
        console.error(`    set=${menuSurface.setPointerEvents}; menu=${menuSurface.pointerEvents}; item=${menuSurface.itemPointerEvents}; wrapper=${menuSurface.wrapperPointerEvents}; hit=${menuSurface.hit}; menuRect=${menuSurface.menuRect}; itemRect=${menuSurface.itemRect}`);
      }
      const targetIndex = await page.evaluate((previous) => {
        const items = [...document.querySelectorAll(".menu:not(.search-select-popover) [role='menuitemradio']")];
        return items.findIndex((candidate) => {
          const rect = candidate.getBoundingClientRect();
          return candidate.textContent?.trim() !== previous
            && rect.bottom > 0
            && rect.top < window.innerHeight;
        });
      }, before);
      const choices = await page.$$(".menu:not(.search-select-popover) [role='menuitemradio']");
      if (targetIndex >= 0) await choices[targetIndex].click();
      await page.waitForSelector(".menu:not(.search-select-popover)", { hidden: true, timeout: 3_000 });
      const after = await (await page.$$(".set .cm-study-dates .sel"))[index]
        .evaluate((element) => element.textContent?.trim() ?? "");
      check(targetIndex >= 0 && after !== before, `设置弹窗：第 ${index + 1} 个年月选择器可用真实点击更新当前值`);
    }
  };

  if (focusStudentModal) {
    await verifyStudentModalSelectors();
  } else {

  const viewports = [["desktop", 1440, 1000], ["mobile", 390, 844]]
    .filter(([name]) => !requestedViewport || name === requestedViewport);
  for (const [name, width, height] of viewports) {
    student.student = studentState("none");
    currentCredits = focusUnlimited ? unlimitedCredits : credits;
    await page.setViewport({
      width,
      height,
      deviceScaleFactor: 1,
      hasTouch: name === "mobile",
      isMobile: name === "mobile",
    });
    await page.goto(base + "/app/settings/plan", { waitUntil: "domcontentloaded" });
    try {
      await page.waitForSelector(".cm-settings-plan", { timeout: 12_000 });
    } catch (error) {
      const diagnostic = await page.evaluate(() => ({
        href: location.href,
        title: document.title,
        body: document.body.innerText.slice(0, 1_000),
      }));
      console.error(`方案页未完成加载：${JSON.stringify({ diagnostic, errors, failedResponses, interceptedRequests })}`);
      throw error;
    }
    await page.waitForSelector(".set-plan-selector");
    await page.waitForSelector(".cm-plan-destinations");
    if (focusUnlimited) {
      if (delayCredits) {
        await page.waitForSelector(".set-plan-benefits-pending", { timeout: 12_000 });
        const pending = await page.evaluate(() => ({
          copy: document.querySelector(".set-plan-benefits-pending")?.textContent?.replace(/\s+/g, " ").trim(),
          planCards: document.querySelectorAll(".set-plan-card").length,
          topups: document.querySelectorAll(".cm-app-topup-card").length,
          planLabel: document.querySelector(".cm-account-plan")?.textContent?.replace(/\s+/g, " ").trim(),
        }));
        check(
          pending.copy?.includes("正在核对账号权益") && pending.planLabel?.includes("正在核对账号权益"),
          `${name}：权益请求完成前明确展示核对状态，不把未知账号误报为免费方案`,
        );
        check(
          pending.planCards === 0 && pending.topups === 0,
          `${name}：权益请求完成前不展示可能无效的购买方案或加油包入口`,
        );
        if (shots) await page.screenshot({ path: join(shots, `plan-settings-benefits-loading-${name}.png`), fullPage: true });
      }
      await verifyUnlimitedCurrentPage(name);
      continue;
    }
    await page.waitForFunction(() => {
      const image = document.querySelector(".set-plan-card.is-selected img");
      return image instanceof HTMLImageElement && image.naturalWidth > 0;
    });
    await new Promise((resolve) => setTimeout(resolve, 1_400));
    const result = await page.evaluate(() => ({
      title: document.title,
      plans: document.querySelectorAll(".set-plan-card").length,
      selected: document.querySelectorAll(".set-plan-card.is-selected").length,
      selectedArtLoaded: document.querySelector(".set-plan-card.is-selected img")?.naturalWidth > 0,
      renewalButtons: document.querySelectorAll(".cm-account .btn").length,
      topups: document.querySelectorAll(".cm-app-topup-card").length,
      topupActionCopies: [...document.querySelectorAll(".cm-app-topup-card small")]
        .map((element) => element.textContent?.trim()),
      destinations: document.querySelectorAll(".cm-plan-destination").length,
      creditDetails: document.querySelectorAll(".cm-credit-details").length,
      studentPanels: document.querySelectorAll(".cm-student").length,
      referralPanels: document.querySelectorAll(".cm-referral").length,
      websiteLinks: document.querySelectorAll('.cm-plan-site-link[href="/pricing"]').length,
      accountButtonContained: (() => {
        const account = document.querySelector(".cm-account")?.getBoundingClientRect();
        const button = document.querySelector(".cm-account .btn")?.getBoundingClientRect();
        return !!account && !!button && button.left >= account.left - 1 && button.right <= account.right + 1;
      })(),
      nextExpiryLabel: document.querySelector(".cm-account-expiry")?.parentElement?.querySelector("dt")?.textContent?.trim(),
      nextExpiryCredits: document.querySelector(".cm-account-expiry strong")?.textContent?.trim(),
      nextExpiryDate: document.querySelector(".cm-account-expiry time")?.textContent?.trim(),
      nextExpiryCopy: document.querySelector(".cm-account-expiry")?.textContent?.replace(/\s+/g, " ").trim(),
      listPrices: [...document.querySelectorAll(".set-plan-card-list-price")].map((element) => element.textContent?.trim()),
      prices: [...document.querySelectorAll(".set-plan-card-price")].map((element) => element.textContent?.trim()),
      priceOpacity: [...document.querySelectorAll(".set-plan-card-price")]
        .map((element) => Number.parseFloat(getComputedStyle(element).opacity)),
      savings: document.querySelectorAll(".set-plan-card-saving").length,
      hasOverlongStrikeElement: [...document.querySelectorAll(".set-plan-card-list-price")].some((element) =>
        getComputedStyle(element, "::after").content !== "none"),
      body: document.body.innerText,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));
    check(result.title === "订阅与 Credits — Greenroom", `${name}：显示应用内方案页标题（${result.title}）`);
    check(result.plans === 3 && result.selected === 1 && result.selectedArtLoaded, `${name}：已付费用户保留完整三档方案素材与当前方案状态`);
    check(result.renewalButtons === 1 && result.topups === 3, `${name}：续费管理并入权益概览，会员加油包按付费状态呈现`);
    check(
      result.topupActionCopies.length === 3 && result.topupActionCopies.every((copy) => copy === "购买加油包"),
      `${name}：每张会员加油包卡片均有明确购买动作，不再表现为无响应的静态信息`,
    );
    check(result.accountButtonContained, `${name}：管理续费按钮完整收在权益概览卡片内`);
    check(
      result.nextExpiryLabel === "最近到期" && result.nextExpiryCredits === "300 Credits" &&
        !!result.nextExpiryDate && !result.nextExpiryCopy?.includes("·"),
      `${name}：最近到期同时显示对应的 300 Credits 与日期，且不使用点串分隔`,
    );
    check(
      result.prices.join("|") === "¥89|¥329|¥799" &&
        result.listPrices.join("|") === "¥109|¥499|¥1,068" &&
        result.priceOpacity.every((value) => value >= 0.99) &&
        result.savings === 3 && !result.hasOverlongStrikeElement,
      `${name}：三档方案展示原价、成交价与节省金额，删除线只作用于原价数字`,
    );
    check(result.destinations === 3 && result.creditDetails === 0 && result.studentPanels === 0 && result.referralPanels === 0, `${name}：主页面仅保留三个二级入口，不再平铺 Credits 明细、学生认证与邀请奖励`);
    check(result.websiteLinks === 1, `${name}：应用内方案页提供官网完整方案入口`);
    if (shots) await page.screenshot({ path: join(shots, `plan-settings-${name}.png`), fullPage: true });
    check(!result.body.includes("申请资格"), `${name}：不向申请人展示可由服务端判定的资格类别`);
    check(result.body.includes("Credits") && !result.body.includes("额度"), `${name}：商业化计量统一使用 Credits`);
    check(!result.body.includes("/ 1,000 Credits"), `${name}：加油包不向用户展示机械的单位价格计算`);
    check(result.overflow <= 1, `${name}：页面无横向溢出`);

    await page.click(".cm-app-topup-card:first-child");
    await page.waitForSelector(".cm-app-topups .cm-error", { timeout: 3_000 });
    const topupFailure = await page.$eval(".cm-app-topups .cm-error", (element) => element.textContent?.trim());
    check(
      topupFailure === "当前地区的结算渠道暂时不可用。",
      `${name}：结算渠道不可用时在所点击的加油包下方就地反馈，而不是静默或跳到页面顶部`,
    );

    if (focusActions) {
      continue;
    }

    await page.$eval(".cm-plan-destinations", (element) => element.scrollIntoView({ block: "center" }));
    await page.waitForFunction(() => (document.querySelector(".shell-surface")?.scrollTop || 0) > 120);
    const overviewScroll = await page.$eval(".shell-surface", (element) => element.scrollTop);
    await page.click(".cm-plan-destination:first-child");
    await page.waitForFunction(() => location.pathname.endsWith("/app/settings/plan/credits"));
    await page.locator(".set-page-back").click();
    await page.waitForFunction(() => location.pathname.endsWith("/app/settings/plan"));
    await page.waitForSelector(".cm-plan-destinations");
    const restoredByControl = await page.$eval(".shell-surface", (element) => element.scrollTop);
    // A transient inline checkout error disappears on return. The shorter page
    // can have a lower maximum scroll position; browsers correctly clamp to it.
    const controlTarget = await page.$eval(".shell-surface", (element, before) => Math.min(before, element.scrollHeight - element.clientHeight), overviewScroll);
    check(Math.abs(restoredByControl - controlTarget) <= 4, `${name}：二级页返回组件恢复主页面原滚动位置`);

    await page.click(".cm-plan-destination:first-child");
    await page.waitForFunction(() => location.pathname.endsWith("/app/settings/plan/credits"));
    await page.goBack({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(".cm-plan-destinations");
    const restoredByBrowser = await page.$eval(".shell-surface", (element) => element.scrollTop);
    const browserTarget = await page.$eval(".shell-surface", (element, before) => Math.min(before, element.scrollHeight - element.clientHeight), overviewScroll);
    check(Math.abs(restoredByBrowser - browserTarget) <= 4, `${name}：浏览器后退恢复主页面原滚动位置`);

    await page.click(".set-plan-card:nth-child(2)");
    await page.waitForFunction(() => document.querySelector(".set-plan-card:nth-child(2)")?.getAttribute("aria-pressed") === "true");
    const upgradeSelection = await page.evaluate(() => ({
      body: document.querySelector(".set-plan-selection")?.textContent?.replace(/\s+/g, " ").trim(),
      disabled: document.querySelector(".set-plan-selection .btn")?.hasAttribute("disabled"),
    }));
    check(upgradeSelection.body?.includes("¥240") && upgradeSelection.body.includes("升级") && upgradeSelection.disabled === false, `${name}：月度方案的校招季通行证升级已并入方案选择区`);

    await page.click(".set-plan-card:nth-child(3)");
    await page.waitForFunction(() => document.querySelector(".set-plan-card:nth-child(3)")?.getAttribute("aria-pressed") === "true");
    const annualUpgradeSelection = await page.evaluate(() => ({
      body: document.querySelector(".set-plan-selection")?.textContent?.replace(/\s+/g, " ").trim(),
      disabled: document.querySelector(".set-plan-selection .btn")?.hasAttribute("disabled"),
    }));
    check(
      annualUpgradeSelection.body?.includes("¥1,068") && annualUpgradeSelection.body.includes("¥799") &&
        annualUpgradeSelection.body.includes("升级") && annualUpgradeSelection.disabled === false,
      `${name}：连续包月可直接升级为连续包年，并展示完整年度价格与原价`,
    );

    await page.click(".cm-plan-destination:first-child");
    await page.waitForFunction(() => location.pathname.endsWith("/app/settings/plan/credits"));
    await page.waitForSelector(".cm-credit-details");
    check(await page.$eval("#settings-page-title", (element) => element.textContent) === "Credits 明细", `${name}：Credits 明细使用独立二级页面与返回路径`);
    await page.click(".cm-credit-details [role='radio']:nth-child(2)");
    await page.waitForFunction(() => document.querySelector(".cm-credit-details [role='radio']:nth-child(2)")?.getAttribute("aria-checked") === "true");
    const activityRows = await page.$$eval(".cm-credit-records li", (items) => items.map((item) => item.textContent?.replace(/\s+/g, " ").trim()));
    check(
      activityRows.some((row) => row?.includes("月度订阅到账") && row.includes("+1,800")) &&
        activityRows.some((row) => row?.includes("模拟面试一场，含复盘") && row.includes("-60")),
      `${name}：Credits 流水使用真实来源、规范任务名与千位分隔（${activityRows.join(" / ")}）`,
    );
    if (shots) await page.screenshot({ path: join(shots, `plan-settings-credits-${name}.png`), fullPage: true });

    await page.locator(".set-page-back").click();
    await page.waitForFunction(() => location.pathname.endsWith("/app/settings/plan"));
    await page.waitForSelector(".cm-plan-destinations");
    await page.click(".cm-plan-destination:nth-child(2)");
    await page.waitForFunction(() => location.pathname.endsWith("/app/settings/plan/student"));
    await page.waitForSelector(".cm-student", { timeout: 12_000 });
    try {
      await page.waitForSelector(".cm-region-field .search-select-trigger[aria-label]", { timeout: 12_000 });
    } catch (error) {
      const state = await page.evaluate(() => ({
        path: location.pathname,
        title: document.querySelector("#settings-page-title")?.textContent,
        student: document.querySelector(".cm-student")?.textContent?.replace(/\s+/g, " ").trim(),
        session: !!localStorage.getItem("gr_session"),
      }));
      console.error(`学生页未进入申请表单：${JSON.stringify(state)}`);
      throw error;
    }
    check(await page.$eval("#settings-page-title", (element) => element.textContent) === "学生优惠", `${name}：学生优惠使用独立二级页面`);
    const studyControls = await page.evaluate(() => ({
      selects: document.querySelectorAll(".cm-month-selects .sel").length,
      nativeMonthInputs: document.querySelectorAll('.cm-study-dates input[type="month"]').length,
    }));
    check(studyControls.selects === 4 && studyControls.nativeMonthInputs === 0, `${name}：入学与毕业月份统一使用既有 Select 组件`);
    if (name === "mobile") {
      const trigger = await page.$(".cm-region-field .search-select-trigger");
      const box = await trigger?.boundingBox();
      if (!box) throw new Error("国家或地区触发器没有可点击区域");
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    } else {
      await page.click(".cm-region-field .search-select-trigger");
    }
    await page.waitForSelector(".search-select-list [role='option']", { timeout: 3000 });
    const countryPopover = await page.evaluate(() => {
      const trigger = document.querySelector(".cm-region-field .search-select-trigger");
      const popover = document.querySelector(".search-select-popover");
      const box = popover?.getBoundingClientRect();
      const hit = box && document.elementFromPoint(
        Math.min(window.innerWidth - 1, Math.max(0, box.left + box.width / 2)),
        Math.min(window.innerHeight - 1, Math.max(0, box.top + 24)),
      );
      return {
        expanded: trigger?.getAttribute("aria-expanded"),
        visible: !!box && box.width > 0 && box.height > 0,
        hitInside: !!hit?.closest(".search-select-popover"),
        popoverLayer: Number.parseFloat(popover ? getComputedStyle(popover).zIndex : "0"),
        modalLayer: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--z-modal")),
      };
    });
    check(
      countryPopover.expanded === "true" && countryPopover.visible && countryPopover.hitInside &&
        countryPopover.popoverLayer > countryPopover.modalLayer,
      `${name}：国家或地区在真实点击后保持展开，且弹层高于设置弹窗并位于可点击表面`,
    );
    const countryOptions = await page.$$eval(".search-select-list [role='option']", (items) => items.map((item) => item.textContent?.trim()));
    check(
      countryOptions.length >= 240 && countryOptions.some((item) => item?.includes("中国大陆")) &&
        countryOptions.some((item) => item?.includes("新加坡")) && countryOptions.some((item) => item?.includes("美国")),
      `${name}：国家或地区下拉覆盖完整 ISO 列表（实际 ${countryOptions.length} 项）`,
    );
    await page.type(".search-select-search input", "新加坡");
    await page.waitForFunction(() => document.querySelectorAll(".search-select-list [role='option']").length === 1);
    await page.click(".search-select-list [role='option']");
    await page.waitForSelector(".search-select-popover", { hidden: true, timeout: 3000 });
    const selectedCountry = await page.$eval(".cm-region-field .search-select-trigger", (element) => ({
      text: element.textContent || "",
      expanded: element.getAttribute("aria-expanded"),
    }));
    check(
      selectedCountry.text.includes("新加坡") && selectedCountry.expanded === "false",
      `${name}：国家或地区支持搜索并在选择后正常收起`,
    );
    await page.type(".cm-school-search input", "Test");
    try {
      await page.waitForSelector(".cm-school-results [role='option']", { timeout: 8000 });
    } catch (error) {
      const schoolState = await page.evaluate(() => ({
        query: document.querySelector(".cm-school-search input")?.value,
        copy: document.querySelector(".cm-student")?.textContent?.replace(/\s+/g, " ").trim(),
      }));
      console.error(`境外院校联想未出现：${JSON.stringify({ institutionRequests, schoolState })}`);
      throw error;
    }
    await page.click(".cm-school-results [role='option']");
    await page.waitForSelector(".cm-school-email-field input[type='email']", { timeout: 3000 });
    const internationalFlow = await page.evaluate(() => ({
      method: document.querySelector(".cm-methods label.is-on strong")?.textContent,
      domains: document.querySelector(".cm-school-email-field small")?.textContent,
    }));
    check(
      internationalFlow.method === "学校邮箱验证" && internationalFlow.domains?.includes("@test.edu.sg") &&
        institutionRequests.some((request) => request.country === "SG" && request.query === "Test"),
      `${name}：境外院校按所选国家检索，并默认使用匹配院校域名的邮箱自动验证`,
    );
    await page.click(".cm-school-selected button");
    await page.click(".cm-region-field .search-select-trigger");
    await page.type(".search-select-search input", "中国大陆");
    await page.waitForFunction(() => document.querySelectorAll(".search-select-list [role='option']").length === 1);
    await page.click(".search-select-list [role='option']");
    await page.type(".cm-school-search input", "上海");
    await page.waitForSelector(".cm-school-results [role='option']", { timeout: 3000 });
    const suggestedSchools = await page.$$eval(".cm-school-results [role='option']", (items) => items.map((item) => item.textContent?.trim()));
    check(
      suggestedSchools.length >= 3 && suggestedSchools.every(Boolean) &&
        ["上海交通大学", "上海理工大学", "上海海事大学"].every((school) => suggestedSchools.some((item) => item?.includes(school))),
      `${name}：学校输入提供多结果自动联想（实际 ${suggestedSchools.length} 项：${suggestedSchools.join(" / ")}）`,
    );
    await page.focus(".cm-school-search input");
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(() => document.querySelector(".cm-school-results [role='option'][aria-selected='true'] strong")?.textContent === "上海理工大学");
    await page.keyboard.press("Enter");
    await page.waitForSelector(".cm-school-selected", { timeout: 3000 });
    const chosenSchool = await page.$eval(".cm-school-selected strong", (element) => element.textContent?.trim());
    check(chosenSchool === "上海理工大学", `${name}：学校联想支持键盘导航与明确选择`);
    if (shots) {
      await page.$eval(".cm-student", (element) => element.scrollIntoView({ block: "start" }));
      await page.$eval(".cm-student", (element) => {
        let parent = element.parentElement;
        while (parent) {
          const style = getComputedStyle(parent);
          if (/(auto|scroll)/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight) {
            parent.scrollTop = Math.max(0, parent.scrollTop - 72);
            return;
          }
          parent = parent.parentElement;
        }
        window.scrollBy(0, -72);
      });
      await page.click(".cm-region-field .search-select-trigger");
      await page.waitForSelector(".search-select-list [role='option']", { timeout: 3000 });
      await new Promise((resolve) => setTimeout(resolve, 250));
      await page.screenshot({ path: join(shots, `plan-settings-student-${name}.png`), fullPage: false });
      await page.keyboard.press("Escape");
    }

    await page.locator(".set-page-back").click();
    await page.waitForFunction(() => location.pathname.endsWith("/app/settings/plan"));
    await page.waitForSelector(".cm-plan-destinations");
    await page.click(".cm-plan-destination:nth-child(3)");
    await page.waitForFunction(() => location.pathname.endsWith("/app/settings/plan/referral"));
    await page.waitForSelector(".cm-referral", { timeout: 12_000 });
    const referralResult = await page.evaluate(() => ({
      title: document.querySelector("#settings-page-title")?.textContent,
      panelCount: document.querySelectorAll(".cm-referral").length,
      planCards: document.querySelectorAll(".set-plan-card").length,
      rewardRows: document.querySelectorAll(".cm-referral-table-wrap tbody tr").length,
      copy: document.querySelector(".cm-referral")?.textContent?.replace(/\s+/g, " ").trim(),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));
    check(referralResult.title === "邀请奖励" && referralResult.panelCount === 1 && referralResult.planCards === 0, `${name}：邀请奖励使用独立二级页面且不重复套餐内容`);
    check(
      referralResult.rewardRows === 4 && referralResult.copy?.includes("500 Credits") && referralResult.copy.includes("1,500 Credits"),
      `${name}：邀请页完整展示体验、月度、通行证与年度双方奖励`,
    );
    check(referralResult.overflow <= 1, `${name}：邀请奖励页无横向溢出`);
    if (shots) await page.screenshot({ path: join(shots, `plan-settings-referral-${name}.png`), fullPage: true });

    currentCredits = freeCredits;
    await page.goto(base + "/app/settings/plan?embed=1&plan=free", { waitUntil: "domcontentloaded" });
    try {
      await page.waitForSelector(".set-plan-selector", { timeout: 12_000 });
    } catch (error) {
      const diagnostic = await page.evaluate(() => ({
        href: location.href,
        title: document.title,
        body: document.body.innerText.slice(0, 1_000),
      }));
      console.error(`未付费方案页未完成加载：${JSON.stringify({ diagnostic, errors, failedResponses, interceptedRequests })}`);
      throw error;
    }
    await page.waitForFunction(() => {
      const image = document.querySelector(".set-plan-card.is-selected img");
      return image instanceof HTMLImageElement && image.naturalWidth > 0;
    });
    const freeResult = await page.evaluate(() => ({
      plans: document.querySelectorAll(".set-plan-card").length,
      selected: document.querySelectorAll(".set-plan-card.is-selected").length,
      renewalButtons: document.querySelectorAll(".cm-account .btn").length,
      topups: document.querySelectorAll(".cm-app-topup-card").length,
      destinations: document.querySelectorAll(".cm-plan-destination").length,
      selectedArtLoaded: document.querySelector(".set-plan-card.is-selected img")?.naturalWidth > 0,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));
    check(freeResult.plans === 3 && freeResult.selected === 1, `${name}：未付费用户看到三个等尺寸方案且仅有一个选中项`);
    check(freeResult.renewalButtons === 0 && freeResult.topups === 0 && freeResult.destinations === 3, `${name}：未付费用户不显示续费与会员加油包，同时保留三项二级入口`);
    check(freeResult.selectedArtLoaded, `${name}：应用内绿色方案素材完成加载`);
    check(freeResult.overflow <= 1, `${name}：未付费方案页无横向溢出`);
    if (shots) await page.screenshot({ path: join(shots, `plan-settings-free-${name}.png`), fullPage: true });

    currentCredits = studentCredits;
    await page.goto(base + "/app/settings/plan?embed=1&student=verified", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".set-student-price-active", { timeout: 12_000 });
    // The price treatment deliberately stages list price -> strike -> student price.
    // Inspect and capture the settled state so a passing DOM-text assertion cannot
    // hide a visually absent sale price.
    await new Promise((resolve) => setTimeout(resolve, 1_400));
    const studentPricingResult = await page.evaluate(() => ({
      prices: [...document.querySelectorAll(".set-plan-card-price")].map((element) => element.textContent?.trim()),
      anchors: [...document.querySelectorAll(".set-plan-card-list-price")].map((element) => element.textContent?.trim()),
      priceOpacity: [...document.querySelectorAll(".set-plan-card-price")].map((element) => Number.parseFloat(getComputedStyle(element).opacity)),
      priceHierarchy: [...document.querySelectorAll(".set-plan-card-pricing")].map((group) => {
        const price = group.querySelector(".set-plan-card-price");
        const anchor = group.querySelector(".set-plan-card-list-price");
        if (!(price instanceof HTMLElement) || !(anchor instanceof HTMLElement)) return false;
        return Number.parseFloat(getComputedStyle(price).fontSize) > Number.parseFloat(getComputedStyle(anchor).fontSize);
      }),
      strikesSettled: [...document.querySelectorAll(".set-plan-card-list-price > span")].map((element) => {
        const transform = getComputedStyle(element, "::after").transform;
        return transform === "none" || transform === "matrix(1, 0, 0, 1, 0, 0)";
      }),
      badges: [...document.querySelectorAll(".set-plan-card-badge")].map((element) => element.textContent?.trim()),
      status: document.querySelector(".set-student-price-active")?.textContent?.replace(/\s+/g, " ").trim(),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));
    check(
      studentPricingResult.prices.join("|") === "¥79|¥269|¥699" &&
        studentPricingResult.anchors.join("|") === "¥109|¥499|¥1,068",
      `${name}：认证学生在一级页面直接看到三档学生成交价与划线原价`,
    );
    check(
      studentPricingResult.priceOpacity.every((value) => value >= 0.99) &&
        studentPricingResult.priceHierarchy.every(Boolean) &&
        studentPricingResult.strikesSettled.every(Boolean),
      `${name}：成交价完成动效后清晰可见且大于右侧划线原价`,
    );
    check(
      studentPricingResult.badges.length === 3 && studentPricingResult.badges.every((badge) => badge === "学生专享") &&
        studentPricingResult.status?.includes("学生优惠已生效"),
      `${name}：学生优惠状态与三档专享标识清晰呈现`,
    );
    check(studentPricingResult.overflow <= 1, `${name}：学生价格状态下页面无横向溢出`);
    if (shots) await page.screenshot({ path: join(shots, `plan-settings-student-pricing-${name}.png`), fullPage: true });

    await verifyUnlimitedState(name);
  }

  if (!focusActions && !focusUnlimited) {
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  const websiteStudentStates = [
    {
      name: "未申请",
      value: studentState("none"),
      selector: ".cm-student-form",
      copy: "学校所在国家或地区",
    },
    {
      name: "待验证学校邮箱",
      value: studentState("pending", { verification_step: "email-required" }),
      selector: ".cm-status.is-action",
      copy: "请验证学校邮箱",
    },
    {
      name: "待提交材料",
      value: studentState("pending", { verification_method: "document", verification_step: "evidence-required", school_email_supported: false }),
      selector: ".cm-status.is-action",
      copy: "请继续提交资格材料",
    },
    {
      name: "审核中",
      value: studentState("pending", { verification_method: "document", verification_step: "pending-review", school_email_supported: false, evidence_count: 1 }),
      selector: ".cm-status.is-pending",
      copy: "刷新审核状态",
    },
    {
      name: "已通过且可恢复续费",
      value: studentState("verified", {
        verification_step: "complete",
        school_email_verified: true,
        school_email_masked: "te****@test.edu.sg",
        expires_at: iso(270),
        renewal: {
          channel: "paddle",
          sku: "month_student",
          status: "scheduled_cancel",
          period_end: iso(25),
          eligibility_expires_at: iso(270),
          cancel_at_period_end: true,
          cancel_source: "student_eligibility",
          can_resume: true,
          action: "resume",
        },
      }),
      selector: ".cm-status.is-verified",
      copy: "恢复学生续费",
    },
    {
      name: "未通过",
      value: studentState("rejected", { verification_step: "rejected", school_email_supported: false }),
      selector: ".cm-student-form .cm-form-note",
      copy: "上次申请未通过",
    },
    {
      name: "已过期",
      value: studentState("expired", { verification_step: "expired", school_email_supported: false }),
      selector: ".cm-student-form .cm-form-note",
      copy: "学生优惠已到期",
    },
  ];
  for (const state of websiteStudentStates) {
    student.student = state.value;
    currentCredits = { ...credits, student: state.value };
    await page.goto(base + "/pricing?student=1", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(state.selector, { timeout: 12_000 });
    const result = await page.evaluate(() => ({
      panel: document.querySelector(".cm-student")?.textContent?.replace(/\s+/g, " ").trim(),
      hint: document.querySelector(".cm-student-price-hint")?.textContent?.replace(/\s+/g, " ").trim(),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));
    check(result.panel?.includes(state.copy), `官网学生认证：${state.name}状态使用共用组件并展示正确操作`);
    check(result.overflow <= 1, `官网学生认证：${state.name}状态无横向溢出`);
    if (state.value.status === "verified") {
      check(result.hint === "学生优惠已生效", "官网学生认证：已通过后一级价格区同步展示权威状态");
    }
  }
  student.student = studentState("none");
  currentCredits = credits;

  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  await page.evaluate(() => {
    localStorage.setItem("gr_lang", "en");
    const prefs = JSON.parse(localStorage.getItem("gr_prefs") || "{}");
    localStorage.setItem("gr_prefs", JSON.stringify({ ...prefs, lang: "en" }));
    window.dispatchEvent(new StorageEvent("storage", { key: "gr_lang", newValue: "en" }));
  });
  await page.waitForFunction(() => document.documentElement.lang === "en");
  const websiteEnglishTitle = await page.title();
  check(
    websiteEnglishTitle === "Plans and pricing — Greenroom",
    `官网英文界面使用自然、专业的页面标题（${websiteEnglishTitle}）`,
  );
  await page.goto(base + "/app/settings/plan", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".cm-settings-plan", { timeout: 12_000 });
  /* evaluateOnNewDocument 会为每一次完整导航重建隔离的中文初始态；进入 App 后再按
     产品自己的 storage 事件切换，覆盖的是运行时双语链路，不是假改 document.title。 */
  await page.evaluate(() => {
    localStorage.setItem("gr_lang", "en");
    window.dispatchEvent(new StorageEvent("storage", { key: "gr_lang", newValue: "en" }));
  });
  await page.waitForFunction(() => document.documentElement.lang === "en");
  const appEnglishTitle = await page.title();
  check(
    appEnglishTitle === "Plan & credits — Greenroom",
    `应用内英文界面使用自然、专业的页面标题（${appEnglishTitle}）`,
  );
  }
  }
  }
  // Checkout intentionally rejects the duplicate purchase with HTTP 409.
  const unexpectedErrors = focusPricing ? errors.filter(error => error !== "console: Failed to load resource: the server responded with a status of 409 (Conflict)") : errors;
  const relevantErrors = focusStudentModal
    ? unexpectedErrors.filter((error) => !error.includes("ResizeObserver loop completed with undelivered notifications"))
    : unexpectedErrors;
  check(relevantErrors.length === 0, "浏览器运行无脚本错误");
  if (relevantErrors.length) for (const error of relevantErrors) console.error(`    ${error}`);
  if (failedResponses.length) for (const response of [...new Set(failedResponses)]) console.error(`    ${response}`);
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`应用内方案页回归不通过，共 ${failures.length} 处。`);
  process.exit(1);
}
console.log(focusPricing ? navigationOnly
  ? "公开页面导航回归通过：跨页回顶、前进后退与刷新恢复、锚点和手机独立滚动均正确。"
  : "定价与公开导航回归通过：完整功能卡、顶栏、文字基线、地区价格、独立滚动和商品提交均正确。" : focusUnlimited
  ? "无限权益方案页回归通过：不可购买入口已收起，权益状态完整可见。"
  : focusActions
    ? "方案购买动作回归通过：价格、按钮、失败反馈与布局均正常。"
    : focusStudentModal
      ? "学生验证弹窗回归通过：国家与年月选择器均可点击、滚动和选择。"
      : "应用内方案页浏览器回归通过：桌面、移动端、双语、素材与学生验证入口均正常。");
