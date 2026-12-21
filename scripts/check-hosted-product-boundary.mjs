#!/usr/bin/env node
/* Greenroom 托管产品边界的静态回归门禁。

   历史安全台账与已被取代的 ADR 会保留旧术语，不能拿它们当活动合同；因此本检查只扫
   活动 Worker 运行时、部署配置、测试入口和面向使用者的产品文档。运行时副作用边界
   另由 worker/test/security/hosted-product-boundary.test.js 用出站计数验证。 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];
const text = (path) => readFileSync(join(ROOT, path), "utf8");
const fail = (path, message) => failures.push(`${path}: ${message}`);

function filesUnder(path) {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const next = join(dir, entry.name);
      if (entry.isDirectory()) walk(next);
      else out.push(next);
    }
  };
  walk(path);
  return out;
}

const schema = text("worker/src/config/schema.js");
if (!/export const MODES\s*=\s*\[\s*["']production["']\s*,\s*["']staging["']\s*\]/.test(schema)) {
  fail("worker/src/config/schema.js", "MODES 必须精确等于 production、staging");
}

const runtimeFiles = [...filesUnder("worker/src").filter((p) => p.endsWith(".js")), "worker/wrangler.jsonc"];
const forbiddenRuntime = [
  [/self[ -]?host/i, "重新出现非托管产品模式"],
  [/自部署|自托管/, "重新出现非托管产品模式"],
  [/APP_ORIGINS_EXTRA/, "重新出现动态附加 Origin 名单"],
  [/meter\s*:\s*false/, "重新出现免计量 gate 结果"],
  [/not-applicable/, "重新出现能力不适用旁路"],
  [/isLocalUpstream/, "重新出现本机上游免密钥判断"],
  [/ungated\s+(proxy|model)/i, "重新出现无门禁模型描述或路径"],
];
for (const path of runtimeFiles) {
  const source = text(path);
  for (const [pattern, message] of forbiddenRuntime) {
    if (pattern.test(source)) fail(path, message);
  }
}
const workerRuntime = text("worker/src/index.js");
if (!/route === ["']\/api\/icon["'][^\n]*return txt\(["']not found["'], 404\)/.test(workerRuntime)) {
  fail("worker/src/index.js", "长尾图标代理必须固定退役为 404");
}
if (/route === ["']\/api\/icon["'][^\n]*serveIcon/.test(workerRuntime)) {
  fail("worker/src/index.js", "长尾图标路由不得恢复第三方抓取");
}
const companyLogoRuntime = text("app-v2/src/lib/company-logo.ts");
for (const host of ["google.com/s2/favicons", "icon.horse", "icons.duckduckgo.com"]) {
  if (companyLogoRuntime.includes(`https://${host}`)) fail("app-v2/src/lib/company-logo.ts", `运行时不得向 ${host} 请求公司图标`);
}
if (!/export function logoUrls\([\s\S]*?return \[\];/.test(companyLogoRuntime)) {
  fail("app-v2/src/lib/company-logo.ts", "长尾公司图标必须只使用本地回退，不生成远程候选地址");
}

const harnessFiles = [
  "worker/vitest.config.js",
  "scripts/check-gen.mjs",
  "scripts/check-share.mjs",
  "scripts/check-cn-jobs.mjs",
];
for (const path of harnessFiles) {
  const source = text(path);
  if (/APP_MODE\s*:\s*["'](?:selfhost|test)["']/.test(source)) {
    fail(path, "测试入口不得使用宽松 APP_MODE");
  }
}
if (!/APP_MODE\s*:\s*["']staging["']/.test(text("worker/vitest.config.js"))) {
  fail("worker/vitest.config.js", "测试基线必须显式使用 staging");
}
const completeHostedTestKeys = [
  "APP_ORIGINS",
  "API_VERSION",
  "AUTH_PROVIDER",
  "AUTH_BASE_URL",
  "ADMIN_EMAILS",
  "MODEL_API_BASE",
  "MODEL_NAME",
  "MODEL_API_KEY",
];
for (const path of ["worker/vitest.config.js", "worker/test/helpers/setup.js"]) {
  const source = text(path);
  for (const key of completeHostedTestKeys) {
    if (!new RegExp(`\\b${key}\\s*:`).test(source)) fail(path, `完整 staging 假资源缺少 ${key}`);
  }
}

const activeDocs = [
  "README.md",
  "README.zh-CN.md",
  "docs/PRODUCT.md",
  "CONTRIBUTING.md",
  "worker/README.md",
  "prompts/README.md",
  "docs/prompt-registry.md",
  "docs/cloud-sync.md",
  "docs/realtime-bridge.md",
  "docs/workspace-spec.md",
];
const forbiddenDocs = /APP_ORIGINS_EXTRA|免登录模型|免计费模型/i;
for (const path of activeDocs) {
  if (forbiddenDocs.test(text(path))) fail(path, "活动产品文档重新引入认证或计费旁路");
}
const productEntryDocs = ["README.md", "README.zh-CN.md"];
const forbiddenAlternativeProduct =
  /local[- ]?first|本地优先|your machine|你的电脑|prep with claude|配合 Claude 备战|install the skills|安装 skills/i;
for (const path of productEntryDocs) {
  if (forbiddenAlternativeProduct.test(text(path))) {
    fail(path, "产品入口文档重新把本机文件或 skills 包装成 Greenroom 的替代使用路径");
  }
}

const pagesBuild = text("scripts/build-pages.sh");
const appEntry = text("app-v2/index.html");
for (const path of ["app-v2/public/manifest.webmanifest", "site.webmanifest"]) {
  if (existsSync(join(ROOT, path))) fail(path, "不得恢复可安装 PWA 清单");
}
if (/rel=["']manifest["']|(?:apple-)?mobile-web-app-capable/i.test(appEntry)) {
  fail("app-v2/index.html", "V2 Web 不得重新声明为可安装 PWA");
}
if (/manifest\.webmanifest|site\.webmanifest/.test(pagesBuild)) {
  fail("scripts/build-pages.sh", "Pages 构建不得发布 PWA 清单");
}

const retiredClientPaths = [
  "desktop",
  ".github/workflows/desktop-mac.yml",
  ".github/workflows/publish-mac.yml",
  "extension/link.js",
  "app-v2/src/lib/desktop.ts",
];
for (const path of retiredClientPaths) {
  if (existsSync(join(ROOT, path))) fail(path, "旧桌面客户端、分发或配对代码必须保持退役");
}
for (const path of ["extension/background.js", "extension/popup.html", "extension/popup.js"]) {
  if (/greenroomDesktop|linkPair|desktop_link|本机程序|desktop app pairing/i.test(text(path))) {
    fail(path, "浏览器扩展不得恢复旧桌面客户端配对入口");
  }
}

const retiredV1Paths = [
  "app",
  "serve.py",
  "OPEN_CORE.md",
  "scripts/sync-from-public.sh",
  "index.html",
  "404.html",
  "desktop/src-tauri",
  "desktop/src",
  "desktop/package.json",
  "desktop/package-lock.json",
  "tools/embed-demo.py",
  "tools/embed-knowledge.py",
  "tools/embed-avatars.py",
  "tools/srs-parity.mjs",
  "start.sh",
  "CLAUDE.md",
];
for (const path of retiredV1Paths) {
  if (existsSync(join(ROOT, path))) fail(path, "已退役的 V1 或双仓遗留文件必须保持删除");
}
if (/copy_file\s+app\/|v1-retired|app\/greenroom\.html|app\/srs\.js/.test(pagesBuild)) {
  fail("scripts/build-pages.sh", "Pages 构建不得复制任何 V1 页面、迁移页或运行时");
}
const redirects = text("config/pages/_redirects");
const headers = text("config/pages/_headers");

if (existsSync(join(ROOT, "admin.html"))) fail("admin.html", "静态成本后台必须退休，管理功能只保留 V2 运营控制台");
if (/copy_file\s+admin\.html/.test(pagesBuild)) fail("scripts/build-pages.sh", "Pages 不得继续发布第二套管理员前端");
for (const [from, to] of [["/admin.html", "/admin/costs"], ["/admin/commercialization", "/admin"]]) {
  if (!new RegExp(`^${from.replace(".", "\\.")}\\s+${to}\\s+301$`, "m").test(redirects)) {
    fail("_redirects", `${from} 必须永久跳转到统一运营控制台 ${to}`);
  }
}
for (const route of ["/admin", "/admin/*"]) {
  if (!new RegExp(`^${route.replace("*", "\\*")}\\n\\s+Cache-Control:\\s+no-cache$`, "m").test(headers)) {
    fail("_headers", `${route} 必须与其他 V2 入口一样禁止复用陈旧 HTML`);
  }
}
const studentAutomation = text("worker/src/commercialization/student-verification-automation.js");
if (!studentAutomation.includes('new URL("/admin/review"')) {
  fail("worker/src/commercialization/student-verification-automation.js", "管理员审核提醒必须直达统一控制台的学生审核分区");
}
if (/admin\/commercialization#student-review/.test(studentAutomation)) {
  fail("worker/src/commercialization/student-verification-automation.js", "管理员提醒不得继续指向已退休的商业化前端");
}

const artifactManifest = text("release/artifact-manifest.json");
for (const forbidden of ["serve.py", "app/", "app/greenroom.html", "greenroom-console.html", "desktop/src-tauri/"]) {
  if (artifactManifest.includes(forbidden)) fail("release/artifact-manifest.json", `Release 重新包含 ${forbidden}`);
}
const releaseWorkflow = text(".github/workflows/release.yml");
if (/cp\s+app\/greenroom\.html|dist\/greenroom-console\.html/.test(releaseWorkflow)) {
  fail(".github/workflows/release.yml", "Release 重新分发旧版控制台");
}

/* 服务端任务名与静态客户端是同一份产品契约。只发 Pages 会让新客户端
   命中旧 Worker 的 unknown-task；因此主分支发布必须先 Worker、后 Pages。 */
