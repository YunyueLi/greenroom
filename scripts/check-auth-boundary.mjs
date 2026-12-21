#!/usr/bin/env node
/*
 * 托管商业边界卡口（Cloudflare Auth 单轨）。
 *
 * 防止前端、Worker 与公开文档重新长回三类已淘汰行为：
 * 访客直进工作区、各入口各自猜登录态、以及“匿名／只存本机”的产品叙述。
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, extname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(ROOT, "app-v2");
const failures = [];
let count = 0;

function check(condition, message) {
  count++;
  console.log(`${condition ? "  ✓" : "  ✗"} ${message}`);
  if (!condition) failures.push(message);
}

const source = (rel) => readFileSync(join(ROOT, rel), "utf8");
const app = source("app-v2/src/App.tsx");
const auth = source("app-v2/src/lib/auth.ts");
const chat = source("app-v2/src/data/chat.ts");
const embed = source("app-v2/src/lib/embed.ts");
const login = source("app-v2/src/screens/Login.tsx");
const siteNav = source("app-v2/src/components/SiteNav.tsx");
const siteFoot = source("app-v2/src/components/SiteFoot.tsx");
const landing = source("app-v2/src/screens/Landing.tsx");
const turnstile = source("app-v2/src/components/Turnstile.tsx");
const headers = source("config/pages/_headers");
const authMailer = source("worker/src/auth-mailer.js");
const mailResend = source("worker/src/mail/resend.js");
const mailTemplates = source("worker/src/mail/auth-templates.js");
const i18n = source("app-v2/src/i18n.tsx");
const appShell = source("app-v2/src/components/shell/AppShell.tsx");
const settings = [
  source("app-v2/src/components/shell/Settings.tsx"),
  source("app-v2/src/components/settings/MfaSettings.tsx"),
  source("app-v2/src/components/settings/PlanPane.tsx"),
].join("\n");
const worker = source("worker/src/index.js");
const workerSchema = source("worker/src/config/schema.js");
const workerCloudAuth = source("worker/src/cloud-auth.js");
const pricing = source("app-v2/src/screens/Pricing.tsx");
const planPurchase = source("app-v2/src/lib/use-plan-purchase.ts");
const activate = source("app-v2/src/screens/Activate.tsx");
const studentVerification = source("app-v2/src/components/commercialization/StudentVerification.tsx");
const adminCommercialization = source("app-v2/src/screens/AdminCommercialization.tsx");
const creditShortfall = source("app-v2/src/lib/credit-shortfall.ts");

console.log("\n登录硬边界");
check(/function RequireAuth\([\s\S]*?<Navigate to=\{`\/login\?next=\$\{encodeURIComponent\(next\)\}`\}/.test(app), "未登录访问保留目标路径并转入登录页");
const guarded = app.match(/<Route element=\{<RequireAuth[\s\S]*?<\/Route>\s*<Route path="\/pricing"/)?.[0] ?? "";
check(/path="\/onboarding"/.test(guarded), "入职引导位于登录守卫内");
check(/path="\/app"/.test(guarded), "完整产品壳位于登录守卫内");
check(/path="\/second-device"/.test(guarded), "第二屏位于登录守卫内");
check(/path="\/admin\/commercialization"/.test(guarded), "经营数据页位于登录守卫内");
check(/isTrustedEmbeddedDemo\(\)/.test(app), "仅官网同源展示台可使用隔离示例态");
check(/window\.self === window\.top/.test(embed) && /window\.parent\.location\.origin === window\.location\.origin/.test(embed), "展示态拒绝顶层伪装与第三方 iframe");

console.log("\n统一入口与回跳");
check(/<Link to="\/app" className="lp-pill is-sm is-primary">/.test(siteNav) && !/useAccount/.test(siteNav), "官网顶栏统一直达 /app，由路由守卫判断会话");
check(/<Link to="\/app">\{t\("lp_open_app"\)\}<\/Link>/.test(siteFoot), "官网页脚与顶栏使用同一产品入口");
check(
  /<Link to="\/signup\?next=%2Fapp" className="lp-pill is-primary">[\s\S]*?lp_cta_resume/.test(landing),
  "“建立我的求职工作台”进入注册，并在认证后恢复工作台目标",
);
check(/sendMagicLink\(email, dest, mode === "signup", lang, challenge\)/.test(login), "登录链接不静默注册，注册页才允许创建账号");
check(/signInWith\(p, dest\)/.test(login) && /signUp\(email, pw, dest, lang, challenge\)/.test(login), "密码注册与第三方登录保留目标路径");
check(/nav\(`\/login\?forgot=1\$\{nextQuery\}`\)/.test(login), "忘记密码拥有可刷新、可返回的显式 URL 状态");
check(/if \(mode === "reset"\) signOut\(\)/.test(login), "放弃重设密码时不把 recovery 会话带进产品");
check(!/<Navigate to="\/app\/settings\/plan\?embed=1" replace \/>/.test(login), "本地登录页不会覆盖目标路径并误跳订阅与 Credits");
check((login.match(/\{\(mode === "login" \|\| mode === "signup"\) && \(/g) ?? []).length >= 3, "忘记密码与设新密码不混入登录链接或第三方登录");
check(/metadata:\s*\{\s*createUser\s*\}/.test(auth), "魔法登录显式控制是否创建账号");
check(/next:\s*authNext\(v\.next\) \?\? "\/app"/.test(auth), "认证意图版本化保存安全回跳目标");
check(
  /export function prepareAuthenticatedEntry[\s\S]*?pathname === "\/app"\) openFreshThread\(\)/.test(auth),
  "认证成功进入助手首页时统一打开空白对话，深链目标不改对话",
);
check(
  (login.match(/prepareAuthenticatedEntry\(dest\)/g) ?? []).length >= 3 &&
    /prepareAuthenticatedEntry\(result\.next\)/.test(app),
  "密码、MFA、魔法链接与第三方回跳共用登录后首屏收口",
);
check(
  /export function openFreshThread[\s\S]*?current\.msgs\.length === 0[\s\S]*?return newThread\(\)/.test(chat),
  "同一次认证被重放时复用当前空线程，不堆积空记录",
);

console.log("\n退出会话安全");
check(/cloudAuthCall\(c\.url,\s*"sign-out",\s*\{\},\s*token\)/.test(auth), "显式退出撤销 Cloudflare Auth 当前会话");
check(/clearResumeStudioDrafts\(\)/.test(auth), "退出登录与切换账号同步清空本机简历草稿");
check(/setLocalOwner\(""\);\s*signOut\(\);\s*\n\s*if \(!c \|\| !token\)/.test(auth), "远端请求前已同步清除本机会话与账号缓存");
check(/let refreshFlight: Promise<boolean> \| null/.test(auth), "并发续期共享单个 refresh 请求");
check(/signed_out_unconfirmed[\s\S]*?tone:\s*result === "revoked" \? "success" : "error"/.test(appShell), "账号菜单会把远端撤销未确认显示为错误状态");
check(/signed_out_unconfirmed[\s\S]*?tone:\s*result === "revoked" \? "success" : "error"/.test(settings), "设置页会把远端撤销未确认显示为错误状态");

console.log("\n跨标签页换号隔离");
check(/window\.addEventListener\("storage"[\s\S]*?event\.key !== SESSION_KEY[\s\S]*?enforceLocalOwner\(\)[\s\S]*?notify\(\)/.test(auth), "其他标签页换会话时立即重新校验本地数据归属");
check(/export function currentAccount/.test(auth) && /return currentAccount\(\)/.test(auth), "Hook 与普通请求共用同一当前账号判定");
check(/usePlanPurchase\("pricing"\)/.test(pricing) && /usePlanPurchase\("home"\)/.test(landing) && /setOrders\(\[\]\)[\s\S]*?setStudentStatus\(null\)/.test(planPurchase) && /\[account\?\.userId, surface\]/.test(planPurchase), "首页与定价页共用换号时清空订单与学生资格的购买状态");
check(/setOrders\(\[\]\)[\s\S]*?setRefundNotice\(\{\}\)[\s\S]*?setPaidStatus\(null\)/.test(activate) && /accountIdRef/.test(activate), "开通页换号时清空订单、退款与异步响应");
check(/setChallengeId\(""\)[\s\S]*?setEmailCode\(""\)/.test(studentVerification) && /accountIdRef/.test(studentVerification), "学生核验换号时清空学校邮箱验证与材料上传状态");
check(/setSnapshot\(null\)[\s\S]*?setStudentContext\(null\)/.test(adminCommercialization) && /accountIdRef/.test(adminCommercialization), "管理员页换号时不保留上一账号经营数据");
check(/userId:\s*string/.test(creditShortfall) && /value\.userId !== userId/.test(creditShortfall), "Credits 不足上下文显式绑定账号");

console.log("\n登录防滥用");
check(/captchaToken/.test(auth) && /challenges\.cloudflare\.com\/turnstile\/v0\/api\.js\?render=explicit/.test(turnstile), "密码、注册与发信请求接入 Cloudflare Turnstile 验证");
check(/mode !== "reset" && mode !== "mfa" && \(/.test(login) && /<Turnstile/.test(login), "登录、注册与找回密码展示人机验证，设置新密码和 MFA 挑战不重复验证");
check(/MIN_PASSWORD_LENGTH = 12/.test(login) && /至少 12 个字符/.test(i18n) && /At least 12 characters/.test(i18n), "新注册与重设密码统一要求至少 12 个字符");

console.log("\nMFA 与 AAL2");
check(/getMfaAssurance\(\)/.test(app) && /\/login\?mfa=1&next=/.test(app), "受保护路由在渲染工作区前检查 MFA 并保留原目标");
check(/two-factor\/enable/.test(auth) && /two-factor\/verify-totp/.test(auth) && /two-factor\/disable/.test(auth), "账号设置完整接入 TOTP 绑定、验证和停用");
check(/mode === "mfa"/.test(login) && /autoComplete="one-time-code"/.test(login), "登录页提供可访问的 MFA 验证码步骤");
check(/function MfaSettings/.test(settings) && /enrollTotp/.test(settings) && /unenrollMfaFactor/.test(settings), "账号设置完整提供添加、验证和移除因子");
check(/env\.AUTH_SERVICE\.identity\(token\)/.test(workerCloudAuth) && /\["aal1", "aal2"\]\.includes\(identity\.aal\)/.test(workerCloudAuth), "Worker 仅通过私有 AUTH_SERVICE 校验权威身份与 AAL");

console.log("\n回跳地址安全");
const req = createRequire(join(APP, "package.json"));
const tsModule = await import(pathToFileURL(req.resolve("typescript")).href);
const ts = tsModule.default ?? tsModule;
const routeSource = source("app-v2/src/lib/auth-route.ts");
const compiled = ts.transpileModule(routeSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const routeModule = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
const authNext = routeModule.authNext;
for (const [value, expected] of [
  ["/app/studio?from=home#resume", "/app/studio?from=home#resume"],
  ["/pricing", "/pricing"],
  ["//evil.example", null],
  ["/\\evil.example", null],
  ["https://evil.example", null],
  ["/login?next=/app", null],
  ["/signup", null],
]) {
  check(authNext(value) === expected, `回跳 ${JSON.stringify(value)} ${expected ? "保留" : "被拒绝"}`);
}

console.log("\n公开叙述");
function filesUnder(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(full));
    else if ([".ts", ".tsx", ".css", ".md"].includes(extname(entry.name))) out.push(full);
  }
  return out;
}
const narrativeFiles = [
  ...filesUnder(join(APP, "src")),
  join(ROOT, "docs/cloud-sync.md"),
  join(ROOT, "docs/workspace-spec.md"),
  join(ROOT, "docs/manual/boundaries.md"),
  join(ROOT, "docs/legal/privacy.md"),
  join(ROOT, "docs/legal/privacy.en.md"),
];
const banned = ["本地优先", "内容仅存本机", "只保存在这台设备", "不登录照常用", "local-first", "local-only"];
for (const phrase of banned) {
  const hits = narrativeFiles.filter((file) => readFileSync(file, "utf8").toLowerCase().includes(phrase.toLowerCase()));
  check(hits.length === 0, `当前产品表面不再出现“${phrase}”${hits.length ? `（${hits.map((f) => f.replace(ROOT + "/", "")).join("、")}）` : ""}`);
}
check(
  !existsSync(join(APP, "src/lib/providers.ts")) && !/prov_(?:name|note|group)_(?:ollama|lmstudio|local)/.test(i18n),
  "不保留本机模型或用户自选服务商的旧产品分支"
);

console.log("\n单一认证与已退役残骸边界");
check(!/route === "\/public-config"/.test(worker) && !workerSchema.includes('"/public-config"'), "Worker 不再向运行时客户端分发旧认证配置");
check(!/SUPABASE_URL|SUPABASE_ANON_KEY/.test(worker) && !/SUPABASE_URL|SUPABASE_ANON_KEY/.test(workerSchema), "Worker 与配置 Schema 不再保留 Supabase 双轨");
check(!/VITE_SUPABASE_URL|VITE_SUPABASE_ANON_KEY/.test(auth), "前端 auth.ts 不再保留 Supabase 双轨");
check(!existsSync(join(ROOT, "supabase")), "已退役的 supabase/ 目录不再留在仓库");

console.log("\n品牌认证邮件");
check(/https:\/\/api\.resend\.com\/emails/.test(mailResend), "事务邮件由统一 Resend 通道发送");
check(/"Idempotency-Key"/.test(mailResend), "事务邮件提供幂等键，避免重复投递");
check(!/student-verification/.test(authMailer), "AuthMailer 独立于学生核验业务模块");
check(/renderAuthEmail/.test(authMailer) && /html:\s*rendered\.html/.test(authMailer), "AuthMailer 发送品牌 HTML + 纯文本认证邮件");
check(/gr_lang/.test(mailTemplates) && /email-art\//.test(mailTemplates), "认证邮件支持双语与受控产品域插画");
check(/let redirectFlight: Promise<RedirectResult> \| null/.test(auth), "开发态重放也只消费一次认证回跳");

console.log("\n浏览器安全响应头");
for (const name of ["Strict-Transport-Security", "X-Content-Type-Options", "Referrer-Policy", "Permissions-Policy", "Content-Security-Policy"]) {
  check(headers.includes(name), `${name} 已写入 Pages 响应头`);
}
check(/frame-ancestors 'self'/.test(headers) && /X-Frame-Options: SAMEORIGIN/.test(headers), "只允许官网同源嵌入隔离展示台");
check(/https:\/\/challenges\.cloudflare\.com/.test(headers), "CSP 只为 Turnstile 放行所需脚本与 frame 来源");
const inlineScript = source("app-v2/index.html").match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
const inlineHash = `sha256-${createHash("sha256").update(inlineScript).digest("base64")}`;
check(!!inlineScript && headers.includes(`'${inlineHash}'`), "CSP 内联脚本哈希与实际首屏脚本一致");

if (failures.length) {
  console.error(`\n认证边界卡口失败：${failures.length}/${count}`);
  process.exit(1);
}
console.log(`\n认证边界卡口通过：${count}/${count}`);
