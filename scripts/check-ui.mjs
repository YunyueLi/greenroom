#!/usr/bin/env node
/**
 * Isolated, real-browser regression for app-v2/ui.html.
 *
 *   node scripts/check-ui.mjs
 *   node scripts/check-ui.mjs --shots
 *   node scripts/check-ui.mjs --shots=/tmp/greenroom-ui
 *   GR_CHROME=/absolute/path/to/chromium node scripts/check-ui.mjs
 *
 * Requires the existing app-v2 dependencies; never installs packages, loads the
 * production Vite config, connects to an existing browser, or calls an API.
 * Temporary Vite cache and Chromium profile live under this worktree and are
 * removed on success, failure, SIGINT and SIGTERM. Screenshots are opt-in;
 * explicit output paths may be outside the worktree (for example /tmp/ui-shots).
 *
 * Readiness is a visible main#ui-showcase; no extra readiness attribute needed.
 * Assertions use rendered DOM, computed styles and actual pointer/keyboard
 * interactions. Date edge cases additionally mount the real field in an isolated
 * fixture. No source matching. Deliberate single-line ellipsis is
 * allowed; clipped controls, hidden document overflow and escaped portals fail.
 * Reduced motion allows at most 10 ms and no active infinite repetition.
 */
import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import { access, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { unusedLoopbackPort } from './lib/loopback-port.mjs';
import { chromePath } from './lib/chrome-path.mjs';
import { checkResumeDates } from './lib/check-resume-dates.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP = join(ROOT, 'app-v2');
const requireApp = createRequire(join(APP, 'package.json'));
const TIMEOUT = 15_000;
const MENU = '[role="menu"]';
const SEARCH = '.search-select-popover';
const DIALOG = ':is([role="dialog"].dlg, [role="dialog"]:has(.dlg))';
const OPTION = `${SEARCH} [role="option"]`;
const FOCUSABLE = 'button, input, textarea, select, a[href], [tabindex], [contenteditable="true"]';

function parseArgs(args) {
  let shots;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--help' || arg === '-h') return { help: true };
    if (arg === '--shots' || arg.startsWith('--shots=')) {
      assert.equal(shots, undefined, '--shots can only be supplied once');
      if (arg.startsWith('--shots=')) {
        shots = arg.slice('--shots='.length);
        assert.ok(shots, '--shots= requires a directory');
      } else if (args[index + 1] && !args[index + 1].startsWith('-')) {
        shots = args[++index];
      } else {
        shots = 'reports/ui';
      }
    } else {
      throw new Error(`Unknown argument: ${arg}. Use --help.`);
    }
  }
  return { shots };
}

async function screenshotDirectory(value) {
  if (value === undefined) return null;
  const target = resolve(ROOT, value);
  await mkdir(target, { recursive: true });
  return target;
}

async function executable(path) {
  try {
    await access(path, process.platform === 'win32' ? constants.F_OK : constants.X_OK);
    return path;
  } catch (error) {
    if (['ENOENT', 'EACCES', 'ENOTDIR'].includes(error.code)) return null;
    throw error;
  }
}

async function findChrome() {
  const candidate = chromePath();
  assert.ok(candidate && await executable(candidate), 'Chromium not found. Set GR_CHROME to an installed executable.');
  return candidate;
}

