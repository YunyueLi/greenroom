#!/usr/bin/env node
/** Full catalogue: real views, searchable coverage and in-memory side effects. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtemp, rm, mkdir, readFile } from "node:fs/promises";
import { unusedLoopbackPort } from "./lib/loopback-port.mjs";
import { chromePath } from "./lib/chrome-path.mjs";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const app = join(root, "app-v2");
const requireApp = createRequire(join(app, "package.json"));
const { chromium, expect } = requireApp("@playwright/test");
const { createServer } = await import(pathToFileURL(requireApp.resolve("vite")).href);
const { default: react } = await import(pathToFileURL(requireApp.resolve("@vitejs/plugin-react")).href);
const { build } = requireApp("esbuild");
const registryBuild = await build({
  entryPoints: [join(app, "src/dev/catalog/registry.ts")],
  bundle: true,
  write: false,
  format: "esm",
});
const { componentCatalog, sections } = await import(
  "data:text/javascript;base64," + Buffer.from(registryBuild.outputFiles[0].text).toString("base64")
);
const inventory = JSON.parse(await readFile(join(app, "src/dev/catalog/inventory.generated.json"), "utf8"));
const temp = await mkdtemp(join(root, ".check-ui-catalog-"));
const output = join(root, "reports/ui-catalog");
let server, browser, page;
let count = 0;
const network = [],
  errors = [];
async function check(label, fn) {
  await fn();
  count++;
  console.log(`✓ ${label}`);
}
try {
  await mkdir(output, { recursive: true });
  server = await createServer({
    root: app,
    configFile: false,
    envFile: false,
    cacheDir: join(temp, "vite"),
    plugins: [react()],
    optimizeDeps: { entries: [join(app, "ui.html")] },
    server: {
      host: "127.0.0.1",
      port: await unusedLoopbackPort(),
      strictPort: true,
      hmr: false,
      watch: null,
    },
    logLevel: "error",
  });
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({
    executablePath: chromePath(),
    headless: true,
    args: process.env.CI ? ["--no-sandbox"] : [],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  await context.addInitScript(() => {
    localStorage.setItem("catalog-sentinel", "unchanged");
    sessionStorage.setItem("catalog-sentinel", "unchanged");
  });
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (/^(data|blob):/.test(url) || (url.startsWith(origin + "/") && !/\/api\//.test(url))) return route.continue();
    network.push(url);
    return route.abort();
  });
  await context.routeWebSocket(/.*/, (socket) => {
    if (new URL(socket.url()).hostname !== "127.0.0.1") network.push(socket.url());
    socket.close();
  });
  page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(12000);
  await page.goto(origin + "/ui.html");
  await expect(page.locator("#ui-showcase")).toBeVisible();
  await check("Every registered example, section and source has an actual destination", async () => {
    for (const item of componentCatalog) await expect(page.locator(`#component-${item.id}`)).toHaveCount(1);
    for (const section of sections) await expect(page.locator(`#${section.id}`)).toHaveCount(1);
    await expect(page.locator(".catalog-source-row")).toHaveCount(inventory.length);
    assert.equal(await page.getByText("此项缺少目录说明，需要补充。", { exact: true }).count(), 0);
    const broken = await page
      .locator('a[href^="#"]')
      .evaluateAll((links) =>
        links
          .filter((a) => !document.getElementById(a.getAttribute("href").slice(1)))
          .map((a) => a.getAttribute("href")),
      );
    assert.deepEqual(broken, []);
  });
  await check("Search navigates to the matching live example and expands its usage", async () => {
    await page.locator("#catalog-search").fill("表格");
    await page.locator(".catalog-results a").click();
    await expect(page.locator("#component-pipeline-table")).toHaveAttribute("open", "");
    await page.locator("#catalog-search").fill("no-component-123");
    await expect(page.locator(".catalog-results [role=status]")).toHaveText("0 个结果");
    await page.locator("#catalog-search").fill("");
    await page.locator("#catalog-source-search").fill("Composer");
    await expect(page.locator(".catalog-source-row")).toHaveCount(4);
    await page.locator("#catalog-source-search").fill("");
  });
  await check("Real table can open rows, add, clear and restore memory fixtures", async () => {
    const table = page.locator("#catalog-pipeline");
    await expect(table.locator("table tbody tr")).toHaveCount(3);
    await table.locator("table").getByText("山岚实验室", { exact: true }).click();
    await expect(page.getByRole("region", { name: "示例机会详情" })).toBeVisible();
    await page.getByRole("button", { name: "收起详情", exact: true }).click();
    await page.locator("#catalog-add-opportunity").click();
    await expect(table.locator("table tbody tr")).toHaveCount(4);
    await page.locator("#catalog-empty-table").click();
    await expect(table.locator("table tbody tr")).toHaveCount(0);
    await page.locator("#catalog-reset-table").click();
    await expect(table.locator("table tbody tr")).toHaveCount(3);
    // Wide data columns deliberately scroll: keyboard focus must reveal them.
    const lastHeader = table.locator("thead button").last();
    await lastHeader.focus();
    const reachable = await lastHeader.evaluate((node) => {
      const r = node.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth;
    });
    assert.ok(reachable, "Last table header remains keyboard reachable");
  });
  await check("Current welcome uses the green doorway; legacy SVG stays a fallback", async () => {
    const art = page.locator(".catalog-assistant-art img");
    await expect(art).toHaveAttribute("src", /art-greenroom-door/);
    await expect(page.locator(".catalog-brand .aimk")).toHaveCount(0);
    assert.ok(await art.evaluate((image) => image.complete && image.naturalWidth > 0));
  });
  await check("Stage menu changes the local opportunity", async () => {
    const stage = page.locator(".catalog-opportunity .stagemenu-btn");
    await stage.click();
    await page.getByRole("menuitem", { name: "已投递", exact: true }).click();
    await expect(stage).toHaveAccessibleName(/已投递/);
  });
  await check("Command palette handles keyboard selection, IME and exact focus return", async () => {
    const trigger = page.locator("#catalog-command-open");
    await trigger.click();
    const input = page.locator(".cmd-input");
    await expect(input).toBeFocused();
    await input.fill("简历");
    await input.dispatchEvent("keydown", {
      key: "Enter",
      code: "Enter",
      isComposing: true,
    });
    await expect(input).toBeVisible();
    await input.press("ArrowDown");
    await input.press("Home");
    await input.press("Escape");
    await expect(trigger).toBeFocused();
    await trigger.press("Enter");
    await input.fill("无匹配的虚构问题");
    await input.press("Enter");
    await expect(input).toHaveCount(0);
    await expect(page.locator("#catalog-command-result")).toContainText("无匹配的虚构问题");
  });
  await check("Composer sends locally, completes, recalls history, accepts IME and stops", async () => {
    const input = page.locator(".catalog-conversation textarea");
    await input.fill("虚构项目问题");
    await input.dispatchEvent("keydown", {
      key: "Enter",
      code: "Enter",
      isComposing: true,
    });
    await expect(input).toHaveValue("虚构项目问题");
    await input.press("Enter");
    await expect(page.locator("#catalog-complete-reply")).toBeEnabled();
    await page.locator("#catalog-complete-reply").click();
    await expect(page.locator(".catalog-transcript .is-gr")).toBeVisible();
    await input.press("ArrowUp");
    await expect(input).toHaveValue("虚构项目问题");
    await input.press("Enter");
    await input.press("Escape");
    await expect(page.locator("#catalog-composer-status")).toContainText("演示已停止");
    await page.locator("#catalog-add-attachment").click();
    await expect(page.locator(".catalog-conversation")).toContainText("example-1.txt");
    await page.locator(".catalog-conversation").getByRole("button", { name: "移除", exact: true }).click();
  });
  await check("Resume uses actual language and watermark rendering", async () => {
    await page.locator("#catalog-resume-en").click();
    await expect(page.locator("#catalog-resume-sheet")).toContainText("Alex Lin");
    await page.locator("#catalog-watermark").click();
    await expect(page.locator('#catalog-resume-sheet [class*="watermark"]').first()).toBeVisible();
    await page.locator("#catalog-resume-zh").click();
    await page.locator("#catalog-watermark").click();
  });
  await check("Confirmation cancels or removes only the reversible memory example", async () => {
    await page.locator("#catalog-confirm-open").click();
    await page.getByRole("dialog").getByRole("button", { name: "取消", exact: true }).last().click();
    await expect(page.locator("#catalog-confirm-open")).toBeFocused();
    await page.locator("#catalog-confirm-open").click();
    await page.getByRole("dialog").getByRole("button", { name: "移除示例", exact: true }).click();
    await expect(page.locator("#catalog-confirm-open")).toBeDisabled();
    await page.getByRole("button", { name: "重置示例", exact: true }).click();
    await expect(page.locator("#catalog-confirm-open")).toBeEnabled();
  });
  await check("Mobile catalogue navigation stays usable and page remains contained", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "浏览目录", exact: true }).click();
    await page.locator("#catalog-search").fill("简历");
    await expect(page.locator(".catalog-results a")).not.toHaveCount(0);
    await page.locator(".catalog-results a").first().click();
    await expect(page.locator("#catalog-navigation")).not.toBeVisible();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  });
  await check("No account persistence, external requests or runtime exceptions", async () => {
    const storage = await page.evaluate(() => ({
      local: { ...localStorage },
      session: { ...sessionStorage },
    }));
    assert.deepEqual(storage, {
      local: { "catalog-sentinel": "unchanged" },
      session: { "catalog-sentinel": "unchanged" },
    });
    assert.deepEqual(network, []);
    assert.deepEqual(errors, []);
  });
  console.log(
    `Catalogue passed: ${count} groups, ${componentCatalog.length} examples, ${inventory.length} source files, no external requests.`,
  );
} catch (error) {
  await page?.screenshot({ path: join(output, "catalog-failure.png") }).catch(() => {});
  throw error;
} finally {
  await browser?.close();
  await server?.close();
  await rm(temp, { recursive: true, force: true });
}