const deployWorkflow = text(".github/workflows/deploy-pages.yml");
const workerDeployAt = deployWorkflow.indexOf("name: Deploy Worker before Pages");
const pagesDeployAt = deployWorkflow.indexOf("name: Deploy to Cloudflare Pages");
if (workerDeployAt < 0 || pagesDeployAt < 0 || workerDeployAt >= pagesDeployAt) {
  fail(".github/workflows/deploy-pages.yml", "主分支必须先发布 Worker，成功后才能发布 Pages");
}
if (!/name: Deploy Worker before Pages[\s\S]*?wrangler@4\.124\.0 deploy --env=""/.test(deployWorkflow)) {
  fail(".github/workflows/deploy-pages.yml", "Worker 必须用锁定的 Wrangler 版本明确发布 production 环境");
}
if (!/name: Verify the live Worker[\s\S]*?greenroom-api\.ungetsu\.net\/health\/ready[\s\S]*?apiVersion === "1"/.test(deployWorkflow)) {
  fail(".github/workflows/deploy-pages.yml", "Pages 发布前必须验证线上 Worker 就绪且契约版本正确");
}

const previewWorkflow = text(".github/workflows/preview-pages.yml");
const previewDeploy = previewWorkflow.match(/- name: Deploy preview[\s\S]*?(?=\n\s*- name:|$)/)?.[0] || "";
if (!/PREVIEW_REF:\s*\$\{\{\s*github\.head_ref\s*\|\|\s*github\.ref_name\s*\}\}/.test(previewDeploy)) {
  fail(".github/workflows/preview-pages.yml", "PR 分支名必须只通过环境变量进入部署步骤");
}
const previewRun = previewDeploy.match(/\n\s*run:\s*\|([\s\S]*)/)?.[1] || "";
if (/\$\{\{\s*github\.(?:head_ref|ref_name)/.test(previewRun)) {
  fail(".github/workflows/preview-pages.yml", "不可信分支名不得展开进 shell 源码");
}
if (!/printf\s+'%s'\s+'?"?\$PREVIEW_REF"?'?\s*\|\s*tr\s+'\/_'\s+'-'\s*\|\s*tr\s+-cd\s+'a-zA-Z0-9-'\s*\|\s*cut\s+-c1-28/.test(previewRun)) {
  fail(".github/workflows/preview-pages.yml", "预览分支名必须限制字符集并截断长度");
}
if (!/--branch="\$branch"/.test(previewRun)) {
  fail(".github/workflows/preview-pages.yml", "清洗后的预览分支参数必须保持 shell 引号");
}
for (const path of filesUnder(".github/workflows").filter((p) => /\.ya?ml$/.test(p))) {
  if (/wrangler@(?:latest|\^|~|\*)/i.test(text(path))) fail(path, "Wrangler 必须固定到审计过的精确版本");
}

const wrangler = text("worker/wrangler.jsonc");
const originLists = [...wrangler.matchAll(/"APP_ORIGINS"\s*:\s*"([^"]*)"/g)].map((match) => match[1]);
if (originLists.length !== 2) {
  fail("worker/wrangler.jsonc", "必须分别且只声明 production、staging 两份 APP_ORIGINS");
}
const productionOrigins = originLists[0] || "";
const stagingOrigins = originLists[1] || "";
if (productionOrigins !== "https://greenroom.ungetsu.net") {
  fail("worker/wrangler.jsonc", "production APP_ORIGINS 必须只包含正式产品域");
}
if (/localhost|127\.0\.0\.1|pages\.dev/.test(productionOrigins)) {
  fail("worker/wrangler.jsonc", "production APP_ORIGINS 不得包含本机或动态预览域");
}
const requiredStagingOrigins = [
  "https://preview.greenroom.ungetsu.net",
  "http://localhost:5347",
  "http://127.0.0.1:5347",
];
if (stagingOrigins.split(",").sort().join(",") !== requiredStagingOrigins.sort().join(",")) {
  fail("worker/wrangler.jsonc", "staging APP_ORIGINS 必须精确等于固定预览域与两条内部开发来源");
}
if (/pages\.dev|\*/.test(stagingOrigins)) {
  fail("worker/wrangler.jsonc", "staging APP_ORIGINS 不得包含动态预览域或通配");
}
if (!/"staging"\s*:\s*\{[\s\S]*?"APP_MODE"\s*:\s*"staging"/.test(wrangler)) {
  fail("worker/wrangler.jsonc", "缺少显式且独立的 staging 环境脚手架");
}
if (!/"staging"\s*:\s*\{[\s\S]*?"routes"\s*:\s*\[\s*\]/.test(wrangler)) {
  fail("worker/wrangler.jsonc", "staging 必须显式使用空 routes，不能继承 production 自定义域");
}
if (!/"staging"\s*:\s*\{[\s\S]*?"d1_databases"\s*:\s*\[\s*\]/.test(wrangler)) {
  fail("worker/wrangler.jsonc", "独立 staging D1 建立前必须显式使用空绑定并失败关闭");
}

const oldContract = "worker/test/security/selfhost-contract.test.js";
if (existsSync(join(ROOT, oldContract))) fail(oldContract, "旧的宽松模式契约测试必须删除");
const boundary = "worker/test/security/hosted-product-boundary.test.js";
if (!existsSync(join(ROOT, boundary))) {
  fail(boundary, "缺少托管产品边界运行时测试");
} else {
  const source = text(boundary);
  for (const required of ["selfhost", "test", "development", "production", "staging", "modelCalls", "asrCalls"]) {
    if (!source.includes(required)) fail(boundary, `缺少 ${required} 边界断言`);
  }
}

if (failures.length) {
  console.error("托管产品边界检查失败：\n" + failures.map((v) => `  - ${v}`).join("\n"));
  process.exit(1);
}

console.log(`托管产品边界检查通过：${runtimeFiles.length} 个运行时文件、${harnessFiles.length} 个测试入口、${activeDocs.length} 份活动文档。`);
