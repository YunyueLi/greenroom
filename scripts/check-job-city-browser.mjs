#!/usr/bin/env node
// Mount the production picker and data modules; no test route enters the shipped application.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtemp, rm, mkdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { chromePath } from "./lib/chrome-path.mjs";
import { cityBrowserFaults } from "./lib/check-city-browser-faults.mjs";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(root, "app-v2/package.json"));
const { createServer } = await import(
  pathToFileURL(require.resolve("vite")).href
);
const puppeteer = require("puppeteer-core");
const profile = await mkdtemp(join(tmpdir(), "greenroom-city-browser-"));
const shots = process.env.GR_CITY_SHOTS;
if (shots) await mkdir(shots, { recursive: true });
const faults = cityBrowserFaults();
const server = await createServer({
  plugins: [{ name: "city-browser-faults", configureServer(server) {
    server.middlewares.use(faults.middleware);
  } }],
  root: join(root, "app-v2"),
  configFile: false,
  cacheDir: join(profile, "vite"),
  appType: "custom",
  logLevel: "error",
  esbuild: { jsx: "automatic" },
  optimizeDeps: {
    include: [
      "react",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "react-router-dom",
      "lucide-react",
      "@radix-ui/react-tooltip",
      "@radix-ui/react-dialog",
      "@radix-ui/react-popover",
    ],
  },
  server: { host: "127.0.0.1", port: 0 },
});
server.middlewares.use("/__city_search__", async (_req, res) => {
  res.setHeader("Content-Type", "text/html");
  res.end(
    await server.transformIndexHtml(
      "/__city_search__",
      `<html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import {JobLocationPicker} from '/src/components/JobLocationPicker.tsx';
import {LangProvider,useLang} from '/src/i18n.tsx';
import {passesFilters} from '/src/lib/job-sources.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/primitives.css';import '/src/styles/screens.css';
const jobs=[['shanghai-zh','上海'],['shanghai-en','Shanghai'],['beijing','北京']].map(([id,location])=>({id,location,source:'cn',company:'Example',role:'Product Manager',lang:'zh'}));
function Harness() {
  const [value, setValue] = React.useState(null);
  const {setLang} = useLang();
  const filtered = jobs.filter(hit => passesFilters(hit, {location:value})).map(hit => hit.id);
  return React.createElement('main', {style:{padding:32}},
    React.createElement('button', {id:'english',onClick:()=>setLang('en')}, 'English'),
    React.createElement(JobLocationPicker, {value,onChange:setValue}),
    React.createElement('output', {id:'selection'}, JSON.stringify(value)),
    React.createElement('output', {id:'filtered'}, JSON.stringify(filtered)));
}
createRoot(document.getElementById('root')).render(React.createElement(LangProvider,null,React.createElement(Harness)));
</script></body></html>`,
    ),
  );
});
let browser, page;
let phase = "initial lookup";
try {
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await puppeteer.launch({
    executablePath: chromePath(),
    headless: true,
    userDataDir: profile,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  page = await browser.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  let requests = [];
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    const url = request.url();
    if (url.includes("/job-cities/")) {
      requests.push(url);
    }
    const csc =
      "https://cdn.jsdelivr.net/npm/@countrystatecity/countries-browser@1.0.4/dist/";
    if (url.startsWith(csc)) {
      const relative = url.slice(csc.length);
      if (
        !/^data\/(states\/[A-Z]{2}|cities\/[A-Z]{2}-[A-Z0-9-]+)\.json$/.test(
          relative,
        )
      )
        throw new Error("Unexpected directory request");
      return request.respond({
        status: 200,
        contentType: "application/json",
        body: await readFile(
          join(
            dirname(require.resolve("@countrystatecity/countries-browser")),
            relative,
          ),
          "utf8",
        ),
      });
    }
    if (
      url.startsWith(base) ||
      url.startsWith("data:") ||
      url.startsWith("blob:")
    )
      return request.continue();
    return request.abort();
  });
  const cityInput = ".is-city .job-location-search input";
  const result = ".is-city .is-search-result";
  const setQuery = async (query) => {
    // Set the fixture query through one production React input event. Splitting
    // focus, deletion and insertion across browser commands admits focus changes
    // and intermediate queries. Keyboard navigation is asserted separately.
    await page.$eval(cityInput, (input, query) => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, query);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, query);
    assert.equal(await page.$eval(cityInput, input => input.value), query);
  };
  const waitCity = async (name) =>
    page.waitForFunction(
      (name) =>
        document
          .querySelector(".is-city .is-search-result")
          ?.textContent.includes(name),
      {},
      name,
    );
  const clear = async () => {
    await page.click(".job-location-actions .btn-ghost");
    await page.waitForFunction(() =>
      document.activeElement?.matches(".is-country input"),
    );
  };
  const open = async () => {
    await page.click(".disc-location-trigger");
    await page.waitForSelector(".job-location-panel");
  };
  await page.setViewport({ width: 1280, height: 800 });
  await page.goto(`${base}/__city_search__`, { waitUntil: "networkidle0" });
  await open();
  assert.equal(
    requests.length,
    0,
    "opening must not download global city shards",
  );
  await setQuery("上海");
  await waitCity("上海市");
  assert.match(
    await page.$eval(result, (x) => x.textContent),
    /中国大陆.*上海市/,
  );
  assert.equal(
    await page.$$(".is-country .is-selected").then((x) => x.length),
    0,
    "no country preselection needed",
  );
  await page.focus(cityInput);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() =>
    document.activeElement?.matches(".job-location-actions .btn-primary"),
  );
  assert.match(
    await page.$eval(".job-location-current strong", (x) => x.textContent),
    /中国大陆.*上海市/,
  );
  if (shots)
    await page.screenshot({ path: join(shots, "city-direct-desktop-zh.png") });
  await page.keyboard.press("Enter");
  const selected = JSON.parse(
    await page.$eval("#selection", (x) => x.textContent),
  );
  assert.equal(selected.countryCode, "CN");
  assert.equal(selected.regionCode, "31");
  assert.equal(selected.cityCode, "3101");
  assert.deepEqual(JSON.parse(await page.$eval("#filtered", x => x.textContent)), ["shanghai-zh", "shanghai-en"]);
  assert.ok(selected.matchTerms.some((x) => x.toLowerCase() === "shanghai"));
  await open();
  await page.waitForFunction(() =>
    document
      .querySelector(".is-city .is-selected")
      ?.textContent.includes("上海市"),
  );
  await setQuery("Tokyo");
  await waitCity("Tokyo");
  await page.click(result);
  assert.match(
    await page.$eval(".job-location-current strong", (x) => x.textContent),
    /日本.*Tokyo/,
  );
  await clear();
  assert.equal(
    await page.$eval(".job-location-current strong", (x) => x.textContent),
    "地点不限",
  );
  await setQuery("zzqq不存在");
  await page.waitForFunction(() =>
    document
      .querySelector(".is-city .job-location-empty")
      ?.textContent.includes("没有"),
  );
  // Failure and retry keep the query, and never mutate the applied selection.
  phase = "failed request and retry";
  faults.failNext();
  await setQuery("慕尼黑");
  await page.waitForSelector('.is-city [role="alert"]');
  assert.equal(faults.requests.at(-1)?.action, "fail", "the server must have returned the injected failure");
  assert.equal(await page.$eval(cityInput, (x) => x.value), "慕尼黑");
  await page.click('.is-city [role="alert"] button');
  await waitCity("Munich");
  assert.equal(
    JSON.parse(await page.$eval("#selection", (x) => x.textContent)).cityCode,
    "3101",
  );
  // A slower earlier request cannot replace the latest results.
  phase = "stale request exclusion";
  faults.blockNext();
  await setQuery("伦敦");
  await page.waitForFunction(() =>
    document.querySelector('.is-city [role="status"]'),
  );
  // The rendered loading state may precede the request reaching the server.
  await faults.waitUntilBlocked();
  assert(faults.blocked, 'the earlier shard must actually be in flight');
  const blockedPath = faults.requests.at(-1).path;
  await setQuery("上海");
  await waitCity("上海市");
  phase = "released stale response";
  const earlierResponse = page.waitForResponse(response => new URL(response.url()).pathname === blockedPath);
  faults.release();
  const response = await earlierResponse;
  assert.equal(response.status(), 200);
  await response.buffer();
  // Flush the completed earlier fetch and React paint, independent of unrelated
  // country-directory requests still running in the background.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.match(await page.$eval(result, (x) => x.textContent), /上海市/);
  await page.keyboard.press("Escape");
  await page.waitForSelector(".job-location-panel", { hidden: true });
  await page.click("#english");
  phase = "English lookup";
  await open();
  await setQuery("Shanghai");
  await waitCity("上海市");
  assert.match(
    await page.$eval(result, (x) => x.textContent),
    /Mainland China|China/,
  );
  if (shots)
    await page.screenshot({ path: join(shots, "city-direct-desktop-en.png") });
  await page.keyboard.press("Escape");
  // Phone entry is directly reachable before country/province selection.
  phase = "mobile lookup";
  await page.setViewport({
    width: 390,
    height: 844,
    isMobile: true,
    hasTouch: true,
  });
  await page.reload({ waitUntil: "networkidle0" });
  await open();
  await page.click(".job-location-direct");
  await page.waitForFunction(() =>
    document.activeElement?.matches(".is-city input"),
  );
  await setQuery("旧金山");
  await waitCity("San Francisco");
  const geometry = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > innerWidth,
    footer: document
      .querySelector(".job-location-footer")
      .getBoundingClientRect().bottom,
    visible: [...document.querySelectorAll(".job-location-pane")].filter(
      (x) => getComputedStyle(x).display !== "none",
    ).length,
  }));
  assert.equal(geometry.overflow, false);
  assert.ok(geometry.footer <= 844);
  assert.equal(geometry.visible, 1);
  if (shots)
    await page.screenshot({ path: join(shots, "city-direct-mobile-en.png") });
  await page.click(result);
  await page.click(".job-location-actions .btn-primary");
  assert.equal(
    JSON.parse(await page.$eval("#selection", (x) => x.textContent)).cityCode,
    "125809",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Production city picker: direct Chinese/English lookup, keyboard, complete identity, reopen, cross-country change, clear, empty/error/retry, stale-result exclusion, desktop and phone passed.",
  );
} catch (error) {
  console.error(JSON.stringify({ phase, cityRequests: faults.requests }));
  if (page) console.error(await page.$eval('.job-location-panel', panel => ({
    query: panel.querySelector('.is-city input')?.value,
    focus: document.activeElement?.getAttribute('placeholder'),
    city: panel.querySelector('.is-city')?.innerText.slice(0, 2000),
  })).catch(() => "Picker not open"));
  throw error;
} finally {
  faults.release();
  if (browser) await browser.close();
  await server.close();
  await rm(profile, { recursive: true, force: true });
}
