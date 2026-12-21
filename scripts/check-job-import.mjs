#!/usr/bin/env node
// Isolated browser, synthetic pages only. Exercise the production importer, bridge,
// background dispatcher and serialized DOM reader; mock only Chrome and HTTP boundaries.
import assert from 'node:assert/strict';
import { chromePath } from './lib/chrome-path.mjs';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(join(root, 'app-v2/package.json'));
const puppeteer = req('puppeteer-core');
const built = await req('esbuild').build({
  stdin: { resolveDir: join(root, 'app-v2/src'), loader: 'ts', contents: 'export { readJobPostingUrl } from "./lib/job-import"; export { hydrateOpportunityJd } from "./lib/jd-page"; export { getWorkspace, newOpportunity, addOpportunity, updateOpportunity } from "./data/store";' },
  bundle: true, format: 'iife', globalName: 'importer', platform: 'browser', write: false,
  define: { 'import.meta.env': JSON.stringify({ VITE_CLOUD_AUTH_URL: 'https://greenroom-api.ungetsu.net' }), 'process.env.NODE_ENV': '"production"' },
});
const browser = await puppeteer.launch({ executablePath: chromePath(), headless: true });
const tabs = new Map();
const updated = new Set();
const commands = [];
let nextId = 1, created = 0, closed = 0, granted = true, apiReadable = true, apiCalls = 0, cloudCalls = 0;
const posting = '岗位职责\n负责产品规划与设计，推进团队协作并持续改进用户体验。\n任职要求\n本科及以上学历，三年以上产品工作经验。\n工作地点：北京。\n' + '与工程师合作完成需求分析、产品设计、上线验证和迭代，建立可靠的业务流程。'.repeat(7);
const moka = 'https://app.mokahr.com/apply/fixture/123#/job/11111111-1111-4111-8111-111111111111';
async function newPage(url, html) {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request', request => {
    const u = new URL(request.url());
    if (u.pathname === '/api/page-read') {
      cloudCalls++;
      return request.respond({ status: 503, contentType: 'application/json', body: '{}' });
    }
    if (u.pathname === '/api/job-link') {
      if (request.method() === 'OPTIONS') {
        return request.respond({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' } });
      }
      apiCalls++;
      if (!request.headers().authorization) {
        return request.respond({ status: 401, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ error: 'login' }) });
      }
      return request.respond({ status: apiReadable ? 200 : 422, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(apiReadable ? { company: 'Fixture', role: 'Product Engineer', jd: posting } : { error: 'unreadable' }) });
    }
    if (request.isNavigationRequest()) return request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: html || `<title>招聘详情</title><a href="/login">登录</a><main>${posting.replaceAll('\n', '<br>')}</main>` });
    return request.respond({ status: 404, body: '' });
  });
  await page.goto(url);
  return page;
}
let listener;
let reportedVersion;
const bucket = { get: async () => ({}), set: async () => {}, remove: async () => {} };
const manifest = JSON.parse(readFileSync(join(root, 'extension/manifest.json'), 'utf8'));
globalThis.chrome = {
  runtime: { id: 'fixture-extension', getManifest: () => manifest, getURL: p => `chrome-extension://fixture-extension/${p}`, onMessage: { addListener: fn => { listener = fn; } } },
  permissions: { contains: async () => granted },
  storage: { local: bucket, session: bucket },
  tabs: {
    query: async () => Promise.all([...tabs].map(async ([id, page]) => ({ id, url: page.url(), title: await page.title() }))),
    get: async id => ({ id, url: tabs.get(id).url(), title: await tabs.get(id).title() }),
    create: async ({ url, active }) => {
      assert.equal(active, false);
      const id = nextId++;
      const page = await newPage(url);
      tabs.set(id, page); created++;
      // Deliver the browser load event after the background registers its listener.
      setImmediate(() => { for (const fn of updated) fn(id, { status: 'complete' }); });
      return { id, url };
    },
    remove: async id => { await tabs.get(id).close(); tabs.delete(id); closed++; },
    onUpdated: { addListener: fn => updated.add(fn), removeListener: fn => updated.delete(fn) },
  },
  scripting: { executeScript: async ({ target, func, args = [] }) => Promise.all(
    (target.allFrames ? tabs.get(target.tabId).frames() : [tabs.get(target.tabId).mainFrame()])
      .map(async (frame, frameId) => ({ frameId, result: await frame.evaluate(func, ...args) }))
  ) },
};
try {
  await import(pathToFileURL(join(root, 'extension/background.js')).href);
  const app = await newPage('https://greenroom.ungetsu.net/', '<title>Import test</title><main>Fixture</main>');
  await app.exposeFunction('sendExtension', (message) => new Promise(resolve => {
    commands.push(message.cmd);
    if (message.cmd === 'hello' && reportedVersion) { resolve({ ok: true, data: { version: reportedVersion, queued: 0 } }); return; }
    listener(message, { id: 'fixture-extension', url: 'https://greenroom.ungetsu.net/', frameId: 0, tab: { id: 999 } }, resolve);
  }));
  await app.evaluate(version => {
    localStorage.setItem('gr_owner', JSON.stringify({ uid: 'fixture-user', hydrated: true }));
    localStorage.setItem('gr_session', JSON.stringify({ provider: 'cloudflare', access_token: 'fixture-job-import-token', user_id: 'fixture-user', expires_at: Math.floor(Date.now() / 1000) + 3600 }));
    window.chrome = { runtime: { getManifest: () => ({ version }), sendMessage: (message, reply) => window.sendExtension(message).then(reply) } };
  }, manifest.version);
  await app.addScriptTag({ content: readFileSync(join(root, 'extension/bridge.js'), 'utf8') });
  await app.addScriptTag({ content: built.outputFiles[0].text });
  const read = url => app.evaluate(url => importer.readJobPostingUrl(url), url);
  let job = await read(moka);
  assert.equal(job.role, 'Product Engineer'); assert.equal(job.url, moka);
  assert.equal(apiCalls, 1); assert.equal(commands.length, 0);
  console.log('公开接口成功直接返回，扩展与云端浏览器均不调用。');
  apiReadable = false;
  job = await read(moka);
  assert.ok(job.jd.includes(posting)); assert.equal(job.url, moka);
  assert.equal(created, 1); assert.equal(closed, 1); assert.equal(tabs.size, 0);
  console.log('公开接口不可读时，经真实 bridge 和后台命令读取页面，读完关闭自建页。');
  const existing = await newPage(moka);
  tabs.set(nextId++, existing);
  job = await read(moka);
  assert.ok(job.jd.includes(posting)); assert.equal(created, 1); assert.equal(tabs.size, 1);
  assert.equal(commands.at(-1), 'readTab');
  console.log('同一完整岗位 URL 复用已开页面，不关闭用户原页面。');
  for (const url of [moka.replace('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'), moka.replace('#', '?source=another#')]) {
    job = await read(url); assert.equal(job.url, url); assert.equal(commands.at(-1), 'readUrls');
  }
  assert.equal(created, 3); assert.equal(closed, 3);
  console.log('不同 hash 或 query 必须独立读取，不串用其他岗位正文。');
  const generic = 'https://jobs.fixture.test/role?job=one';
  const genericPage = await newPage(generic, `<meta charset="utf-8"><title>招聘详情</title><main><a href="/login">登录</a><br>${posting.replaceAll('\n', '<br>')}</main>`);
  tabs.set(nextId++, genericPage);
  job = await read(generic);
  assert.equal(job.url, generic); assert.ok(job.jd.includes(posting));
  assert.equal(commands.at(-1), 'readTab');
  await genericPage.evaluate(() => { document.title = '登录招聘平台'; const input = document.createElement('input'); input.type = 'password'; document.body.append(input); });
  assert.ok((await read(generic)).jd.includes(posting));
  console.log('公开正文与登录标题、侧栏密码框共存时仍能读取，不按登录信号否决内容。');
  reportedVersion = '0.12.9';
  const beforeOld = commands.length;
  assert.equal(await app.evaluate(async url => {
    try { await importer.readJobPostingUrl(url); return 'unexpected success'; }
    catch (error) { return error.reason; }
  }, generic), 'extension_outdated');
  assert.deepEqual(commands.slice(beforeOld), ['hello']);
  reportedVersion = undefined;
  console.log('握手核对后台真实版本，旧扩展在开页或读取前明确停止。');
  granted = false;
  assert.equal(await app.evaluate(async url => {
    try { await importer.readJobPostingUrl(url); return 'unexpected success'; }
    catch (error) { return error.kind; }
  }, moka), 'need-permission');
  assert.equal(created, 3);
  granted = true;
  const before = commands.length;
  await app.evaluate(async url => {
    const controller = new AbortController(); controller.abort();
    try { await importer.readJobPostingUrl(url, controller.signal); throw new Error('not aborted'); }
    catch (error) { if (error.name !== 'AbortError') throw error; }
  }, moka);
  assert.equal(commands.length, before);
  assert.equal(cloudCalls, 0);
  console.log('权限和取消门禁保留；全部导入路径的云端浏览器调用为零。');
  const quarkUrl = 'https://talent.quark.cn/off-campus/position-detail?lang=zh&positionId=100010200012';
  const quarkText = readFileSync(join(root, 'scripts/fixtures/job-reading/quark-public.txt'), 'utf8').trim();
  const quarkPage = await newPage(quarkUrl, `<meta charset="utf-8"><title>千问事业部-千问C端产品经理-北京/杭州</title><main>${quarkText.replaceAll('\n','<br>')}</main>`);
  tabs.set(nextId++, quarkPage);
  job = await read(quarkUrl);
  assert.equal(job.jd, quarkText); assert.equal(job.url, quarkUrl);
  console.log('夸克公开岗位事故文本重放：顶部登录入口不误拦，完整职责及要求原样保留。');
  const savedJd = await app.evaluate(async url => {
    const opportunity = importer.newOpportunity({company:'Fixture', role:'Product', jd:'', justNow:'now', sourceLabel:'Fixture', stageLabel:'Read'}, {url});
    importer.addOpportunity(opportunity);
    await importer.hydrateOpportunityJd(importer.getWorkspace().opportunities.find(o => o.id === opportunity.id));
    return importer.getWorkspace().opportunities.find(o => o.id === opportunity.id).jd;
  }, quarkUrl);
  assert.equal(savedJd, quarkText);
  const editedJd = await app.evaluate(async url => {
    const opportunity = importer.newOpportunity({company:'Fixture', role:'Product', jd:'', justNow:'now', sourceLabel:'Fixture', stageLabel:'Read'}, {url});
    importer.addOpportunity(opportunity);
    const reading = importer.hydrateOpportunityJd(importer.getWorkspace().opportunities.find(o => o.id === opportunity.id));
    importer.updateOpportunity(opportunity.id, {jd:'用户刚刚补充的招聘信息'});
    await reading;
    return importer.getWorkspace().opportunities.find(o => o.id === opportunity.id).jd;
  }, quarkUrl);
  assert.equal(editedJd, '用户刚刚补充的招聘信息');
  console.log('已有机会补全使用同一读取管线；迟到的读取不能覆盖用户编辑。');
  // Same production function, serialized into an isolated browser, with short
  // observation budgets. Synthetic content reproduces the Quark failure shape.
  const { readPageContent } = await import(pathToFileURL(join(root, 'extension/page-content.js')).href);
  const capture = (page, options = {}) => page.evaluate(readPageContent, { timeoutMs: 1000, quietMs: 30, ...options });
  const content = await newPage('https://jobs.fixture.test/content', '<title>产品招聘</title><body></body>');
  await content.evaluate(posting => {
    document.body.innerHTML = `<nav>首页 登录</nav><div hidden>${posting} 隐藏岗位</div><div style="display:none">隐藏样例</div><input value="private-value"><textarea>private-text</textarea><article><h1>示例产品经理</h1><h2>职位描述</h2><p>职责段落</p><h2>职位要求</h2><ul><li>本科及以上学历</li><li>三年以上经验</li></ul></article>`;
    const host = document.createElement('section'); document.body.append(host);
    host.attachShadow({mode:'open'}).innerHTML = `<p>${posting}</p><slot></slot>`;
    host.innerHTML = '<p>只显示一次的分发文字</p>';
  }, posting);
  let snapshot = await capture(content);
  assert.ok(snapshot.text.includes('# 示例产品经理'));
  assert.match(snapshot.text, /## 职位描述\n+职责段落/);
  assert.match(snapshot.text, /- 本科及以上学历\n+- 三年以上经验/);
  assert.ok(snapshot.text.includes(posting.replaceAll('\n', ' ')));
  assert.equal(snapshot.text.match(/只显示一次的分发文字/g).length, 1);
  assert.ok(!/隐藏岗位|隐藏样例|private-value|private-text/.test(snapshot.text));
  assert.equal(snapshot.truncated, false);
  console.log('可见结构、段落列表、开放 Shadow DOM 与 slot 正文保留，隐藏内容和表单值不读。');
  await content.evaluate(() => {
    document.body.innerHTML = '<main aria-busy="true">正在加载</main>';
    window.publishContent = text => { const main = document.querySelector('main'); main.textContent = text; main.setAttribute('aria-busy','false'); };
  });
  const pending = capture(content);
  await content.evaluate(text => window.publishContent(text), posting);
  snapshot = await pending;
  assert.ok(snapshot.text.includes('岗位职责')); assert.equal(snapshot.settled, true);
  const limited = await capture(content, { maxChars: 100 });
  assert.equal(limited.truncated, true);
  await content.evaluate(() => document.querySelector('main').setAttribute('aria-busy','true'));
  assert.equal((await capture(content, { timeoutMs: 80 })).settled, false);
  console.log('异步正文按页面变化就绪；忙碌超时和截断明确标记，不能充当完整结果。');
  await genericPage.evaluate(text => {
    document.body.innerHTML = `<article>${text}</article><dialog open aria-modal="true">请登录<input type="password"></dialog>`;
  }, posting);
  const modal = await capture(genericPage, { timeoutMs: 80 });
  assert.ok(!modal.text.includes('岗位职责')); assert.equal(modal.text, '请登录');
  await genericPage.evaluate(text => { document.body.innerHTML = `<main aria-busy="true">${text}</main>`; }, posting);
  assert.equal(await app.evaluate(async url => {
    try { await importer.readJobPostingUrl(url); return 'unexpected success'; }
    catch (error) { return error.reason; }
  }, generic), 'incomplete');
  console.log('真实模态登录只读取当前对话框，未稳定内容不进入导入。');
  const framed = await newPage('https://jobs.fixture.test/frames', `<main>${posting.replaceAll('\n','<br>')}</main><iframe srcdoc="<p>iframe补充任职要求：熟悉用户研究。</p>"></iframe>`);
  tabs.set(nextId++, framed);
  job = await read(framed.url());
  assert.equal(job.url, framed.url()); assert.ok(job.jd.includes('iframe补充任职要求'));
  console.log('多帧正文合并保留顶层岗位身份。');
} finally { await browser.close(); }
