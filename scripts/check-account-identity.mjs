#!/usr/bin/env node
/* 账号身份与求职资料必须是两套概念。
   这条卡口既运行纯函数，也检查壳层接线：简历姓名可以进入材料和面试，但不能再成为
   侧栏或账号设置的名称；账号昵称来自认证资料，老账号回退到邮箱前缀。 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(ROOT, "app-v2");
const req = createRequire(join(APP, "package.json"));
const tsModule = await import(pathToFileURL(req.resolve("typescript")).href);
const ts = tsModule.default ?? tsModule;

const failures = [];
let count = 0;
function check(condition, message) {
  count++;
  console.log(`${condition ? "  ✓" : "  ✗"} ${message}`);
  if (!condition) failures.push(message);
}

const identitySource = readFileSync(join(APP, "src/lib/me.ts"), "utf8");
const compiled = ts.transpileModule(identitySource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const identityModule = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
const resolve = identityModule.resolveAccountIdentity;
const normalizeName = identityModule.normalizeAccountDisplayName;

console.log("\n账号身份解析");
const signedIn = resolve({
  email: "candidate@example.com",
  displayName: "Caspian",
  signedInLabel: "账号",
  signedOutLabel: "登录",
  hue: "#0ea972",
});
check(signedIn.name === "Caspian", "已登录时优先显示账号昵称");
check(signedIn.email === "candidate@example.com", "真实登录邮箱单独保留");
check(signedIn.seed === "candidate@example.com", "默认头像只由账号邮箱生成");

const legacyAccount = resolve({
  email: "candidate@example.com",
  signedInLabel: "账号",
  signedOutLabel: "登录",
  hue: "#0ea972",
});
check(legacyAccount.name === "candidate", "老账号没有昵称时回退到邮箱前缀而不是显示“账号”");
check(normalizeName("  月越\n\t Moon  ") === "月越 Moon", "昵称清理控制字符并收拢空白");
check(normalizeName("x".repeat(80)).length === 50, "昵称限制为 50 个字符");

const signedOut = resolve({
  email: "",
  signedInLabel: "Account",
  signedOutLabel: "Log in",
  hue: "#0ea972",
});
check(signedOut.name === "Log in", "未登录时显示明确登录入口");
check(signedOut.seed === "greenroom-account", "未登录头像不借用候选人或示例人物姓名");

const customSeed = resolve({
  email: "candidate@example.com",
  signedInLabel: "Account",
  signedOutLabel: "Log in",
  hue: "#0ea972",
  seed: "chosen-avatar",
});
check(customSeed.seed === "chosen-avatar", "用户主动选择的头像仍然保留");

console.log("\n壳层接线与中英文空态");
const shell = readFileSync(join(APP, "src/components/shell/AppShell.tsx"), "utf8");
const settings = readFileSync(join(APP, "src/components/shell/Settings.tsx"), "utf8");
const dict = readFileSync(join(APP, "src/i18n.tsx"), "utf8");
const auth = readFileSync(join(APP, "src/lib/auth.ts"), "utf8");
const shellAst = ts.createSourceFile("AppShell.tsx", shell, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const profileMenuNode = shellAst.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "ProfileMenu");
const profileMenu = profileMenuNode?.getText(shellAst) ?? "";
check(!!profileMenuNode, "能够定位共享账户菜单组件，不依赖参数签名");

check(/resolveAccountIdentity\(\{[\s\S]*displayName: acct\?\.displayName/.test(profileMenu), "侧栏读取独立账号昵称");
check(!/profile\.name|sampleName|sampleInitials/.test(profileMenu), "侧栏不读取求职资料或示例人物姓名");
check(/const \[name, setName\] = useState\(profile\.name \?\? ""\)/.test(settings), "求职资料姓名为空时保持为空");
check(/function ProfilePane\(\)/.test(settings) && /profile_scope_hint/.test(settings) && /profile_name_empty/.test(settings), "求职资料独立于账号并提供规范空态");
check(/updateAccountDisplayName\(accountName\)/.test(settings) && /account_name_hint/.test(settings), "账号设置提供独立昵称编辑入口并说明作用域");
check(/cloudAction\("update-user", \{ name: displayName \}\)/.test(auth), "昵称写入 Cloudflare Auth 用户资料");
check(/adoptCloudSession\(/.test(auth) && /displayName: normalizeAccountDisplayName\(s\.display_name\)/.test(auth), "昵称保存后进入响应式会话并可在刷新后恢复");
check(/account_label:\s*\{\s*zh:\s*"账号",\s*en:\s*"Account"/.test(dict), "账号空态有规范中英文");
check(/account_name:\s*\{\s*zh:\s*"昵称",\s*en:\s*"Display name"/.test(dict), "账号昵称字段有规范中英文");
check(/profile_name:\s*\{\s*zh:\s*"姓名",\s*en:\s*"Name"/.test(dict), "候选人字段不再叫显示名");
check(!/profile_use_name:[^\n]*display name/i.test(dict), "简历导入建议不再把候选人姓名称为账号显示名");

if (process.env.GR_BASE) {
  console.log("\n浏览器状态");
  const puppeteerModule = await import(pathToFileURL(req.resolve("puppeteer-core")).href);
  const puppeteer = puppeteerModule.default;
  const executablePath = process.env.GR_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = await puppeteer.launch({ executablePath, headless: "new" });
  const page = await browser.newPage();
  const base = process.env.GR_BASE.replace(/\/$/, "");
  const authMock = (process.env.GR_AUTH_MOCK || "").replace(/\/$/, "");
  const appOrigin = new URL(base).origin;
  await page.setRequestInterception(true);
  let savedDisplayName = "Moonlit";
  page.on("request", (request) => {
    if (authMock && request.url().startsWith(`${authMock}/api/auth/`)) {
      const cors = {
        "access-control-allow-origin": appOrigin,
        "access-control-allow-credentials": "true",
        "access-control-allow-headers": "authorization, content-type",
        "access-control-allow-methods": "GET, POST, OPTIONS",
      };
      if (request.method() === "OPTIONS") {
        void request.respond({ status: 204, headers: cors });
        return;
      }
      if (request.url().includes("/api/auth/update-user")) {
        const body = JSON.parse(request.postData() || "{}");
        savedDisplayName = body.name || "";
        void request.respond({
          status: 200,
          headers: { ...cors, "content-type": "application/json" },
          body: JSON.stringify({ status: true }),
        });
        return;
      }
      if (request.url().includes("/api/auth/get-session")) {
        void request.respond({
          status: 200,
          headers: { ...cors, "content-type": "application/json" },
          body: JSON.stringify({
            session: {
              token: request.headers().authorization?.replace(/^Bearer\s+/i, "") || "tok",
              expiresAt: new Date(Date.now() + 3600_000).toISOString(),
            },
            user: {
              id: "account-identity-test",
              email: "owner@example.com",
              name: savedDisplayName,
            },
          }),
        });
        return;
      }
    }
    if (request.url().startsWith(base)) void request.continue();
    else void request.abort();
  });

  const token = (email, displayName) => {
    const payload = {
      sub: "account-identity-test",
      email,
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...(displayName ? { user_metadata: { display_name: displayName } } : {}),
    };
    return { payload, jwt: `e30.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig` };
  };
  async function seed({ lang, signedIn, profile, displayName = "" }) {
    /* 登录页是公开入口，先在同源页面写测试会话；/app 现在会对访客失败关闭。 */
    await page.goto(`${base}/login`, { waitUntil: "domcontentloaded" });
    const auth = token("owner@example.com", displayName);
    await page.evaluate(
      ({ lang, signedIn, profile, displayName, auth }) => {
        localStorage.clear();
        localStorage.setItem("gr_lang", lang);
        localStorage.setItem(
          "gr_prefs",
          JSON.stringify({
            theme: "light",
            paper: "cool",
            showTrace: true,
            stream: true,
            avatarStyle: "pixelArt",
            meAvatar: "openPeeps",
            mePhoto: "",
            meSeed: "",
            v: 2,
          })
        );
        localStorage.setItem(
          "gr_workspace",
          JSON.stringify({
            v: 2,
            savedAt: new Date().toISOString(),
            opportunities: [],
            stories: [],
            bullets: {},
            ...(profile ? { profile } : {}),
            touched: true,
          })
        );
        if (signedIn) {
          localStorage.setItem(
            "gr_session",
            JSON.stringify({
              access_token: auth.jwt,
              user_id: auth.payload.sub,
              email: auth.payload.email,
              ...(displayName ? { display_name: displayName } : {}),
              expires_at: auth.payload.exp,
            })
          );
          localStorage.setItem("gr_owner", JSON.stringify({ uid: auth.payload.sub, hydrated: true }));
        } else {
          localStorage.setItem("gr_owner", JSON.stringify({ uid: "" }));
        }
      },
      { lang, signedIn, profile, displayName, auth }
    );
    await page.goto(`${base}${signedIn ? "/app" : "/login"}`, { waitUntil: "networkidle0" });
    if (signedIn) await page.waitForSelector(".rail-profile-n");
  }
  async function openSettings(label) {
    await page.click(".rail-profile");
    await page.waitForSelector(".menu-profile");
    const clicked = await page.evaluate((label) => {
      const item = [...document.querySelectorAll(".menu-profile .menu-item")].find((el) => el.textContent?.trim() === label);
      if (!(item instanceof HTMLElement)) return false;
      item.click();
      return true;
    }, label);
    if (!clicked) throw new Error(`找不到设置入口：${label}`);
    await page.waitForSelector(".set-ident");
  }
  async function openProfileSection(label) {
    const clicked = await page.evaluate((label) => {
      const item = [...document.querySelectorAll(".set-nav-item")].find((el) => el.textContent?.trim() === label);
      if (!(item instanceof HTMLElement)) return false;
      item.click();
      return true;
    }, label);
    if (!clicked) throw new Error(`找不到求职资料分区：${label}`);
    await page.waitForSelector(".set-profile-values");
  }
  const text = async (selector) => (await page.$eval(selector, (el) => el.textContent?.trim() ?? ""));

  try {
    await page.setViewport({ width: 1440, height: 900 });
    await seed({
      lang: "zh",
      signedIn: true,
      profile: { name: "Caspian", title: "产品经理" },
      displayName: "Moonlit",
    });
    check((await text(".rail-profile-n")) === "Moonlit", "已登录侧栏显示独立账号昵称");
    await openSettings("设置");
    check((await text(".set-ident-n")) === "Moonlit", "账号设置顶部与侧栏使用同一昵称");
    check((await text(".set-ident-e")) === "owner@example.com", "账号设置顶部显示真实登录邮箱");
    if (!authMock) throw new Error("浏览器昵称保存验收需要 GR_AUTH_MOCK");
    await page.click(".set-ident .btn");
    await page.waitForSelector(".set-account-name-editor .dlg-input");
    await page.$eval(".set-account-name-editor .dlg-input", (input) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "月越");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.click('.set-account-name-editor button[type="submit"]');
    await page.waitForFunction(() => document.querySelector(".rail-profile-n")?.textContent?.trim() === "月越");
    check((await text(".set-ident-n")) === "月越", "保存后账号设置立即显示新昵称");
    const savedSession = await page.evaluate(() => JSON.parse(localStorage.getItem("gr_session") || "{}"));
    check(savedSession.display_name === "月越", "保存后昵称写回本机会话，刷新仍可恢复");
    await openProfileSection("求职资料");
    const zhValues = await page.$$eval(".set-profile-values strong", (els) => els.map((el) => el.textContent?.trim()));
    check(zhValues.join("|") === "Caspian|产品经理", "求职资料姓名只在独立资料分区出现");
    await page.screenshot({ path: "/tmp/greenroom-account-identity-zh.png", fullPage: true });

    await seed({ lang: "zh", signedIn: false, profile: { name: "Caspian", title: "产品经理" } });
    await page.goto(`${base}/app/settings/account`, { waitUntil: "networkidle0" });
    check(
      page.url().startsWith(`${base}/login?next=${encodeURIComponent("/app/settings/account")}`),
      "未登录不能渲染账号页，并保留原目标进入登录流程"
    );
    check((await page.$$(".rail-profile-n")).length === 0, "未登录页面不泄露残留求职资料或应用壳");

    await page.setViewport({ width: 1440, height: 900 });
    await seed({ lang: "en", signedIn: true, profile: null });
    check((await text(".rail-profile-n")) === "owner", "老账号没有昵称时使用邮箱前缀，不显示 Account 占位词");
    await page.setViewport({ width: 390, height: 844 });
    await page.goto(`${base}/app/settings/profile`, { waitUntil: "networkidle0" });
    await page.waitForSelector(".set-profile-values");
    const enValues = await page.$$eval(".set-profile-values strong", (els) => els.map((el) => el.textContent?.trim()));
    check(enValues.join("|") === "Name not added|Target role not added", "英文资料空态完整且不回退示例人物");
    check((await text(".set-page-title")) === "Job-search profile", "英文资料分区名称准确且不在正文重复");
    await page.screenshot({ path: "/tmp/greenroom-account-identity-en-mobile.png", fullPage: true });
    console.log("  截图：/tmp/greenroom-account-identity-zh.png");
    console.log("  截图：/tmp/greenroom-account-identity-en-mobile.png");
  } finally {
    await browser.close();
  }
}

if (failures.length) {
  console.error(`\n账号身份卡口失败：${failures.length}/${count}`);
  process.exit(1);
}
console.log(`\n账号身份卡口通过：${count}/${count}`);