async function run(options) {
  let server;
  let browser;
  let page;
  let temporary;
  let shots;
  let origin;
  let currentStep = 'startup';
  let completed = 0;
  let failedGroups = 0;
  let shuttingDown = false;
  let cleanupPromise;
  let interrupted;
  const errors = [];
  const externalRequests = [];
  const pendingInterceptions = new Set();

  const cleanup = () => cleanupPromise ??= (async () => {
    shuttingDown = true;
    const cleanupErrors = [];
    if (browser) {
      const child = browser.process();
      try {
        await browser.close();
      } catch (error) {
        cleanupErrors.push(error);
      } finally {
        if (child && child.exitCode === null && child.signalCode === null) {
          child.kill('SIGKILL');
          await new Promise((done) => {
            if (child.exitCode !== null || child.signalCode !== null) done();
            else child.once('exit', done);
          });
        }
      }
    }
    if (server) {
      try { await server.close(); } catch (error) { cleanupErrors.push(error); }
    }
    await Promise.allSettled([...pendingInterceptions]);
    if (temporary) {
      try { await rm(temporary, { recursive: true, force: true }); } catch (error) { cleanupErrors.push(error); }
    }
    if (cleanupErrors.length) throw new AggregateError(cleanupErrors, 'Failed to clean up isolated UI check resources');
  })();

  // Let the main try/finally own cleanup, including a signal during startup.
  // Closing an established page also interrupts any pending browser assertion.
  const onSignal = (signal) => {
    interrupted ||= signal;
    process.exitCode = signal === 'SIGINT' ? 130 : 143;
    if (page && !page.isClosed()) {
      void page.close().catch((error) => {
        if (!shuttingDown) errors.push(`Signal cleanup: ${error.message}`);
      });
    }
  };
  const onInt = () => onSignal('SIGINT');
  const onTerm = () => onSignal('SIGTERM');
  process.on('SIGINT', onInt);
  process.on('SIGTERM', onTerm);

  function checkSignal() {
    if (interrupted) throw new Error(`Interrupted by ${interrupted}`);
  }

  function allowed(url) {
    if (url === 'about:blank' || url.startsWith('data:')) return true;
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'blob:') return parsed.origin === origin;
      if (['http:', 'https:'].includes(parsed.protocol)) return parsed.origin === origin;
      if (['ws:', 'wss:'].includes(parsed.protocol)) {
        return parsed.protocol === 'ws:' && parsed.host === new URL(origin).host;
      }
    } catch { /* Malformed destinations are rejected, never allowed implicitly. */ }
    return false;
  }

  function recordExternal(kind, url) {
    externalRequests.push({ step: currentStep, kind, url });
    console.error(`[ui] BLOCKED external ${kind}: ${url}`);
  }

  function background(promise) {
    const guarded = promise.catch((error) => {
      if (!shuttingDown && !interrupted) errors.push(`Network guard: ${error.message}`);
    }).finally(() => pendingInterceptions.delete(guarded));
    pendingInterceptions.add(guarded);
  }

  async function attr(selector, name) {
    return page.$eval(selector, (node, key) => node.getAttribute(key), name);
  }
  async function expectAttr(selector, name, value) {
    await page.waitForFunction((sel, key, expected) => document.querySelector(sel)?.getAttribute(key) === expected,
      { timeout: TIMEOUT }, selector, name, String(value));
  }
  async function count(selector) {
    const value = await page.$eval(selector, (node) => node.textContent.trim());
    assert.match(value, /^\d+$/, `${selector} must contain only a numeric count, got ${JSON.stringify(value)}`);
    return Number(value);
  }
  async function expectCount(selector, value) {
    await page.waitForFunction((sel, expected) => document.querySelector(sel)?.textContent.trim() === String(expected),
      { timeout: TIMEOUT }, selector, value);
    assert.equal(await count(selector), value, selector);
  }
  async function frame() {
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  }
  async function settle() {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.waitForFunction(() => document.getAnimations().every((animation) => {
      const timing = animation.effect?.getComputedTiming();
      return !timing || !Number.isFinite(timing.endTime) || !['running', 'pending'].includes(animation.playState);
    }), { timeout: TIMEOUT });
    await frame();
  }
  async function shot(name, fullPage = true) {
    if (shots && page && !page.isClosed()) {
      const filename = `${name.replace(/[^a-zA-Z0-9_-]/g, '-')}.png`;
      await page.screenshot({ path: join(shots, filename), fullPage });
    }
  }
  async function step(name, action) {
    checkSignal();
    currentStep = name;
    console.log(`[ui] ${name}`);
    const errorsBefore = errors.length;
    try {
      await action();
      if (errors.length === errorsBefore) {
        completed += 1;
        console.log(`[ui] PASS ${name}`);
      } else {
        failedGroups += 1;
        console.error(`[ui] FAIL ${name}`);
      }
    } catch (error) {
      failedGroups += 1;
      errors.push(`[${name}] ${error.stack || error.message}`);
      console.error(`[ui] FAIL ${name}: ${error.stack || error.message}`);
      await shot(`failure-${name}`);
      // Continue independent groups, but preserve every failure for exit code 1.
      if (name === 'ready' || interrupted || !page || page.isClosed()) throw error;
      for (const selector of [DIALOG, SEARCH, MENU]) {
        if (await page.$(selector)) {
          await page.keyboard.press('Escape');
          await page.waitForSelector(selector, { hidden: true });
        }
      }
    }
  }
  async function replaceText(selector, text) {
    await page.click(selector);
    await page.$eval(selector, (input) => input.select());
    await page.keyboard.press('Backspace');
    await page.type(selector, text);
    assert.equal(await page.$eval(selector, (input) => input.value), text, `${selector} accepts real input`);
  }
  async function toggle(selector, desired) {
    const before = await attr(selector, 'aria-pressed');
    assert.ok(['true', 'false'].includes(before), `${selector} exposes aria-pressed`);
    if (before !== String(desired)) await page.click(selector);
    await expectAttr(selector, 'aria-pressed', desired);
  }
  async function language(lang) {
    await page.click(lang === 'zh-CN' ? '#lang-zh' : '#lang-en');
    await expectAttr('html', 'lang', lang);
  }
  async function theme(value) {
    await page.click(`#theme-${value}`);
    await expectAttr('html', 'data-theme', value);
    await settle();
  }
  async function focusedIn(selector) {
    try {
      await page.waitForFunction((sel) => {
        const node = document.querySelector(sel);
        return node && (node === document.activeElement || node.contains(document.activeElement));
      }, { timeout: TIMEOUT }, selector);
    } catch (error) {
      const focus = await page.evaluate((sel) => ({
        expected: sel,
        present: !!document.querySelector(sel),
        active: document.activeElement?.outerHTML.slice(0, 600),
      }), selector);
      throw new Error(`Focus did not reach the control: ${JSON.stringify(focus)}`, { cause: error });
    }
  }
  async function closeWithEscape(selector, trigger) {
    await page.keyboard.press('Escape');
    await page.waitForSelector(selector, { hidden: true });
    await expectAttr(trigger, 'aria-expanded', false);
    await focusedIn(trigger);
  }
  async function openMenu() {
    await page.focus('#sample-select');
    await page.keyboard.press('ArrowDown');
    await page.waitForSelector(MENU, { visible: true });
    await expectAttr('#sample-select', 'aria-expanded', true);
    await focusedIn(MENU);
  }
  async function openSearch() {
    await page.focus('#sample-search');
    await page.keyboard.press('Enter');
    await page.waitForSelector(SEARCH, { visible: true });
    await expectAttr('#sample-search', 'aria-expanded', true);
    await focusedIn(`${SEARCH} input[role="combobox"]`);
  }
  async function optionFocus(index) {
    await page.waitForFunction((sel, position) => document.activeElement === document.querySelectorAll(sel)[position],
      { timeout: TIMEOUT }, `${MENU} [role="menuitemradio"]`, index);
  }
  async function searchActive(index) {
    await page.waitForFunction((sel, position) => {
      const input = document.querySelector(`${sel} input[role="combobox"]`);
      const option = document.querySelectorAll(`${sel} [role="option"]`)[position];
      return input === document.activeElement && option?.id && input.getAttribute('aria-activedescendant') === option.id;
    }, { timeout: TIMEOUT }, SEARCH, index);
  }
  async function nativeDisabled(selector) {
    assert.equal(await page.$eval(selector, (node) => node.disabled), true, `${selector} is natively disabled`);
    await page.click(selector);
    await frame();
    await page.focus(selector);
    assert.equal(await page.$eval(selector, (node) => document.activeElement === node), false,
      `${selector} must not receive focus`);
  }

  async function geometry(label, portal) {
    await settle();
    const result = await page.evaluate((overlaySelector) => {
      const tolerance = 1.5;
      const width = document.documentElement.clientWidth;
      const height = window.innerHeight;
      const issues = [];
      for (const [size, expected] of [['sm', 30], ['md', 36], ['lg', 40]]) {
        const node = document.querySelector(`#size-${size}`);
        const actual = node?.getBoundingClientRect().height;
        if (actual === undefined || Math.abs(actual - expected) > 0.5) {
          issues.push({ node: `#size-${size}`, reason: 'single-line Button height', expected, actual });
        }
      }
      const button = document.querySelector('#long-action');
      if (button) {
        const bounds = button.getBoundingClientRect();
        const label = button.querySelector('.btn-t');
        const icon = button.querySelector('.btn-i svg');
        if (!label || !icon) issues.push({ node: '#long-action', reason: 'long Button requires a label and icon' });
        else {
          const range = document.createRange();
          range.selectNodeContents(label);
          for (const [part, rects] of [
            ['label', [label.getBoundingClientRect(), ...range.getClientRects()]],
            ['icon', [icon.getBoundingClientRect()]],
          ]) {
            for (const rect of rects) {
              if (rect.width <= 0 || rect.height <= 0 || rect.left < bounds.left - tolerance || rect.right > bounds.right + tolerance
                || rect.top < bounds.top - tolerance || rect.bottom > bounds.bottom + tolerance) {
                issues.push({ node: '#long-action', reason: `${part} is clipped or escapes Button`, button: bounds.toJSON(), part: rect.toJSON() });
              }
            }
          }
          const iconBounds = icon.getBoundingClientRect();
          const iconStyle = getComputedStyle(icon);
          if (iconBounds.width < 12 || iconBounds.height < 12
            || Math.abs(iconBounds.width - parseFloat(iconStyle.width)) > tolerance
            || Math.abs(iconBounds.height - parseFloat(iconStyle.height)) > tolerance) {
            issues.push({ node: '#long-action', reason: 'icon is shrunk', icon: iconBounds.toJSON() });
          }
          if (label.scrollHeight > label.clientHeight + tolerance || label.scrollWidth > label.clientWidth + tolerance) {
            issues.push({ node: '#long-action .btn-t', reason: 'long label has clipped content', client: [label.clientWidth, label.clientHeight], scroll: [label.scrollWidth, label.scrollHeight] });
          }
        }
      } else issues.push({ node: '#long-action', reason: 'long-copy Button is missing' });
      const describe = (node) => node.id ? `#${node.id}` : `${node.tagName.toLowerCase()}.${String(node.className).trim().replace(/\s+/g, '.')}`;
      const visible = (node) => {
        const rect = node.getBoundingClientRect();
        const css = getComputedStyle(node);
        return rect.width > 0 && rect.height > 0 && css.display !== 'none' && css.visibility !== 'hidden'
          && !node.closest('[hidden], [data-radix-focus-guard]');
      };
      if (document.documentElement.scrollWidth > width + tolerance) {
        issues.push({ node: 'html', reason: 'document horizontal overflow', width, scrollWidth: document.documentElement.scrollWidth });
      }
      for (const node of document.querySelectorAll('body *')) {
        if (!(node instanceof HTMLElement) || !visible(node)) continue;
        const rect = node.getBoundingClientRect();
        const css = getComputedStyle(node);
        // A clipped parent/body is not a waiver: inspect each rendered descendant.
        if (rect.left < -tolerance || rect.right > width + tolerance) {
          issues.push({ node: describe(node), reason: 'outside viewport horizontally', left: rect.left, right: rect.right, width });
        }
        const ellipsis = css.textOverflow === 'ellipsis' && ['hidden', 'clip'].includes(css.overflowX)
          && css.whiteSpace === 'nowrap';
        // A rotating spinner can paint outside its tiny inline wrapper while
        // staying fully inside its Button. Check the painted icon against the
        // Button boundary; do not mistake this for clipped text/control content.
        const transformedIcon = node.matches('.btn-i') && css.overflowX === 'visible'
          && [...node.children].some((child) => getComputedStyle(child).transform !== 'none');
        let containedIcon = false;
        if (transformedIcon && node.closest('button')) {
          const boundary = node.closest('button').getBoundingClientRect();
          containedIcon = [...node.children].every((child) => {
            const painted = child.getBoundingClientRect();
            return painted.left >= boundary.left && painted.right <= boundary.right
              && painted.top >= boundary.top && painted.bottom <= boundary.bottom;
          });
        }
        if (node.clientWidth > 0 && node.scrollWidth > node.clientWidth + tolerance && !ellipsis && !containedIcon) {
          issues.push({ node: describe(node), reason: 'actual horizontal content overflow', client: node.clientWidth, scroll: node.scrollWidth, overflow: css.overflowX });
        }
        if (node.matches('button, input, .btn-t, .sel-l, .menu-item .grow') && node.clientHeight > 0
            && node.scrollHeight > node.clientHeight + tolerance && !ellipsis) {
          issues.push({ node: describe(node), reason: 'control content clipped vertically', client: node.clientHeight, scroll: node.scrollHeight });
        }
      }
      let overlay;
      if (overlaySelector) {
        const node = document.querySelector(overlaySelector);
        if (!node || !visible(node)) issues.push({ node: overlaySelector, reason: 'overlay missing or invisible' });
        else {
          const rect = node.getBoundingClientRect();
          overlay = { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
          if (rect.left < -tolerance || rect.right > width + tolerance || rect.top < -tolerance || rect.bottom > height + tolerance) {
            issues.push({ node: overlaySelector, reason: 'overlay does not fit viewport', ...overlay, viewport: { width, height } });
          }
        }
      }
      return { width, overlay, issues: issues.slice(0, 30) };
    }, portal || null);
    if (result.issues.length) {
      const message = `${label}: ${JSON.stringify(result, null, 2)}`;
      errors.push(message);
      console.error(`[ui] FAIL geometry ${message}`);
    } else {
      assert.equal(result.issues.length, 0, `${label}: all measured boxes fit`);
    }
  }

  async function motion(label) {
    const result = await page.evaluate(() => {
      const issues = [];
      let inspected = 0;
      const ms = (text) => text.trim().endsWith('ms') ? parseFloat(text) : parseFloat(text) * 1000;
      const list = (text) => text.split(',').map((item) => item.trim());
      const description = (node) => node.id ? `#${node.id}` : `${node.tagName.toLowerCase()}.${String(node.className).trim().replace(/\s+/g, '.')}`;
      for (const node of document.querySelectorAll('body, body *')) {
        if (!(node instanceof HTMLElement || node instanceof SVGElement)) continue;
        const rect = node.getBoundingClientRect();
        if (!rect.width || !rect.height || getComputedStyle(node).visibility === 'hidden') continue;
        for (const pseudo of [null, '::before', '::after']) {
          const css = getComputedStyle(node, pseudo);
          if (pseudo && ['none', 'normal'].includes(css.content)) continue;
          inspected += 1;
          const names = list(css.animationName);
          const durations = list(css.animationDuration).map(ms);
          const delays = list(css.animationDelay).map(ms);
          const iterations = list(css.animationIterationCount);
          names.forEach((name, index) => {
            if (name === 'none') return;
            const duration = durations[index % durations.length];
            const delay = delays[index % delays.length];
            const repeat = iterations[index % iterations.length];
            if (repeat === 'infinite' || duration * Number(repeat) > 10 || delay > 10) {
              issues.push({ node: description(node), pseudo, name, duration, delay, iterations: repeat });
            }
          });
          const properties = list(css.transitionProperty);
          const times = list(css.transitionDuration).map(ms);
          const waits = list(css.transitionDelay).map(ms);
          properties.forEach((property, index) => {
            const duration = times[index % times.length];
            const delay = waits[index % waits.length];
            if (property !== 'none' && (duration > 10 || delay > 10)) {
              issues.push({ node: description(node), pseudo, property, duration, delay });
            }
          });
        }
      }
      for (const animation of document.getAnimations()) {
        if (!['running', 'pending'].includes(animation.playState)) continue;
        const timing = animation.effect?.getComputedTiming();
        if (timing && (!Number.isFinite(timing.endTime) || timing.activeDuration > 10)) {
          issues.push({ node: 'active Web Animation', duration: timing.duration, iterations: String(timing.iterations), activeDuration: String(timing.activeDuration) });
        }
      }
      return { reduced: matchMedia('(prefers-reduced-motion: reduce)').matches, inspected, issues: issues.slice(0, 30) };
    });
    assert.equal(result.reduced, true, `${label}: reduced-motion media feature is active`);
    assert.ok(result.inspected > 0, `${label}: actual rendered styles were inspected`);
    if (result.issues.length) {
      const message = `${label}: reduced-motion styles: ${JSON.stringify(result, null, 2)}`;
      errors.push(message);
      console.error(`[ui] FAIL motion ${message}`);
    } else {
      assert.equal(result.issues.length, 0, `${label}: actual motion satisfies the reduced-motion budget`);
    }
  }

  async function openDialog() {
    await page.click('#dialog-open');
    await page.waitForSelector(DIALOG, { visible: true });
    await focusedIn('#dialog-name');
  }
  async function closeDialog(keyboard = false) {
    if (keyboard) await page.keyboard.press('Escape');
    else await page.click('.ui-dialog .dlg-x');
    await page.waitForSelector(DIALOG, { hidden: true });
    await focusedIn('#dialog-open');
  }

  try {
    const chrome = await findChrome();
    // plugin-react's CJS entry requires Vite; load the dependency first to avoid
    // Node's ERR_REQUIRE_ESM_RACE_CONDITION during concurrent dynamic imports.
    const { createServer } = await import(pathToFileURL(requireApp.resolve('vite')).href);
    const { default: react } = await import(pathToFileURL(requireApp.resolve('@vitejs/plugin-react')).href);
    const { default: puppeteer } = await import(pathToFileURL(requireApp.resolve('puppeteer-core')).href);
    checkSignal();
    temporary = await mkdtemp(join(ROOT, '.check-ui-'));
    shots = await screenshotDirectory(options.shots);
    server = await createServer({
      root: APP,
      configFile: false,
      envFile: false,
      cacheDir: join(temporary, 'vite-cache'),
      plugins: [react(), {
        name: 'ui-check-date-runtime',
        resolveId(id) { if (id === 'virtual:resume-date-runtime') return '\0virtual:resume-date-runtime'; },
        load(id) {
          if (id === '\0virtual:resume-date-runtime')
            return "export { default as React } from 'react'; export { createRoot } from 'react-dom/client';";
        },
      }, {
        name: 'ui-check-network-boundary',
        configureServer(vite) {
          // Register before Vite's HTML/static middleware, not after listen().
          vite.middlewares.use((request, response, next) => {
            const port = vite.httpServer.address()?.port;
            response.setHeader('Content-Security-Policy', [
              "default-src 'self' data: blob:",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
              "style-src 'self' 'unsafe-inline'",
              `connect-src 'self' ws://127.0.0.1:${port}`,
              "worker-src 'none'", "frame-src 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'",
            ].join('; '));
            next();
          });
        },
      }],
      resolve: { alias: { '@': join(APP, 'src') } },
      optimizeDeps: { entries: [join(APP, 'ui.html')] },
      server: { port: await unusedLoopbackPort(), host: '127.0.0.1', strictPort: true, hmr: false, open: false, watch: null },
      logLevel: 'error',
    });
    checkSignal();
    await server.listen();
    const address = server.httpServer.address();
    assert.ok(address && typeof address !== 'string' && address.port > 0, 'Vite bound an ephemeral port');
    assert.equal(address.address, '127.0.0.1', 'Vite only listens on loopback');
    origin = `http://127.0.0.1:${address.port}`;
    checkSignal();
    browser = await puppeteer.launch({
      executablePath: chrome,
      headless: true,
      pipe: true,
      userDataDir: join(temporary, 'chromium-profile'),
      timeout: 30_000,
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
      defaultViewport: { width: 1280, height: 900, deviceScaleFactor: 1 },
      args: [
        ...(process.platform === 'linux' && process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
        '--disable-background-networking', '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
        '--disable-component-update', '--disable-domain-reliability', '--disable-sync',
        '--disable-default-apps', '--disable-extensions', '--disable-breakpad',
        '--disable-client-side-phishing-detection', '--disable-notifications',
        '--disable-features=MediaRouter,OptimizationHints,AutofillServerCommunication,CertificateTransparencyComponentUpdater,Translate,PreconnectToSearch',
        '--no-first-run', '--no-default-browser-check', '--no-pings',
        '--metrics-recording-only', '--safebrowsing-disable-auto-update',
        '--password-store=basic', '--use-mock-keychain',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
        // Background traffic cannot resolve external hosts or bypass the local
        // dead proxy. The test server is the only HTTP proxy bypass destination.
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
        '--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=<-loopback>;127.0.0.1',
      ],
    });
    checkSignal();
    page = await browser.newPage();
    page.setDefaultTimeout(TIMEOUT);
    page.setDefaultNavigationTimeout(45_000);
    await page.setBypassServiceWorker(true);
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      if (request.isInterceptResolutionHandled()) return;
      if (!allowed(request.url())) {
        recordExternal(request.resourceType(), request.url());
        background(request.abort('blockedbyclient'));
      } else {
        background(request.continue());
      }
    });
    page.on('pageerror', (error) => errors.push(`${currentStep}: ${error.stack || error.message}`));
    page.on('response', (response) => {
      if (response.url().startsWith(origin) && response.status() >= 400) {
        errors.push(`HTTP ${response.status()}: ${response.url()}`);
      }
    });
    page.on('requestfailed', (request) => {
      if (!shuttingDown && !interrupted && request.url().startsWith(origin)) {
        errors.push(`Local request failed: ${request.url()} (${request.failure()?.errorText})`);
      }
    });
    const cdp = await page.createCDPSession();
    await cdp.send('Network.enable');
    cdp.on('Network.webSocketCreated', ({ url }) => {
      if (!allowed(url)) recordExternal('websocket', url);
    });
    browser.on('targetcreated', (target) => {
      if (shuttingDown) return;
      errors.push(`Unexpected browser target: ${target.type()} ${target.url()}`);
      if (target.url() && !allowed(target.url())) recordExternal('target', target.url());
      background(target.page().then((popup) => popup?.close()));
    });
    await page.exposeFunction('__uiCheckPolicyViolation', (event) => {
      if (/^(https?|wss?|blob):/.test(event.url) && !allowed(event.url)) recordExternal(`CSP ${event.directive}`, event.url);
      else errors.push(`CSP violation: ${event.directive} ${event.url}`);
    });
    await page.evaluateOnNewDocument(() => {
      document.addEventListener('securitypolicyviolation', (event) => {
        void window.__uiCheckPolicyViolation({ url: event.blockedURI, directive: event.effectiveDirective });
      });
    });

    await step('ready', async () => {
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
      const response = await page.goto(`${origin}/ui.html`, { waitUntil: 'load' });
      assert.equal(response.status(), 200, 'ui.html is served');
      await page.waitForSelector('main#ui-showcase', { visible: true });
      await settle();
      assert.equal(await page.$$eval('#ui-showcase', (nodes) => nodes.length), 1, 'One showcase main');
      assert.ok(['light', 'dark'].includes(await attr('html', 'data-theme')), 'Root theme contract');
      assert.ok(['zh-CN', 'en'].includes(await attr('html', 'lang')), 'Root language contract');
      await expectCount('#action-count', 0);
      await expectCount('#submit-count', 0);
      assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), false);
    });

    await step('buttons, input, loading', async () => {
      for (const [size, height] of [['sm', 30], ['md', 36], ['lg', 40]]) {
        const actual = await page.$eval(`#size-${size}`, (node) => node.getBoundingClientRect().height);
        assert.ok(Math.abs(actual - height) <= 0.5, `Single-line ${size} Button: expected ${height}px, got ${actual}px`);
      }
      await page.click('#action-primary');
      await expectCount('#action-count', 1);
      await page.focus('#action-primary');
      await page.keyboard.press('Enter');
      await expectCount('#action-count', 2);
      await page.keyboard.press('Space');
      await expectCount('#action-count', 3);
      await nativeDisabled('#action-disabled');
      await expectCount('#action-count', 3);
      const pressed = await attr('#icon-toggle', 'aria-pressed');
      assert.ok(['false', 'true'].includes(pressed));
      await page.click('#icon-toggle');
      await expectAttr('#icon-toggle', 'aria-pressed', pressed !== 'true');
      await page.focus('#icon-toggle');
      await page.keyboard.press('Space');
      await expectAttr('#icon-toggle', 'aria-pressed', pressed);
      assert.equal(await page.$eval('#sample-name', (node) => node.matches('input.dlg-input')), true);
      assert.equal(await page.$eval('#sample-notes', (node) => node.matches('textarea.dlg-textarea')), true);
      await replaceText('#sample-name', '林一帆 UI');
      await replaceText('#sample-notes', '第一行：真实输入。\nSecond line: keyboard regression.');
      const locked = await page.$eval('#sample-locked', (node) => node.value);
      await nativeDisabled('#sample-locked');
      assert.equal(await page.$eval('#sample-locked', (node) => node.value), locked);
      await page.click('#loading-start');
      await expectAttr('#loading-button', 'aria-busy', true);
      await nativeDisabled('#loading-button');
      await page.click('#loading-finish');
      await expectAttr('#loading-status', 'data-state', 'success');
      assert.equal(await page.evaluate(() => document.querySelector('#loading-button')?.getAttribute('aria-busy') === 'true'), false,
        'Busy semantics clear after completion, including an unmounted loading button');
    });

    await step('retry never submits; explicit submit is the positive control', async () => {
      assert.equal(await page.$eval('#retry-form', (node) => node.tagName), 'FORM');
      await expectAttr('#retry-status', 'data-state', 'error');
      const initialRetries = await count('#retry-count');
      await expectCount('#submit-count', 0);
      await page.click('#retry-form .errnote-retry');
      await expectCount('#retry-count', initialRetries + 1);
      await expectAttr('#retry-status', 'data-state', 'loading');
      await frame();
      await expectCount('#submit-count', 0);
      await page.click('#retry-finish');
      await expectAttr('#retry-status', 'data-state', 'success');
      await page.waitForSelector('#retry-form .errnote-retry', { hidden: true });
      await expectCount('#submit-count', 0);
      await page.click('#retry-reset');
      await expectAttr('#retry-status', 'data-state', 'error');
      const beforeKeyboard = await count('#retry-count');
      await page.focus('#retry-form .errnote-retry');
      await page.keyboard.press('Enter');
      await expectCount('#retry-count', beforeKeyboard + 1);
      await expectAttr('#retry-status', 'data-state', 'loading');
      await frame();
      await expectCount('#submit-count', 0);
      await page.click('#retry-finish');
      await expectAttr('#retry-status', 'data-state', 'success');
      await page.click('#retry-reset');
      await expectAttr('#retry-status', 'data-state', 'error');
      await expectCount('#submit-count', 0);
      const retriesBeforeSubmit = await count('#retry-count');
      assert.equal(await page.$eval('#form-submit', (node) => node.type === 'submit' && node.form?.id === 'retry-form'), true);
      await page.click('#form-submit');
      await expectCount('#submit-count', 1);
      await expectCount('#retry-count', retriesBeforeSubmit);
      assert.equal(page.url(), `${origin}/ui.html`, 'Form remains local and does not navigate');
    });

    await step('Select keyboard, disabled option and disabled trigger', async () => {
      const previous = await attr('#select-value', 'data-value');
      await nativeDisabled('#disabled-select');
      assert.equal(await page.$(MENU), null, 'Disabled Select does not open a menu');
      assert.equal(await attr('#select-value', 'data-value'), previous);
      await openMenu();
      const states = await page.$$eval(`${MENU} [role="menuitemradio"]`, (nodes) => nodes.map((node) => ({
        disabled: node.getAttribute('aria-disabled') === 'true', label: node.textContent.trim(),
      })));
      assert.equal(states.length, 3, 'Select exposes draft / blocked / ready');
      assert.deepEqual(states.map((state) => state.disabled), [false, true, false]);
      assert.ok(states.every((state) => state.label.length > 0), 'Options have visible labels');
      await page.keyboard.press('Home');
      await optionFocus(0);
      await page.keyboard.press('ArrowDown');
      await optionFocus(2);
      await page.keyboard.press('ArrowUp');
      await optionFocus(0);
      const disabledOption = (await page.$$(`${MENU} [role="menuitemradio"]`))[1];
      await disabledOption.click();
      await frame();
      await page.waitForSelector(MENU, { visible: true });
      assert.equal(await attr('#select-value', 'data-value'), previous, 'Disabled option does not select');
      await page.focus(MENU);
      await page.keyboard.press('End');
      await optionFocus(2);
      await page.keyboard.press('Enter');
      await expectAttr('#select-value', 'data-value', 'ready');
      await page.waitForSelector(MENU, { hidden: true });
      await openMenu();
      await page.keyboard.press('Home');
      await optionFocus(0);
      await page.keyboard.press('Enter');
      await expectAttr('#select-value', 'data-value', 'draft');
      await page.waitForSelector(MENU, { hidden: true });
      await openMenu();
      await closeWithEscape(MENU, '#sample-select');
      await expectAttr('#select-value', 'data-value', 'draft');
    });

    const searchLabels = {};
    for (const lang of ['zh-CN', 'en']) {
      await step(`SearchSelect ${lang}: search, labels, arrows, Enter/Escape`, async () => {
        await language(lang);
        const previous = await attr('#search-value', 'data-value');
        await nativeDisabled('#disabled-search');
        assert.equal(await page.$(SEARCH), null, 'Disabled SearchSelect does not open');
        assert.equal(await attr('#search-value', 'data-value'), previous);
        searchLabels[lang] = {};
        for (const value of ['product', 'design', 'research']) {
          await openSearch();
          await replaceText(`${SEARCH} input[role="combobox"]`, value);
          await page.waitForFunction((sel) => document.querySelectorAll(sel).length === 1, {}, OPTION);
          await searchActive(0);
          await page.keyboard.press('Enter');
          await expectAttr('#search-value', 'data-value', value);
          await page.waitForSelector(SEARCH, { hidden: true });
          const label = await page.$eval('#sample-search', (node) => node.innerText.trim());
          assert.ok(label, `${value} has a rendered ${lang} label`);
          searchLabels[lang][value] = label;
          // Search by the real translated label as well as its stable value.
          await openSearch();
          await replaceText(`${SEARCH} input[role="combobox"]`, label);
          await page.waitForFunction((sel) => document.querySelectorAll(sel).length === 1, {}, OPTION);
          await page.click(OPTION);
          await expectAttr('#search-value', 'data-value', value);
          await page.waitForSelector(SEARCH, { hidden: true });
        }
        // Set product through the UI, then verify the observed option order by results.
        await openSearch();
        await replaceText(`${SEARCH} input[role="combobox"]`, 'product');
        await page.waitForFunction((sel) => document.querySelectorAll(sel).length === 1, {}, OPTION);
        await searchActive(0);
        await page.keyboard.press('Enter');
        await expectAttr('#search-value', 'data-value', 'product');
        await page.waitForSelector(SEARCH, { hidden: true });
        await openSearch();
        assert.equal(await page.$$eval(OPTION, (nodes) => nodes.length), 3);
        await searchActive(0);
        await page.keyboard.press('ArrowDown');
        await searchActive(1);
        await page.keyboard.press('ArrowUp');
        await searchActive(0);
        await page.keyboard.press('ArrowDown');
        await searchActive(1);
        await page.keyboard.press('Enter');
        await expectAttr('#search-value', 'data-value', 'design');
        await page.waitForSelector(SEARCH, { hidden: true });
        await openSearch();
        await page.keyboard.press('ArrowDown');
        await searchActive(2);
        await closeWithEscape(SEARCH, '#sample-search');
        await expectAttr('#search-value', 'data-value', 'design');
        await openSearch();
        await replaceText(`${SEARCH} input[role="combobox"]`, 'no-match-ui-regression-7391');
        await page.waitForFunction((sel) => document.querySelectorAll(sel).length === 0, {}, OPTION);
        await page.keyboard.press('Enter');
        await frame();
        await expectAttr('#search-value', 'data-value', 'design');
        await closeWithEscape(SEARCH, '#sample-search');
      });
    }
    await step('SearchSelect bilingual labels', async () => {
      for (const value of ['product', 'design', 'research']) {
        assert.ok(searchLabels['zh-CN']?.[value] && searchLabels.en?.[value], `${value} was selected in both languages`);
        assert.notEqual(searchLabels['zh-CN'][value], searchLabels.en[value], `${value} label changes between languages`);
      }
    });

    await step('English input labels, empty state and error copy', async () => {
      await language('en');
      await page.click('#retry-reset');
      await expectAttr('#retry-status', 'data-state', 'error');
      for (const selector of ['#sample-name', '#sample-notes', '#sample-locked']) {
        const text = await page.$eval(selector, (node) => [...node.labels].map((label) => label.innerText).join(' ').trim());
        assert.match(text, /[A-Za-z]{3}/, `${selector} has a readable English label`);
        assert.doesNotMatch(text, /[\u3400-\u9fff]/, `${selector} label is translated`);
      }
      for (const selector of ['.gr-empty-t', '.gr-empty-sub', '#retry-form .errnote']) {
        await page.waitForSelector(selector, { visible: true });
        const text = await page.$eval(selector, (node) => node.innerText.trim());
        assert.match(text, /[A-Za-z]{3}/, `${selector} has readable English text`);
        assert.doesNotMatch(text, /[\u3400-\u9fff]/, `${selector} is translated`);
      }
      await shot('desktop-en-light');
    });

    await step('empty state add and reset', async () => {
      await page.waitForSelector('#empty-result', { hidden: true });
      await page.click('#empty-add');
      await page.waitForSelector('#empty-result', { visible: true });
      assert.ok(await page.$eval('#empty-result', (node) => node.textContent.trim()), 'Added sample is visible');
      await page.click('#empty-reset');
      await page.waitForSelector('#empty-result', { hidden: true });
    });

    await step('Dialog save, Close, Escape, Tab/Shift+Tab and trigger focus', async () => {
      assert.equal(await page.$eval('#dialog-open', (node) => node.matches('button.btn') && !node.querySelector('button')), true,
        'Dialog trigger is one real Button');
      await openDialog();
      assert.equal(await page.$eval('#dialog-save', (node) => node.matches('button.btn')), true);
      const focusInfo = await page.$eval(DIALOG, (dialog, selector) => [...dialog.querySelectorAll(selector)]
        .filter((node) => !node.matches(':disabled') && node.tabIndex >= 0 && node.getClientRects().length
          && getComputedStyle(node).visibility !== 'hidden')
        .map((node) => ({ id: node.id, tag: node.tagName })), FOCUSABLE);
      assert.ok(focusInfo.length >= 3, `Dialog has an input and both actions: ${JSON.stringify(focusInfo)}`);
      for (const reverse of [false, true]) {
        await page.focus('#dialog-name');
        for (let index = 0; index < focusInfo.length + 2; index += 1) {
          if (reverse) await page.keyboard.down('Shift');
          try { await page.keyboard.press('Tab'); } finally { if (reverse) await page.keyboard.up('Shift'); }
          await focusedIn(DIALOG);
        }
      }
      // Exercise both edges, rather than passing because focus stayed in the middle.
      for (const reverse of [false, true]) {
        await page.$eval(DIALOG, (dialog, selector, backwards) => {
          const nodes = [...dialog.querySelectorAll(selector)].filter((node) => !node.matches(':disabled')
            && node.tabIndex >= 0 && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
          (backwards ? nodes[0] : nodes.at(-1)).focus();
        }, FOCUSABLE, reverse);
        if (reverse) await page.keyboard.down('Shift');
        try { await page.keyboard.press('Tab'); } finally { if (reverse) await page.keyboard.up('Shift'); }
        await page.waitForFunction((sel, selector, backwards) => {
          const nodes = [...document.querySelector(sel).querySelectorAll(selector)].filter((node) => !node.matches(':disabled')
            && node.tabIndex >= 0 && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
          return document.activeElement === (backwards ? nodes.at(-1) : nodes[0]);
        }, {}, DIALOG, FOCUSABLE, reverse);
      }
      await replaceText('#dialog-name', '林一帆 Dialog saved');
      await page.click('#dialog-save');
      await expectAttr('#dialog-result', 'data-value', '林一帆 Dialog saved');
      await page.waitForSelector(DIALOG, { hidden: true });
      await focusedIn('#dialog-open');
      await openDialog();
      await replaceText('#dialog-name', 'Unsaved Escape edit');
      await closeDialog(true);
      await expectAttr('#dialog-result', 'data-value', '林一帆 Dialog saved');
      await openDialog();
      await replaceText('#dialog-name', 'Unsaved Close edit');
      await closeDialog();
      await expectAttr('#dialog-result', 'data-value', '林一帆 Dialog saved');
    });

    await step('theme computed colors and long-copy toggle', async () => {
      await language('zh-CN');
      await toggle('#long-copy', false);
      const short = await page.$eval('#ui-showcase', (node) => node.innerText);
      await toggle('#long-copy', true);
      await page.waitForSelector('#long-action', { visible: true });
      const beforeLongAction = await count('#action-count');
      await page.click('#long-action');
      await expectCount('#action-count', beforeLongAction + 1);
      const long = await page.$eval('#ui-showcase', (node) => node.innerText);
      assert.notEqual(long, short, 'Long-copy toggle changes rendered copy');
      await toggle('#long-copy', false);
      await page.waitForSelector('#long-action', { hidden: true });
      assert.notEqual(await page.$eval('#ui-showcase', (node) => node.innerText), long, 'Short copy is restored');
      const colors = {};
      for (const value of ['light', 'dark', 'light']) {
        await theme(value);
        const rendered = await page.$eval('#ui-showcase', (main) => {
          // Composite computed ancestor backgrounds, so a transparent main is valid.
          const rgba = (css) => {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 1;
            const context = canvas.getContext('2d', { willReadFrequently: true });
            context.fillStyle = css;
            context.fillRect(0, 0, 1, 1);
            const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
            return [r, g, b, a / 255];
          };
          let background = [255, 255, 255];
          const ancestors = [];
          for (let node = main; node; node = node.parentElement) ancestors.unshift(node);
          for (const node of ancestors) {
            const color = rgba(getComputedStyle(node).backgroundColor);
            background = background.map((channel, index) => channel * (1 - color[3]) + color[index] * color[3]);
          }
          return { background, color: getComputedStyle(main).color,
            buttonColor: getComputedStyle(document.querySelector('#action-primary')).color,
            buttonBackground: getComputedStyle(document.querySelector('#action-primary')).backgroundColor };
        });
        if (colors[value]) assert.deepEqual(rendered, colors[value], 'Theme colors restore when toggled back');
        colors[value] = rendered;
        await shot(`desktop-zh-${value}`);
      }
      assert.notEqual(colors.light.color, colors.dark.color, 'Computed text color changes with theme');
      const brightness = (rgb) => rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
      assert.ok(brightness(colors.light.background) > brightness(colors.dark.background) + 20,
        `Computed light background is lighter: ${JSON.stringify(colors)}`);
    });

    await toggle('#long-copy', true);
    await page.click('#loading-start');
    await expectAttr('#loading-button', 'aria-busy', true);
    for (const width of [320, 390]) {
      for (const lang of ['zh-CN', 'en']) {
        for (const value of ['light', 'dark']) {
          const label = `${width}-${lang}-${value}-long`;
          await step(`narrow geometry ${label}`, async () => {
            await page.setViewport({ width, height: 844, deviceScaleFactor: 1 });
            await language(lang);
            await theme(value);
            await expectAttr('#long-copy', 'aria-pressed', true);
            await page.evaluate(() => window.scrollTo(0, 0));
            await geometry(label);
            await shot(label);
            await openMenu();
            await geometry(`${label} Select`, MENU);
            await shot(`${label}-select`, false);
            await closeWithEscape(MENU, '#sample-select');
            await openSearch();
            await geometry(`${label} SearchSelect`, SEARCH);
            await shot(`${label}-search`, false);
            await closeWithEscape(SEARCH, '#sample-search');
            await openDialog();
            await geometry(`${label} Dialog`, DIALOG);
            await shot(`${label}-dialog`, false);
            await closeDialog(true);
          });
        }
      }
    }

    await step('reduced motion: computed animation/iteration/transition and live overlays', async () => {
      await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
      await frame();
      for (const value of ['light', 'dark']) {
        await theme(value);
        await motion(`${value} busy and empty state`);
        await page.hover('#action-primary');
        await motion(`${value} button hover`);
        await page.focus('#action-primary');
        await motion(`${value} button focus`);
        await page.click('#retry-reset');
        await expectAttr('#retry-status', 'data-state', 'error');
        const before = await count('#submit-count');
        await page.click('#retry-form .errnote-retry');
        await expectAttr('#retry-status', 'data-state', 'loading');
        await motion(`${value} retry loading`);
        await expectCount('#submit-count', before);
        await page.click('#retry-finish');
        await expectAttr('#retry-status', 'data-state', 'success');
        await motion(`${value} retry success`);
        await openMenu();
        await motion(`${value} Select open`);
        await closeWithEscape(MENU, '#sample-select');
        await openSearch();
        await motion(`${value} SearchSelect open`);
        await closeWithEscape(SEARCH, '#sample-search');
        await openDialog();
        await motion(`${value} Dialog open`);
        await shot(`reduced-motion-${value}-dialog`, false);
        await closeDialog(true);
        await motion(`${value} Dialog closed`);
      }
      await page.click('#loading-finish');
      await expectAttr('#loading-status', 'data-state', 'success');
      await motion('loading completed');
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
      assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), false);
    });
    await step('resume-date-relevant-years', async () => {
      await checkResumeDates(page);
    });
    await settle();
  } catch (error) {
    errors.push(`[${currentStep}] ${error.stack || error.message}`);
    try { await shot(`failure-${currentStep}`); } catch (shotError) { errors.push(`Failure screenshot: ${shotError.message}`); }
  } finally {
    try { await cleanup(); } catch (error) { errors.push(error.stack || error.message); }
    process.off('SIGINT', onInt);
    process.off('SIGTERM', onTerm);
  }
  // Kept after finally: unexpected requests and late guard failures must fail
  // even when the interaction itself threw or the browser was interrupted.
  try {
    assert.deepEqual(externalRequests, [], `Unexpected external requests (all blocked): ${JSON.stringify(externalRequests, null, 2)}`);
  } catch (error) {
    errors.push(error.message);
  }
  if (interrupted && !errors.some((error) => error.includes(interrupted))) errors.push(`Interrupted by ${interrupted}`);
  console.log(`[ui] Network audit: ${externalRequests.length} unexpected external requests; cleanup completed${errors.length ? ' (see failures below)' : ''}.`);
  if (errors.length) throw new Error(`${completed} groups passed; ${failedGroups} groups failed; UI regression failed.\n${[...new Set(errors)].join('\n\n')}`);
  console.log(`[ui] PASS: ${completed} groups; zero unexpected external requests; browser, server, profile and cache cleaned up.`);
  if (shots) console.log(`[ui] Screenshots: ${shots}`);
}

try {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log('Usage: node scripts/check-ui.mjs [--shots[=DIRECTORY]]\n'
      + '       node scripts/check-ui.mjs --shots DIRECTORY\n'
      + 'GR_CHROME: path to an installed Chromium executable. No external browser/server is used.\n'
      + 'Screenshots default to reports/ui; explicit paths may be outside the worktree.\n'
      + 'Only this run\'s temporary runtime directory is removed; screenshots are retained.');
  } else {
    await run(options);
  }
} catch (error) {
  console.error(`[ui] FAIL: ${error.stack || error.message}`);
  process.exitCode ||= 1;
}
