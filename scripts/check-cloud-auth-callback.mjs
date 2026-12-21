#!/usr/bin/env node
// Exercise the shipped app's login button, callback capture, and route guard together.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { cloudAuthCallbackFixture } from './lib/check-cloud-auth-callback-fixture.mjs';
const req = createRequire(new URL('../app-v2/package.json', import.meta.url));
const puppeteer = (await import(pathToFileURL(req.resolve('puppeteer-core')).href)).default;
const BASE = process.env.GR_BASE || 'http://127.0.0.1:5347';
const executablePath = [process.env.GR_CHROME, '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p));
assert(executablePath, 'Chrome executable required');
const browser = await puppeteer.launch({ executablePath, headless: 'new', args: ['--no-sandbox'] });
try {
  for (const mode of ['valid', 'unknown-intent', 'missing-session', 'recovery']) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    const fixture = cloudAuthCallbackFixture(new URL(BASE).origin);
    fixture.state.sessionAvailable = mode !== 'missing-session';
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url());
      if (/^\/api\/(auth|workspace)\//.test(url.pathname)) {
        const response = fixture.respond(url.pathname, request.method(), JSON.parse(request.postData() || '{}'));
        void request.respond({ ...response, contentType: 'application/json' });
      } else if (url.origin === new URL(BASE).origin || /^(data:|blob:)/.test(url.protocol)) void request.continue();
      else void request.abort();
    });
    if (mode === 'recovery') {
      await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => localStorage.setItem('gr_auth_intents', JSON.stringify([{nonce:'c'.repeat(64),kind:'recovery',next:'/app/settings/account',createdAt:Date.now()}])));
      await page.goto(`${BASE}/app?gr_auth=${'c'.repeat(64)}&token=synthetic-reset-token`, { waitUntil: 'domcontentloaded' });
    } else if (mode === 'unknown-intent') {
      await page.goto(`${BASE}/app?gr_auth=${'a'.repeat(64)}`, { waitUntil: 'domcontentloaded' });
    } else {
      await page.goto(`${BASE}/login?next=%2Fapp%2Fsettings%2Faccount%23callback`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => /GitHub/.test(b.textContent) && !b.disabled));
      await page.evaluate(() => [...document.querySelectorAll('button')].find(b => /GitHub/.test(b.textContent)).click());
    }
    const destination = mode === 'valid' ? '/app/settings/account#callback' : mode === 'recovery' ? '/login?reset=1&next=%2Fapp%2Fsettings%2Faccount' : '/login?auth_error=link';
    await page.waitForFunction(expected => location.pathname + location.search + location.hash === expected, { timeout: 15_000 }, destination);
    const state = await page.evaluate(() => ({ session: JSON.parse(localStorage.getItem('gr_session') || 'null'), intents: JSON.parse(localStorage.getItem('gr_auth_intents') || '[]'), text: document.body.innerText }));
    if (mode === 'valid') {
      await page.waitForFunction(() => document.body.innerText.includes('callback@example.test'));
      assert.equal(state.session?.provider, 'cloudflare');
      assert.equal(state.session?.user_id, 'callback-fixture-user');
      assert.equal(fixture.state.socialCalls, 1);
      assert.equal(fixture.state.sessionCalls, 1);
      assert.equal(state.intents.length, 0);
      await page.goto(`${BASE}/app/settings/account`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.body.innerText.includes('callback@example.test'));
    } else {
      assert.equal(state.session, null);
      assert.equal(fixture.state.sessionCalls, mode === 'missing-session' ? 1 : 0);
      if (mode === 'recovery') {
        assert.equal(state.intents.length, 0);
        assert.equal(await page.evaluate(() => sessionStorage.getItem('gr_reset_token')), 'synthetic-reset-token');
      }
    }
    console.log(`Cloudflare login callback passed: ${mode}`);
    await context.close();
  }
} finally { await browser.close(); }
