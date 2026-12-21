#!/usr/bin/env node

/* Exercise the production showcase navigator and auth guard in an isolated
 * browser. No account, cloud endpoint or model is used; external requests are blocked. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromePath } from "./lib/chrome-path.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(ROOT, "app-v2");
const require = createRequire(join(APP, "package.json"));
const { createServer } = await import(pathToFileURL(require.resolve("vite")).href);
const puppeteer = (await import(pathToFileURL(require.resolve("puppeteer-core")).href)).default;
let base;
const vite = await createServer({
  root: APP,
  configFile: false,
  logLevel: "error",
  define: {
    /* Exercise the production iframe guard, including its top-level rejection. */
    "import.meta.env.DEV": "false",
    "import.meta.env.VITE_SUPABASE_URL": "undefined",
    "import.meta.env.VITE_SUPABASE_ANON_KEY": "undefined",
    "import.meta.env.VITE_TURNSTILE_SITE_KEY": "undefined",
  },
  server: { host: "127.0.0.1", port: 0, strictPort: false },
  plugins: [{
    name: "isolated-embed-navigation-fixture",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url !== "/__embed-navigation") return next();
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.end(`<!doctype html><html><body><iframe id="demo" title="Isolated product demo" src="${base}/app?embed=1" style="width:1360px;height:860px"></iframe></body></html>`);
      });
    },
  }],
});

let browser;
try {
  await vite.listen();
  const address = vite.httpServer.address();
  assert.ok(address && typeof address !== "string");
  base = `http://127.0.0.1:${address.port}`;
  const alternate = `http://localhost:${address.port}`;
  const executablePath = chromePath();
  assert.ok(executablePath, "Chrome or Chromium is required for the showcase navigation check");
  browser = await puppeteer.launch({ executablePath, headless: true, args: process.env.CI ? ["--no-sandbox"] : [] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = new URL(request.url());
    if ([base, alternate].includes(url.origin) || ["data:", "blob:"].includes(url.protocol)) {
      void request.continue();
    } else {
      void request.abort("blockedbyclient");
    }
  });

  const frame = async () => {
    const element = await page.waitForSelector("#demo");
    const child = await element.contentFrame();
    assert.ok(child);
    return child;
  };
  const navigate = (target) => page.evaluate(async (to) => {
    const { navInside } = await import("/src/screens/landing/ProductReel.tsx");
    navInside(document.querySelector("#demo"), to);
  }, target);
  const expectDemo = async (destination) => {
    const child = await frame();
    await child.waitForFunction((expected) => location.pathname + location.search + location.hash === expected || location.pathname === "/login", {}, destination);
    const actual = new URL(child.url());
    assert.equal(actual.pathname + actual.search + actual.hash, destination, "showcase navigation must reach the requested demo, not the login guard");
    await child.waitForSelector(".shell-surface", { timeout: 30000 });
    const state = await child.evaluate(async () => {
      const embed = await import("/src/lib/embed.ts");
      const auth = await import("/src/lib/auth.ts");
      return { trusted: embed.isTrustedEmbeddedDemo(), session: auth.getSession(), text: document.body.innerText };
    });
    assert.equal(state.trusted, true, "same-origin iframe must retain the trusted demo boundary");
    assert.equal(state.session, null, "demo navigation must not expose an account session");
    assert.doesNotMatch(state.text, /Embed Navigation Private Marker/, "demo navigation must not expose the real workspace cache");
  };

  await page.goto(`${base}/__embed-navigation`, { waitUntil: "domcontentloaded" });
  await expectDemo("/app?embed=1");
  const workspace = await (await frame()).evaluate(async () => (await import("/src/data/store.ts")).getWorkspace());
  workspace.profile = { ...workspace.profile, name: "Embed Navigation Private Marker" };
  await page.evaluate((value) => localStorage.setItem("gr_workspace", JSON.stringify(value)), workspace);
  const first = await frame();
  assert.ok(await first.$('a[href="/app/pipeline"]'), "fixture must cover the old link-click branch");
  await navigate("/app/pipeline");
  await expectDemo("/app/pipeline?embed=1");

  /* With no matching link, the same production entry must still reach the exact
   * destination, including pre-existing query parameters and the fragment. */
  await (await frame()).evaluate(() => document.querySelectorAll("a[href]").forEach((link) => link.remove()));
  await navigate("/app/studio?view=proof#summary");
  await expectDemo("/app/studio?view=proof&embed=1#summary");
  await navigate("/app/discover?embed=0&source=showcase");
  await expectDemo("/app/discover?embed=1&source=showcase");
  await navigate("/app");
  await expectDemo("/app?embed=1");

  await assert.rejects(navigate("https://example.invalid/app"), /same origin/);
  await expectDemo("/app?embed=1");

  /* A real top-level visit remains an authenticated product route, even when
   * somebody appends the public demo flag by hand. */
  for (const target of ["/app/pipeline", "/app/pipeline?embed=1"]) {
    await page.goto(base + target, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => location.pathname === "/login");
    assert.equal(new URL(page.url()).searchParams.get("next"), target);
    assert.equal(await page.$(".shell-surface"), null, "top-level visitor must not receive an anonymous workspace");
  }

  /* localhost and 127.0.0.1 are distinct origins. The exact same app must reject
   * a third-party parent rather than broadening the embed exception. */
  await page.goto(`${alternate}/__embed-navigation`, { waitUntil: "domcontentloaded" });
  const untrusted = await frame();
  await untrusted.waitForFunction(() => location.pathname === "/login");
  assert.equal(new URL(untrusted.url()).searchParams.get("next"), "/app?embed=1");
  assert.equal(await untrusted.$(".shell-surface"), null);
  console.log("check-embed-navigation: PASS (demo routes, query/hash, cache isolation, same-origin and auth boundaries)");
} finally {
  await browser?.close();
  await vite.close();
}
