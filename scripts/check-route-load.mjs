#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(new URL('../app-v2/package.json', import.meta.url));
const { build } = require('esbuild');
const puppeteer = require('puppeteer-core');
const bundle = await build({
  stdin: { contents: `
    import React, { Suspense } from 'react';
    import { createRoot } from 'react-dom/client';
    import { splitScreen } from './src/lib/split-screen';
    import { RouteBoundary } from './src/components/RouteBoundary';
    const h = React.createElement;
    window.calls = 0;
    const bad = splitScreen(() => { window.calls++; return Promise.reject(new Error('fixture chunk unavailable')); }, m => m.default);
    const good = splitScreen(() => Promise.resolve({ default: () => h('p', {id:'ready'}, 'Ready') }), m => m.default);
    window.preload = () => bad.preload().catch(() => {});
    window.ready = () => good.preload();
    const root = createRoot(document.getElementById('root'));
    window.openPage = (key, screen) => root.render(h('div', null,
      h('button', { id:'nav', onClick: () => window.openPage('good', 'good') }, 'Other page'),
      h(RouteBoundary, { key }, h(Suspense, {fallback: h('p',{id:'waiting'},'Loading')}, h(screen === 'good' ? good : bad)))));
    window.openPage('bad', 'bad');
  `, resolveDir: fileURLToPath(new URL('../app-v2', import.meta.url)), loader: 'tsx' },
  bundle: true, write: false, platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' },
});
const browser = await puppeteer.launch({ executablePath: process.env.GR_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  await page.setContent('<html lang="zh"><body><div id="root"></div></body></html>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.waitForSelector('[role=alert]', { timeout: 5000 });
  assert.equal(await page.evaluate(() => window.calls), 1, 'failed load is bounded');
  await page.evaluate(() => Promise.all([window.preload(), window.preload()]));
  assert.equal(await page.evaluate(() => window.calls), 1, 'hover preloads retain terminal failure');
  assert.match(await page.$eval('[role=alert]', el => el.textContent), /重新加载/);
  await page.click('#nav');
  await page.waitForSelector('#ready');
  assert.equal(await page.$('[role=alert]'), null, 'other routes remain usable');
  await page.evaluate(() => window.ready());
  await page.evaluate(() => window.openPage('good-again', 'good'));
  await page.waitForSelector('#ready');
  assert.equal(await page.$('#waiting'), null, 'preloaded screen renders synchronously');
  console.log('Route load browser regression: PASS (bounded rejection, preload failure, navigation recovery, cached success)');
} finally { await browser.close(); }
