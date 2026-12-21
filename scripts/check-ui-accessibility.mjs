#!/usr/bin/env node
/** Offline real-component checks: Chromium/Firefox/WebKit, axe, keyboard, IME,
 * field errors, narrow/short screens, text resizing, dark/warm and forced colors.
 * Install engines explicitly: cd app-v2 && npx playwright install firefox webkit
 * Uses only fictional ui.html; blocks external requests and service workers.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { unusedLoopbackPort } from "./lib/loopback-port.mjs";
import { chromePath } from "./lib/chrome-path.mjs";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const app = join(root, "app-v2");
const requireApp = createRequire(join(app, "package.json"));
const { chromium, firefox, webkit, expect } = requireApp("@playwright/test");
const { createServer } = await import(pathToFileURL(requireApp.resolve("vite")).href);
const { default: react } = await import(pathToFileURL(requireApp.resolve("@vitejs/plugin-react")).href);
const output = join(root, "reports/ui-accessibility");
// Firefox caps a bitmap dimension at 32767 pixels. Keep the complete evidence
// by capturing catalogue sections individually when the full document is taller.
async function captureCatalogue(page, filename) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  if (height < 30000) {
    await page.screenshot({ path: join(output, filename), fullPage: true });
    return;
  }
  await page.screenshot({ path: join(output, filename), fullPage: false });
  for (const section of await page.locator(".ui-section").all()) {
    const id = await section.getAttribute("id");
    await section.screenshot({ path: join(output, filename.replace(/\.png$/, `-${id}.png`)) });
  }
}
const temp = await mkdtemp(join(root, ".check-ui-a11y-"));
const requestedEngines = process.env.GR_UI_ENGINES?.split(",") ?? ["chromium", "firefox", "webkit"];
assert.ok(
  requestedEngines.length && requestedEngines.every((engine) => ["chromium", "firefox", "webkit"].includes(engine)),
);
const results = [];
const failures = [];
let server, browser;
let interrupted = false;
const stop = () => {
  interrupted = true;
  void browser?.close();
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
try {
  await mkdir(output, { recursive: true });
  server = await createServer({
    root: app,
    configFile: false,
    envFile: false,
    cacheDir: join(temp, "vite-cache"),
    plugins: [react()],
    optimizeDeps: { entries: [join(app, "ui.html")] },
    server: {
      host: "127.0.0.1",
      port: await unusedLoopbackPort(),
      strictPort: true,
      hmr: false,
      open: false,
      watch: null,
    },
    logLevel: "error",
  });
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  for (const [engine, launcher] of Object.entries({
    chromium,
    firefox,
    webkit,
  })) {
    if (!requestedEngines.includes(engine)) continue;
    if (interrupted) throw new Error("Interrupted");
    browser = await launcher.launch({
      headless: true,
      ...(engine === "chromium"
        ? {
            executablePath: chromePath(),
            args: process.env.CI ? ["--no-sandbox"] : [],
          }
        : {}),
    });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    const network = [];
    const errors = [];
    await context.route("**/*", (route) => {
      if (
        route
          .request()
          .url()
          .startsWith(origin + "/") ||
        /^(data|blob):/.test(route.request().url())
      )
        return route.continue();
      network.push(route.request().url());
      return route.abort();
    });
    await context.routeWebSocket(/.*/, (socket) => {
      // Vite's client can probe a fallback loopback socket even with HMR off.
      // Block it too; only non-loopback attempts count as external traffic.
      if (new URL(socket.url()).hostname !== "127.0.0.1") network.push(socket.url());
      socket.close();
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(15000);
    page.setDefaultNavigationTimeout(45000);
    await page.goto(`${origin}/ui.html`);
    await expect(page.locator("#ui-showcase")).toBeVisible();
    await page.addScriptTag({
      path: requireApp.resolve("axe-core/axe.min.js"),
    });
    async function scan(name) {
      // Theme attributes commit before every inherited computed style has
      // settled in WebKit. Wait for the actual rendered inheritance contract;
      // WebKit may defer style recalculation for display:none mobile navigation.
      // Check visible content; axe also excludes hidden subtrees. No timers,
      // theme overrides, scan retries or contrast exemptions.
      await page
        .waitForFunction(() => {
          const color = (node) => getComputedStyle(node).color;
          const body = color(document.body);
          return (
            [...document.querySelectorAll(".ui-header h1, .ui-jumps a, .catalog-palettes h3, .catalog-swatch code, .catalog-identity .ls-opp-title strong, .rfit-gate-need, .catalog-guidelines pre code")]
              .filter((node) => node.getClientRects().length > 0)
              .every((node) => color(node) === body) &&
            [...document.querySelectorAll(".btn-t")].every((node) => color(node) === color(node.parentElement))
          );
        })
        .catch(async (error) => {
          console.error(
            engine,
            name,
            await page.evaluate(() =>
              [...document.querySelectorAll(".ui-header h1, .ui-jumps a, .catalog-palettes h3, .catalog-swatch code, .catalog-identity .ls-opp-title strong, .rfit-gate-need, .catalog-guidelines pre code, .btn-t")]
                .map((node) => ({
                  tag: node.tagName,
                  cls: node.className,
                  text: node.textContent,
                  color: getComputedStyle(node).color,
                  parent: getComputedStyle(node.parentElement).color,
                  body: getComputedStyle(document.body).color,
                }))
                .filter((node) => node.color !== (node.cls.includes("btn-t") ? node.parent : node.body)),
            ),
          );
          throw error;
        });
      const colors = await page.evaluate(() => {
        const parent = document.querySelector("#sample-select");
        const label = parent?.querySelector(".sel-l");
        return parent && label
          ? {
              parent: getComputedStyle(parent).color,
              label: getComputedStyle(label).color,
            }
          : null;
      });
      if (colors) assert.equal(colors.parent, colors.label, `${engine}/${name}: inherited label color`);
      const violations = await page.evaluate(async () =>
        (
          await window.axe.run(document, {
            runOnly: {
              type: "tag",
              values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"],
            },
          })
        ).violations.map((v) => ({
          id: v.id,
          impact: v.impact,
          nodes: v.nodes.map((n) => ({
            target: n.target,
            summary: n.failureSummary,
          })),
        })),
      );
      for (const violation of violations)
        for (const node of violation.nodes) {
          node.observedColor = await page.evaluate((target) => {
            const element = document.querySelector(target[0]);
            return element ? getComputedStyle(element).color : null;
          }, node.target);
        }
      results.push({ engine, name, colors, violations });
      if (violations.length) console.error(JSON.stringify({ engine, name, violations }));
      if (violations.length) failures.push(`${engine}/${name}: ${violations.map((v) => v.id).join(", ")}`);
    }
    async function geometry(name) {
      const readGeometry = () => page.evaluate(() => {
        const width = innerWidth;
        const issues = [];
        for (const node of document.querySelectorAll('button,input,textarea,[role="dialog"]')) {
          if (!node.getClientRects().length) continue;
          const r = node.getBoundingClientRect();
          const s = getComputedStyle(node);
          // A real data table deliberately scrolls horizontally. Its off-screen
          // controls remain reachable through scrolling/keyboard focus.
          let scrollHost = node.parentElement;
          while (
            scrollHost &&
            !(
              scrollHost.scrollWidth > scrollHost.clientWidth + 2 &&
              /auto|scroll/.test(getComputedStyle(scrollHost).overflowX)
            )
          )
            scrollHost = scrollHost.parentElement;
          const scrollRect = scrollHost?.getBoundingClientRect();
          const containedScroller = scrollRect && scrollRect.left >= -1 && scrollRect.right <= width + 1;
          if ((r.left < -1 || r.right > width + 1) && !containedScroller)
            issues.push(`${node.id || node.className}: outside width`);
          if (
            node instanceof HTMLButtonElement &&
            s.textOverflow !== "ellipsis" &&
            node.scrollHeight > node.clientHeight + 2
          )
            issues.push(`${node.id || node.className}: clipped text`);
        }
        const overflow = [...document.querySelectorAll("body *")].filter((node) => {
          const rect = node.getBoundingClientRect();
          return rect.width && rect.right > width + 1 && !node.closest(".ptbl-scroll");
        }).slice(0, 20).map((node) => ({ tag: node.tagName, class: node.className, right: node.getBoundingClientRect().right, width: node.getBoundingClientRect().width }));
        return { width, scroll: document.documentElement.scrollWidth, issues, overflow };
      });
      // Viewport and root text-size changes trigger asynchronous ResizeObserver
      // updates in responsive components (including ResumeSheet). Assert the
      // resulting layout, allowing that update to commit; persistent overflow
      // still fails with the full geometry, without a fixed delay or exemption.
      await expect.poll(async () => {
        const geometry = await readGeometry();
        return geometry.scroll <= geometry.width + 1 && !geometry.issues.length
          ? null
          : geometry;
      }, { message: `${engine}/${name}: responsive geometry`, timeout: 5000 }).toBeNull();
    }
    for (const width of [1280, 390, 320])
      for (const lang of ["zh", "en"])
        for (const theme of ["light", "dark"])
          for (const paper of ["cool", "warm"]) {
            await page.setViewportSize({ width, height: 900 });
            await page.locator(`#lang-${lang}`).click();
            await page.locator(`#theme-${theme}`).click();
            await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
            await expect(page.locator("html")).toHaveAttribute("lang", lang === "zh" ? "zh-CN" : "en");
            await page.locator(`#paper-${paper}`).click();
            await expect(page.locator("html")).toHaveAttribute("data-paper", paper);
            await page.evaluate(
              () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
            );
            const name = `${width}-${lang}-${theme}-${paper}`;
            await scan(name);
            await geometry(name);
            if (
              paper === "cool" &&
              ((width === 1280 && lang === "zh" && theme === "light") ||
                (width === 390 && lang === "en" && theme === "dark"))
            ) {
              await captureCatalogue(page, `${engine}-${name}.png`);
            }
          }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.locator("#lang-en").click();
    await page.locator("#theme-light").click();
    const segments = page.locator('#sample-segmented [role="radio"]');

    await segments.first().focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.locator("#segment-value")).toHaveAttribute("data-value", "board");
    await page.keyboard.press("End");
    await expect(segments.last()).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(segments.first()).toBeFocused();
    assert.equal(await segments.evaluateAll((nodes) => nodes.filter((n) => n.tabIndex === 0).length), 1);
    await page.locator("#safe-form-action").click();
    await expect(page.locator("#safe-action-count")).toHaveText("1");
    await expect(page.locator("#validated-name")).not.toHaveAttribute("aria-invalid", "true");
    await page.locator("#validate-submit").click();
    await expect(page.locator("#validated-name")).toBeFocused();
    await expect(page.locator("#validated-name")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#validated-name")).toHaveAttribute(
      "aria-describedby",
      "validated-name-hint validated-name-error",
    );
    await scan("field-error");
    await page.locator("#validated-name").fill("Fictional material");
    await page.locator("#validate-submit").click();
    await expect(page.locator("#validation-result")).toHaveText("Example material saved.");
    await expect(page.locator("#validated-name")).not.toHaveAttribute("aria-invalid", "true");
    await page.locator("#sample-select").click();
    await page.keyboard.press("Escape");
    await expect(page.locator("#sample-select")).toBeFocused();
    // Closing a menu by clicking the adjacent field must not steal its focus.
    await page.locator("#sample-select").click();
    await page.locator("#sample-name").click();
    await expect(page.locator("#sample-name")).toBeFocused();
    await page.locator("#sample-search").click();
    await expect(page.locator(".search-select-popover input")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("#sample-search")).toBeFocused();
    await page.locator("#custom-search").click();
    const search = page.locator(".search-select-popover input");
    await search.fill("Fictional focus");
    await search.dispatchEvent("compositionstart");
    await page.keyboard.press("Enter");
    await expect(search).toBeVisible();
    await expect(page.locator("#custom-value")).toHaveAttribute("data-value", "");
    await search.dispatchEvent("compositionend");
    await page.keyboard.press("Enter");
    await expect(page.locator("#custom-value")).toHaveAttribute("data-value", "Fictional focus");
    await expect(page.locator("#custom-search")).toBeFocused();
    await page.locator("#custom-search").click();
    await search.fill("");
    await page.keyboard.press("ArrowDown");
    const active = await search.getAttribute("aria-activedescendant");
    assert.ok(active);
    assert.notEqual(await page.locator(`[id="${active}"]`).getAttribute("aria-disabled"), "true");
    await scan("search-open");
    await page.keyboard.press("Tab");
    await expect(page.locator(".search-select-popover")).toHaveCount(0);
    await page.locator("#long-copy").click();
    await page.setViewportSize({ width: 390, height: 420 });
    await page.locator("#dialog-open").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.locator("#dialog-name")).toBeFocused();
    await scan("short-dialog");
    await geometry("short-dialog");
    const bounds = await page.getByRole("dialog").boundingBox();
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 421);
    for (let n = 0; n < 8; n++) {
      await page.keyboard.press("Tab");
      assert.ok(await page.getByRole("dialog").evaluate((node) => node.contains(document.activeElement)));
    }
    await page.keyboard.press("Escape");
    await expect(page.locator("#dialog-open")).toBeFocused();
    await page.locator("#dialog-open").press("Enter");
    await expect(page.locator("#dialog-name")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("#dialog-open")).toBeFocused();
    await page.setViewportSize({ width: 640, height: 900 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await geometry("200-percent-text");
    await scan("200-percent-text");
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "";
    });
    if (engine === "chromium") {
      await page.emulateMedia({ forcedColors: "active" });
      await page.locator("#action-primary").focus();
      assert.notEqual(
        await page.locator("#action-primary").evaluate((node) => getComputedStyle(node).outlineStyle),
        "none",
      );
      await captureCatalogue(page, "chromium-forced-colors.png");
    }
    assert.deepEqual(network, [], "No external requests");
    assert.deepEqual(errors, [], "No page errors");
    console.log(`[ui-a11y] ${engine}: matrix, keyboard, IME, errors, short dialog, 200% text complete`);
    await context.close();
    // Viewport resizing can reset Chromium's touch emulation. A separate fixed
    // device context verifies the actual coarse-pointer contract using taps.
    const touchContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    await touchContext.route("**/*", (route) => {
      if (
        route
          .request()
          .url()
          .startsWith(origin + "/") ||
        /^(data|blob):/.test(route.request().url())
      )
        return route.continue();
      network.push(route.request().url());
      return route.abort();
    });
    await touchContext.routeWebSocket(/.*/, (socket) => {
      if (new URL(socket.url()).hostname !== "127.0.0.1") network.push(socket.url());
      socket.close();
    });
    const touch = await touchContext.newPage();
    touch.on("pageerror", (error) => errors.push(error.message));
    await touch.goto(`${origin}/ui.html`);
    await touch.waitForSelector("#sample-segmented");
    assert.equal(
      await touch.evaluate(() => matchMedia("(pointer: coarse)").matches),
      true,
      `${engine}: touch emulation active`,
    );
    const targets = await touch.locator("#sample-segmented button, #icon-toggle, #sample-select").evaluateAll((nodes) =>
      nodes.map((node) => ({
        id: node.id || node.className,
        height: node.getBoundingClientRect().height,
      })),
    );
    assert.ok(
      targets.every((node) => node.height >= 43.5),
      `${engine}: 44px touch targets ${JSON.stringify(targets)}`,
    );
    await touch.locator("#sample-search").tap();
    await expect(touch.locator(".search-select-popover input")).toBeFocused();
    await touch.locator(".search-select-option").first().tap();
    await expect(touch.locator("#search-value")).toHaveAttribute("data-value", "product");
    await touch.locator("#dialog-open").tap();
    await expect(touch.locator("#dialog-name")).toBeFocused();
    await touch.locator(".ui-dialog .dlg-x").tap();
    await expect(touch.locator("#dialog-open")).toBeFocused();
    assert.ok(await touch.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await captureCatalogue(touch, `${engine}-touch-390.png`);
    assert.deepEqual(network, [], "Touch context has no external requests");
    assert.deepEqual(errors, [], "Touch context has no page errors");
    await touchContext.close();
    await browser.close();
    browser = null;
  }
  await writeFile(join(output, "results.json"), JSON.stringify({ results, failures }, null, 2));
  assert.deepEqual(failures, [], "Accessibility findings (see reports/ui-accessibility/results.json)");
  console.log(
    `[ui-a11y] PASS ${results.length} scans across ${requestedEngines.length} browser engines; external requests 0`,
  );
} finally {
  await writeFile(join(output, "results.json"), JSON.stringify({ results, failures }, null, 2));
  await browser?.close();
  await server?.close();
  await rm(temp, { recursive: true, force: true });
  process.removeListener("SIGINT", stop);
  process.removeListener("SIGTERM", stop);
}
