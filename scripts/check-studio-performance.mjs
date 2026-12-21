#!/usr/bin/env node
// Isolated real-component regression: fictional resumes, no account or external requests.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const req = createRequire(new URL('../app-v2/package.json', import.meta.url));
const { createServer } = await import(req.resolve('vite'));
const { default: puppeteer } = await import(req.resolve('puppeteer-core'));
const baseline = process.argv.includes('--baseline');
const baselineDir = process.env.GR_PERF_BASELINE;
const out = process.env.GR_PERF_OUT || '/tmp/greenroom-studio-performance';
await mkdir(out, { recursive: true });
const entry = `
import React from 'react';
import ReactDOMClient from 'react-dom/client';
const {createRoot}=ReactDOMClient;
import ReactDOM from 'react-dom';
const {flushSync}=ReactDOM;
import {LangProvider} from '/src/i18n.tsx';
import {ResumeStudioHome} from '/src/components/ResumeStudioPanels.tsx';
import {ResumeSheet,SHEET_DEFAULT} from '/src/components/ResumeSheet.tsx';
import {TEMPLATES} from '/src/lib/resume-templates.ts';
import {parseResume} from '/src/lib/resume-doc.ts';
import {exampleResumes} from '/src/dev/catalog/fixtures.ts';
import '/src/styles/tokens.css';
import '/src/styles/base.css';
import '/src/styles/primitives.css';
import '/src/styles/screens.css';
import '/src/styles/sheet.css';
import '/src/styles/resume-studio-next.css';
const h=React.createElement, root=createRoot(document.getElementById('root'));
const doc=parseResume(exampleResumes.zh), english=parseResume(exampleResumes.en);
const style={...SHEET_DEFAULT,titleFace:'center',titleEdge:'sides'};
const items=[['base','a'],['target','a'],['translation','a'],['base','b']].map(([kind,group],i)=>({id:String(i),setId:String(i),resumeFileId:group,kind,title:i===3?'示例简历二':'示例简历一',meta:'固定测试内容',doc:kind==='translation'?english:doc,style,history:4}));
const noop=()=>{};
const sheet=()=>root.render(h(LangProvider,null,h('div',{style:{width:'100%',maxWidth:850,margin:'auto'}},h(ResumeSheet,{doc,style,scale:.85}))));
const home=()=>flushSync(()=>root.render(h(LangProvider,null,h(ResumeStudioHome,{items,previewDoc:doc,onOpen:sheet,onImport:noop,onBlank:noop,onCopy:noop,onRename:noop,onDelete:noop,onArchive:noop,archivedSets:[],onRestoreArchived:noop,canDelete:()=>false,onTarget:noop,onTemplate:sheet,translationTarget:'en',translationBusy:false,onCreateTranslation:noop}))));
document.getElementById('enter').onclick=home;
document.getElementById('leave').onclick=()=>flushSync(()=>root.render(null));
window.testReady=true;
`;
// A fresh CI checkout has no pre-generated optimizer files. Let Vite transform
// the fixture's imports and own dependency discovery, just as for a real page.
const cacheDir = await mkdtemp(join(tmpdir(), 'greenroom-studio-deps-'));
const server = await createServer({ root: root+'app-v2', cacheDir, optimizeDeps: {include:['react','react-dom','react-dom/client']}, server: {host:'127.0.0.1',port:0,preTransformRequests:false}, plugins:[{
  name:'studio-performance-fixture',configureServer(server){server.middlewares.use(async(request,response,next)=>{
    if(request.url==='/__studio-performance'){response.setHeader('Content-Type','text/html');response.end(await server.transformIndexHtml('/__studio-performance','<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head><body style="overflow:auto"><nav style="height:64px"><button id="enter">简历工作室</button><button id="leave">离开</button></nav><div id="root"></div><script type="module">'+entry+'</script></body></html>'));return;}
    next();
  });}
}] });
await server.listen();
const base='http://127.0.0.1:'+server.httpServer.address().port;
const executablePath=process.env.GR_CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync);
const browser=await puppeteer.launch({executablePath,headless:true,pipe:true,args:process.env.CI?['--no-sandbox']:[]});
const reports=[];
try {
 for(const width of [1440,390]){
  const page=await browser.newPage();
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.setViewport({width,height:900,deviceScaleFactor:2});
  await page.setRequestInterception(true);
  page.on('request',request=>new URL(request.url()).origin===base||/^(data:|blob:)/.test(request.url())?request.continue():request.abort());
  await page.goto(base+'/__studio-performance');
  await page.waitForFunction(()=>window.testReady);
  const settled=()=>page.evaluate(async()=>{await document.fonts.ready;for(let i=0;i<40;i++)await new Promise(requestAnimationFrame);});
  await page.click('#enter');await settled();
  // Warm identical font/module caches; measure rendering rather than the dev server startup.
  await page.click('#leave');
  const cdp=await page.createCDPSession();await cdp.send('Performance.enable');
  const before=(await cdp.send('Performance.getMetrics')).metrics;
  await page.tracing.start({path:out+'/trace-'+width+'.json',categories:['devtools.timeline','blink.user_timing']});
  const started=performance.now();await page.click('#enter');
  await page.waitForSelector('.rs-preview .sheet-stack');
  const visibleMs=performance.now()-started;
  await settled();
  await page.tracing.stop();
  const after=(await cdp.send('Performance.getMetrics')).metrics;
  const delta=name=>Math.round(((after.find(m=>m.name===name)?.value||0)-(before.find(m=>m.name===name)?.value||0))*1000)/1000;
  const state=await page.evaluate(()=>({nodes:document.querySelectorAll('*').length,sheets:document.querySelectorAll('.rs-preview .sheet-wrap').length,offscreenSheets:[...document.querySelectorAll('.rs-preview')].filter(e=>e.getBoundingClientRect().top>innerHeight+250&&e.querySelector('.sheet-wrap')).length,naturalCopies:document.querySelectorAll('.rs-preview .sheet-measure').length,overflow:document.documentElement.scrollWidth>innerWidth}));
  if(!baseline){assert.equal(state.offscreenSheets,0,'distant previews must not mount');assert.equal(state.naturalCopies,0,'thumbnails must not build measurement copies');assert(delta('LayoutCount')<200,'preview alignment must batch layout reads and writes');}
  assert.equal(state.overflow,false,'no horizontal overflow');
  await page.screenshot({path:out+'/home-'+width+'.png'});
  const first=await page.$('.rshome-card-paper');await first.screenshot({path:out+'/thumb-'+width+'.png'});
  const samples=await page.evaluate(()=>[...document.querySelectorAll('.rshome-card-paper .sheet-stack .sheet-sec-rule')].map(e=>({shift:e.style.getPropertyValue('--sh-rule-pixel-shift'),top:e.getBoundingClientRect().top})));
  // Every template must still render when approached, and open the full preview.
  const beforeScroll=(await cdp.send('Performance.getMetrics')).metrics;
  const templates=await page.$$('.rshome-template');
  for(const template of templates){await template.scrollIntoView();await page.waitForFunction(el=>!!el.querySelector('.sheet-wrap'),{},template);}
  await settled();
  const afterScroll=(await cdp.send('Performance.getMetrics')).metrics;
  const scrollLayoutCount=afterScroll.find(m=>m.name==='LayoutCount').value-beforeScroll.find(m=>m.name==='LayoutCount').value;
  await templates.at(-1).click();await page.waitForSelector('.rshome-template-preview .sheet-stack');await settled();
  await page.screenshot({path:out+'/template-'+width+'.png'});
  await page.keyboard.press('Escape');
  const card=await page.$('.rshome-card');await card.scrollIntoView();await card.click();await settled();
  assert(await page.$('.sheet-stack'),'full sheet opens');
  await page.screenshot({path:out+'/sheet-'+width+'.png'});
  assert.deepEqual(errors,[]);
  if(baselineDir)for(const name of ['thumb','sheet'])assert.deepEqual(await readFile(out+'/'+name+'-'+width+'.png'),await readFile(baselineDir+'/'+name+'-'+width+'.png'),name+' pixels must match the baseline');
  reports.push({width,visibleMs:Math.round(visibleMs),...state,scrollLayoutCount,layoutCount:delta('LayoutCount'),layoutSeconds:delta('LayoutDuration'),scriptSeconds:delta('ScriptDuration'),recalcSeconds:delta('RecalcStyleDuration'),samples});
  console.log(JSON.stringify(reports.at(-1)));await page.close();
 }
 await writeFile(out+'/report.json',JSON.stringify(reports,null,2));
} finally {await browser.close();await server.close();await rm(cacheDir,{recursive:true,force:true});}
