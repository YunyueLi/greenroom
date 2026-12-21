#!/usr/bin/env node
// Real settings UI + real auth Worker + isolated D1. No real accounts or upstream requests.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { startLab, client, ORIGIN } from '../auth-worker/scripts/harness.mjs';
const req = createRequire(new URL('../app-v2/package.json', import.meta.url));
const authReq = createRequire(new URL('../auth-worker/package.json', import.meta.url));
const { default: puppeteer } = await import(req.resolve('puppeteer-core'));
const { createOTP } = await import(authReq.resolve('@better-auth/utils/otp'));
const { base32 } = await import(authReq.resolve('@better-auth/utils/base32'));
const BASE = process.env.GR_BASE || 'http://127.0.0.1:5396';
assert(['127.0.0.1', 'localhost'].includes(new URL(BASE).hostname), 'Only isolated local frontends are allowed');
const dark = process.env.GR_MFA_DARK === '1';
const shots = new URL(`../auth-worker/test-results/mfa-settings/${dark ? 'dark/' : ''}`, import.meta.url);
await mkdir(shots, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.GR_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  for (const [width, lang, passwordless] of (dark ? [[390, 'en', false]] : [[1440, 'zh', false], [390, 'zh', true], [390, 'en', false]])) {
    const lab = await startLab({ overrides: { APP_ORIGIN: new URL(BASE).origin } });
    const context = await browser.createBrowserContext();
    let page;
    try {
      const password = 'Synthetic-browser-MFA-2026!';
      const person = client(lab.mf);
      const signup = await person.request('/api/auth/sign-up/email', { body: { email: 'mfa-ui@example.test', name: '安全设置验收', password } });
      assert.equal(signup.response.status, 200);
      if (passwordless) await lab.db.prepare('UPDATE "account" SET providerId=?,password=NULL WHERE userId=?').bind('github', signup.data.user.id).run();
      const session = { provider: 'cloudflare', access_token: signup.response.headers.get('set-auth-token'), user_id: signup.data.user.id, email: signup.data.user.email, expires_at: Math.floor(Date.now() / 1000) + 3600, aal: 'aal1' };
      page = await context.newPage();
      await page.setViewport({ width, height: dark ? 640 : 1000, deviceScaleFactor: 1 });
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }]);
      await page.evaluateOnNewDocument((session, lang) => { localStorage.setItem('gr_session', JSON.stringify(session)); localStorage.setItem('gr_lang', lang); localStorage.setItem('gr_theme', 'light'); }, session, lang);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      let otp, enableCalls = 0, factorsFailure = false, verifyFailure = '', settingsReads = 0;
      await page.setRequestInterception(true);
      const respond = async request => {
        const url = new URL(request.url());
        if (url.pathname.startsWith('/api/auth/')) {
          const headers = { 'access-control-allow-origin': new URL(BASE).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type,authorization', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-expose-headers': 'set-auth-token' };
          if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers });
          if (url.pathname.endsWith('/factors')) {
            settingsReads++;
            if (factorsFailure) return request.respond({ status: 503, headers, contentType: 'text/html', body: '<h1>Unavailable</h1>' });
          }
          if (url.pathname.endsWith('/two-factor/enable')) enableCalls++;
          if (url.pathname.endsWith('/two-factor/verify-totp') && verifyFailure) {
            if (verifyFailure === 'network') return request.abort('failed');
            if (verifyFailure === 'code') return request.respond({ status: 400, headers, contentType: 'application/json', body: JSON.stringify({ code: 'INVALID_CODE' }) });
            return request.respond({ status: 429, headers, contentType: 'application/json', body: '{}' });
          }
          const response = await lab.mf.dispatchFetch(ORIGIN + url.pathname, { method: request.method(), headers: { ...request.headers(), origin: new URL(BASE).origin }, ...(request.postData() ? { body: request.postData() } : {}) });
          const text = await response.text();
          if (process.env.GR_DEBUG_MFA) console.log(url.pathname, response.status, response.ok ? "ok" : JSON.parse(text).code);
          if (url.pathname.endsWith('/two-factor/enable') && response.ok) otp = createOTP(new TextDecoder().decode(base32.decode(new URL(JSON.parse(text).totpURI).searchParams.get('secret'))));
          return request.respond({ status: response.status, headers: { ...headers, 'set-auth-token': response.headers.get('set-auth-token') || '' }, contentType: 'application/json', body: text });
        }
        if (url.pathname.startsWith('/api/')) return request.respond({ status: url.pathname === '/api/workspace/manifest' ? 200 : 404, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, contentType: 'application/json', body: url.pathname === '/api/workspace/manifest' ? '{"version":1,"rows":[]}' : '{}' });
        if (url.origin === new URL(BASE).origin || ['data:', 'blob:'].includes(url.protocol)) return request.continue();
        return request.abort();
      };
      page.on('request', request => { void respond(request).catch(async error => {
        if (!page.isClosed()) { errors.push(error.message); if (!request.isInterceptResolutionHandled()) await request.abort(); }
      }); });
      const zh = lang === 'zh';
      const text = (cn, en) => zh ? cn : en;
      const waitText = value => page.waitForFunction(value => document.body.innerText.includes(value), {}, value);
      const click = async (label, scope = '') => {
        await page.waitForFunction((label, scope) => [...document.querySelectorAll(`${scope} button`)].some(b => b.textContent.trim() === label && !b.disabled), {}, label, scope);
        await page.evaluate((label, scope) => [...document.querySelectorAll(`${scope} button`)].find(b => b.textContent.trim() === label && !b.disabled).click(), label, scope);
      };
      const setPassword = async value => {
        const input = await page.$('[role="dialog"] input[type="password"]');
        await page.waitForFunction(() => !document.querySelector('[role=dialog] input[type=password]').disabled);
        await input.focus(); await input.evaluate(el => el.select()); await input.press('Backspace'); await input.type(value);
        assert.equal(await input.evaluate((el, value) => el.value === value, value), true, 'Password input contains the intended synthetic credential');
      };
      await page.goto(`${BASE}/app/settings/account`, { waitUntil: 'domcontentloaded' });
      await waitText(text('未启用。', 'Not enabled.'));
      assert.equal(await page.$('input[type="password"]'), null);
      await page.screenshot({ path: new URL(`${width}-${lang}-idle.png`, shots).pathname, fullPage: true });
      await click(text('设置验证器应用', 'Set up authenticator app'));
      await page.waitForSelector('[role="dialog"]');
      if (!passwordless) {
        assert.equal(await page.$eval('[role="dialog"] button[type="submit"]', b => b.disabled), true);
        assert.equal(await page.evaluate(() => document.activeElement.type), 'password');
        assert.equal(enableCalls, 0);
        await setPassword('incorrect');
        await click(text('继续设置', 'Continue setup'), '[role="dialog"]');
        await waitText(text('当前密码不正确', 'current password is incorrect'));
        assert.equal(enableCalls, 1);
        assert(!await page.evaluate(() => document.body.innerText.includes('检查网络')));
        await page.screenshot({ path: new URL(`${width}-${lang}-password-error.png`, shots).pathname, fullPage: true });
        assert(await page.$eval('[role="dialog"]', el => { const box = el.getBoundingClientRect(); return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight; }), 'Confirmation stays within the viewport');
        await page.addScriptTag({ path: req.resolve('axe-core/axe.min.js') });
        const audit = await page.evaluate(async () => (await window.axe.run(document.querySelector('[role="dialog"]'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })).violations.map(v => ({ id: v.id, impact: v.impact })));
        assert.deepEqual(audit, [], 'MFA confirmation accessibility');
        await setPassword(password);
      } else assert.equal(await page.$('[role="dialog"] input[type="password"]'), null);
      await click(text('继续设置', 'Continue setup'), '[role="dialog"]');
      await page.waitForSelector('.set-mfa-qr').catch(async error => { console.log('Enrollment failure:', await page.$eval('[role=dialog]', el => el.innerText), errors); throw error; });
      await page.waitForFunction(() => { const img = document.querySelector('.set-mfa-qr'); return img?.complete && img.naturalWidth > 0; });
      await page.screenshot({ path: new URL(`${width}-${lang}-qr.png`, shots).pathname, fullPage: true });
      // Cancel must remove the pending factor, clear the password, and allow a new setup.
      if (width === 1440) {
        await click(text('取消', 'Cancel'), '.set-mfa');
        await waitText(text('未启用。', 'Not enabled.'));
        await click(text('设置验证器应用', 'Set up authenticator app'));
        await page.waitForSelector('[role="dialog"]');
        assert.equal(await page.$eval('[role="dialog"] input[type=password]', el => el.value), '');
        await setPassword(password);
        await click(text('继续设置', 'Continue setup'), '[role="dialog"]');
        await page.waitForSelector('.set-mfa-qr');
      }
      verifyFailure = 'code';
      await page.type('#mfa-enrollment-code', '000000');
      await click(text('启用两步验证', 'Enable two-step verification'));
      await waitText(text('验证码不正确或已失效', 'That code is incorrect or has expired'));
      await page.type('#mfa-enrollment-code', '000000');
      verifyFailure = 'rate-limit';
      await click(text('启用两步验证', 'Enable two-step verification'));
      await waitText(text('尝试次数过多', 'Too many attempts'));
      verifyFailure = 'network';
      await page.type('#mfa-enrollment-code', '000000');
      await click(text('启用两步验证', 'Enable two-step verification'));
      await waitText(text('无法连接认证服务', "Couldn't reach the authentication service"));
      verifyFailure = '';
      await page.type('#mfa-enrollment-code', await otp.totp());
      await click(text('启用两步验证', 'Enable two-step verification'));
      await waitText(text('已启用。', 'Enabled.'));
      assert.equal(await page.evaluate(() => [...document.querySelectorAll('.set-mfa button')].some(b => /Set up authenticator|设置验证器/.test(b.textContent))), false);
      await click(text('移除', 'Remove'), '.set-mfa');
      if (!passwordless) {
        await setPassword('incorrect');
        await click(text('移除', 'Remove'), '[role="dialog"]');
        await waitText(text('当前密码不正确', 'current password is incorrect'));
        await setPassword(password);
      }
      await click(text('移除', 'Remove'), '[role="dialog"]');
      await waitText(text('未启用。', 'Not enabled.'));
      // A settings read failure must show unknown status, not claim MFA is off.
      factorsFailure = true;
      const beforeReads = settingsReads;
      await page.evaluate(async () => { const { refresh } = await import('/src/lib/auth.ts'); await refresh(); });
      // Re-enter the actual settings route without re-running the login guard.
      await page.evaluate(() => { history.pushState({}, '', '/app/settings/appearance'); dispatchEvent(new PopStateEvent('popstate')); });
      await page.waitForSelector('.set-mfa', { hidden: true });
      await page.evaluate(() => { history.pushState({}, '', '/app/settings/account'); dispatchEvent(new PopStateEvent('popstate')); });
      await waitText(text('暂时无法加载安全设置', "Security settings couldn't be loaded"));
      assert(settingsReads > beforeReads);
      assert.equal(await page.$('input[type="password"]'), null);
      assert(!await page.evaluate(() => document.querySelector('.set-mfa').closest('.set-row').innerText.includes('未启用')));
      await page.screenshot({ path: new URL(`${width}-${lang}-load-error.png`, shots).pathname, fullPage: true });
      factorsFailure = false;
      await click(text('刷新安全设置', 'Refresh security settings'));
      await waitText(text('未启用。', 'Not enabled.'));
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(errors, []);
      console.log(`MFA browser passed: ${width}px ${lang} ${passwordless ? 'OAuth' : 'password'}; real enrollment, verification, removal, typed errors and recovery`);
    } catch (error) {
      if (page && !page.isClosed()) console.log('Failure state:', await page.evaluate(() => ({ path: location.pathname, text: document.querySelector('.set-mfa')?.innerText, dialog: document.querySelector('[role=dialog]')?.innerText })));
      throw error;
    } finally { await context.close(); await lab.mf.dispose(); }
  }
} finally { await browser.close(); }
