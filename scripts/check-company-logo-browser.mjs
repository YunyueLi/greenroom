#!/usr/bin/env node
// Decode every published asset, and render the actual Mark component on light/dark surfaces at 1x/3x.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtemp, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { chromePath } from './lib/chrome-path.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'app-v2/package.json'));
const { createServer } = await import(pathToFileURL(require.resolve('vite')).href);
const puppeteer = require('puppeteer-core');
const profile = await mkdtemp(join(tmpdir(), 'greenroom-logo-browser-'));
const shots = process.env.GR_LOGO_SHOTS;
if (shots) await mkdir(shots, { recursive: true });
const server = await createServer({ root: join(root, 'app-v2'), configFile: false, cacheDir: join(profile, 'vite-cache'), appType: 'custom', logLevel: 'error', optimizeDeps: { include: ['react', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'lucide-react', '@radix-ui/react-tooltip'] }, server: { host: '127.0.0.1', port: 0 } });
server.middlewares.use('/__logo_quality__', async (_req, res) => {
  res.setHeader('Content-Type', 'text/html');
  res.end(await server.transformIndexHtml("/__logo_quality__", `<html><head><link rel="icon" href="data:,"></head><body><div id="root"></div><div id="assets"></div><script type="module">
import React from 'react';
import {createRoot} from 'react-dom/client';
import {Mark} from '/src/components/primitives.tsx';
import {BUNDLED_LOGO_PATHS} from '/src/lib/logo-manifest.ts';
import '/src/styles/tokens.css';
import '/src/styles/base.css';
import '/src/styles/primitives.css';
const names=['京东','美团','Apple','Sony','小红书','没有素材的公司'];
createRoot(document.getElementById('root')).render(React.createElement('div',{style:{display:'flex',flexWrap:'wrap',gap:24,padding:24}},...names.map(company=>React.createElement('div',{key:company},React.createElement('div',null,company),...[28,40].map(size=>React.createElement(Mark,{key:size,company,size}))))));
for(const [domain,src] of Object.entries(BUNDLED_LOGO_PATHS)){const img=document.createElement('img');img.src=src;img.alt=domain;img.width=40;img.height=40;img.style.objectFit='contain';document.getElementById('assets').append(img)}
window.logoCount=Object.keys(BUNDLED_LOGO_PATHS).length;
</script></body></html>`));
});
let browser;
try {
  await server.listen();
  const address = server.httpServer.address();
  browser = await puppeteer.launch({ executablePath: chromePath(), headless: true, userDataDir: profile, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  page.on('console', msg => { if(msg.type()==='error') console.error(msg.text()); });
  const external = [];
  page.on('request', req => { if (/^https?:/.test(req.url()) && new URL(req.url()).hostname !== '127.0.0.1') external.push(req.url()); });
  await page.goto(`http://127.0.0.1:${address.port}/__logo_quality__`);
  await page.waitForFunction(() => window.logoCount > 0 && document.querySelectorAll('.mark-chip').length === 12, {timeout: 10000});
  await page.evaluate(() => Promise.all([...document.images].map(img => img.decode())));
  // Regression for the real low-contrast white-on-yellow Meituan mark: inspect the rendered source pixels.
  const meituanContrast = await page.evaluate(() => {
    const img = document.querySelector('#root img[src*="meituan.com.svg"]');
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 40;
    const context = canvas.getContext('2d'); context.drawImage(img, 0, 0, 40, 40);
    const pixels = context.getImageData(0, 0, 40, 40).data;
    let dark = 0, yellow = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i+3] < 200) continue;
      if (pixels[i] + pixels[i+1] + pixels[i+2] < 90) dark++;
      if (pixels[i] > 200 && pixels[i+1] > 140 && pixels[i+2] < 70) yellow++;
    }
    return {dark, yellow};
  });
  assert.ok(meituanContrast.dark >= 80 && meituanContrast.yellow >= 400, `Meituan lettering must remain dark and readable on its yellow tile: ${JSON.stringify(meituanContrast)}`);
  for (const width of [390,900]) for (const dpr of [1,3]) for (const theme of ['light','dark']) {
    await page.setViewport({width, height: 300, deviceScaleFactor: dpr});
    await page.evaluate(theme => {document.documentElement.dataset.theme=theme;document.getElementById('assets').style.display='none';},theme);
    const result = await page.evaluate(() => ({
      count: document.querySelectorAll('#assets img').length,
      marks: [...document.querySelectorAll('.mark-chip')].map(x=>({width:x.getBoundingClientRect().width,height:x.getBoundingClientRect().height,background:getComputedStyle(x).backgroundColor,src:x.querySelector('img')?.getAttribute('src')??'',fallback:x.classList.contains('is-fallback')})),
      broken: [...document.images].filter(x=>!x.complete || !x.naturalWidth).length,
      overflow:document.documentElement.scrollWidth>innerWidth
    }));
    assert.equal(result.broken,0); assert.equal(result.overflow,false);
    assert.equal(result.marks.filter(x=>x.fallback).length,2);
    for (const mark of result.marks) {assert.ok([28,40].includes(mark.width));assert.equal(mark.height,mark.width);if(!mark.fallback)assert.equal(mark.background,'rgb(255, 255, 255)');}
    assert.match(result.marks[0].src,/\/logos\/jd\.com\.svg\?v=/);
    if (shots) await page.screenshot({path:join(shots,`marks-${width}-${theme}-${dpr}x.png`)});
    console.log(`Company logo browser: ${result.count} decoded assets; actual 28/40px Mark components; ${width}px ${theme} ${dpr}x passed.`);
  }
  assert.deepEqual(errors,[]); assert.deepEqual(external,[]);
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(profile,{recursive:true,force:true});
}
