#!/usr/bin/env node
// Exercise the production dialog and shared controls with isolated source/model and
// workspace boundaries. No account, external page, or paid model is contacted.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromePath } from './lib/chrome-path.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const app = join(root, 'app-v2');
const req = createRequire(join(app, 'package.json'));
const esbuild = req('esbuild');
const pure = await esbuild.build({ entryPoints: [join(app, 'src/lib/opportunity-intake.ts')], bundle: true, write: false, format: 'esm', platform: 'node' });
const { emptyOpportunityDraft, isIntakeIdentity, applyIntakeIdentity } = await import(`data:text/javascript;base64,${Buffer.from(pure.outputFiles[0].text).toString('base64')}`);
assert.equal(isIntakeIdentity({ company: '', role: '' }), true);
assert.equal(isIntakeIdentity({ company: {}, role: 'Designer' }), false);
assert.equal(isIntakeIdentity({ company: 'Fixture', role: null }), false);
assert.deepEqual(applyIntakeIdentity({ ...emptyOpportunityDraft(), company: 'Reviewed company', jd: 'Source' }, { company: 'Model company', role: ' Designer ', location: ' Remote ' }), {
  company: 'Reviewed company', role: 'Designer', jd: 'Source', url: '', notes: '', location: 'Remote',
});
const sourceText = 'Fixture Labs\nProduct Designer\nDesign accessible product flows and work with engineers to test improvements. Requirements: research experience, clear communication, and interaction design skills.';
const stubs = {
  'components/shell/app-context.tsx': `export const useApp = () => ({ toast: (...args) => fixture.toasts.push(args), startJob: spec => fixture.jobs.push(spec) });`,
  'data/demo-i18n.ts': `export const useWorkspace = () => ({ opportunities: fixture.rows });`,
  'data/store.ts': `export const getWorkspace = () => ({ opportunities: fixture.rows }); export const newOpportunity = (fields, patch) => ({...fields, ...patch, id: 'created-' + fixture.writes.length}); export const addOpportunity = row => { fixture.writes.push(row); fixture.rows.push(row); };`,
  'lib/api.ts': `export class ApiError extends Error { constructor(kind) { super(kind); this.kind=kind; } }; export const createHostedOperation = () => ({operationId:'fixture-image',userOperationId:'fixture-image'}); export const fetchWithRetry = () => {throw new Error('Unexpected transport');}; export const getBackend = () => ({base:''}); export const apiUrl = (p='') => p; export const paidOperationHeaders = () => ({});`,
  'lib/auth.ts': `export const getSession = () => fixture.loggedIn ? {access_token:'fixture'} : null; export const freshToken = async () => 'fixture'; export const subscribe = () => () => {};`,
  'lib/assistant.ts': `export const jdSpec = input => { const oppId = 'analyzed-' + fixture.writes.length; fixture.writes.push({...input,id:oppId}); return {oppId,spec:{input}}; };`,
  'lib/gen.ts': `export const cancelRemoteOperation = async (operationId,userOperationId) => { fixture.cancels.push({operationId,userOperationId}); return {state:'canceled',billing_pending:false}; }; export const withTimeout = () => { throw new Error('Unexpected transport invocation'); }; export async function genJson(task,input,opts){ const result = await fixture.invoke('extract', input, opts.signal); if (opts.validate && !opts.validate(result)) throw new Error('invalid fixture result'); return result; }`,
  'lib/err-text.ts': `export const errText = (error,t) => t('err_offline');`,
  'lib/vision.ts': `export { isImage, toDataUrl, IMAGE_MAX_BYTES } from ${JSON.stringify(join(app, 'src/lib/vision.ts'))}; export const readImage = (data,question,signal) => fixture.invoke('vision', {data,question}, signal);`,
  'lib/job-sources.ts': `export const fetchJobByUrl = (url,signal) => fixture.invoke('link', url, signal); export const multilingualQueryVariants = () => []; export const yearsBand = () => ''; `,
  'lib/ext.ts': `export class ExtError extends Error{}; export const hasExt = () => false; export const extReadTab = () => {}; export const extReadUrls = () => {}; export const extTabs = () => {}; export const extHello = () => {}; export const extensionVersionAtLeast = () => true;`,
};
const built = await esbuild.build({
  stdin: { resolveDir: app, sourcefile: 'intake-test.tsx', loader: 'tsx', contents: `
    import React, {useRef,useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {MemoryRouter} from 'react-router-dom';
    import {LanguageScope} from './src/i18n';
    import {AddOpportunityDialog} from './src/components/AddOpportunityDialog';
    window.fixture = {
      rows: [], writes: [], jobs: [], calls: [], cancels: [], toasts: [], loggedIn: true,
      text: ${JSON.stringify(sourceText)}, identity: {company:'Fixture Labs',role:'Product Designer'},
      async invoke(kind, payload, signal) {
        this.calls.push({kind,payload});
        const value = kind === 'extract' ? this.identity : kind === 'vision' ? {text:this.text, model:'fixture'} : {company:'Fixture Labs',role:'Product Designer',location:'Remote',jd:this.text,url:payload};
        if(this.fail === kind) throw new Error('fixture failure');
        if(this.pause === kind) return new Promise(resolve => {this.release = () => resolve(value);});
        return value;
      }
    };
    function Harness() {
      const [open,setOpen] = useState(false); const button = useRef(null);
      return <LanguageScope lang={new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'zh'} onChange={()=>{}}><MemoryRouter><button id="open" ref={button} onClick={()=>setOpen(true)}>Open intake</button><AddOpportunityDialog open={open} onOpenChange={setOpen} returnFocusRef={button}/></MemoryRouter></LanguageScope>;
    }
    createRoot(document.getElementById('root')).render(<Harness/>);
  ` },
  bundle: true, format: 'iife', write: false, platform: 'browser',
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
  plugins: [{ name: 'fixture-boundaries', setup(build) {
    build.onResolve({filter:/\.css$/}, args => ({path:args.path,namespace:'empty-css'}));
    build.onLoad({filter:/.*/,namespace:'empty-css'}, () => ({contents:'',loader:'js'}));
    build.onResolve({filter:/.*/}, args => {
      if(args.namespace === 'fixture' || !args.path.startsWith('.')) return;
      const full = resolve(dirname(args.importer), args.path);
      const key = Object.keys(stubs).find(key => full === join(app,'src',key.replace(/\.(tsx?|js)$/,'')));
      return key ? {path:key,namespace:'fixture'} : undefined;
    });
    build.onLoad({filter:/.*/,namespace:'fixture'}, args => ({contents:stubs[args.path],loader:'js',resolveDir:app}));
  }}],
});
const css = ['tokens.css','base.css','ui.css','primitives.css','screens.css','opportunity-intake.css'].map(name => readFileSync(join(app,'src/styles',name),'utf8').replace(/^@import[^;]+;/gm,'')).join('\n');
const browser = await req('puppeteer-core').launch({executablePath:chromePath(),headless:true});
let checks = 4;
const page = await browser.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.setRequestInterception(true);
page.on('request', request => request.respond({status:request.isNavigationRequest()?200:404,contentType:'text/html',body:request.isNavigationRequest()?'<div id="root"></div>':''}));
async function fresh({width=1280,height=900,lang='zh'}={}) {
  await page.setViewport({width,height});
  await page.goto(`http://intake.fixture/?lang=${lang}`);
  await page.addStyleTag({content:css});
  await page.addScriptTag({content:built.outputFiles[0].text});
  await page.click('#open');
  await page.waitForSelector('[role="dialog"] textarea');
}
async function clickText(text) {
  const clicked = await page.evaluate(text => {const button=[...document.querySelectorAll('button')].find(node=>node.textContent.trim()===text); if(!button || button.disabled) return false; button.click(); return true;},text);
  assert.equal(clicked,true,`Clickable action: ${text}`);
}
async function fill(selector,value) { await page.click(selector); await page.$eval(selector,(el,value)=>{const setter=Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set;setter.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));},value); }
async function writes(n=0) { assert.equal(await page.evaluate(()=>fixture.writes.length),n,'No unconfirmed workspace writes'); checks++; }
async function identifyText() { await fill('textarea',sourceText); await clickText('识别并核对'); await page.waitForFunction(()=>document.querySelector('.intake-review-top') && !document.querySelector('[role="status"]')?.textContent.includes('正在')); await page.waitForFunction(()=>document.querySelector('.gen-two input')?.value==='Fixture Labs'); }
async function selectImage() {
  await clickText('岗位截图');
  await page.$eval('input[type="file"]',input=>{const data=new DataTransfer();data.items.add(new File([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aMN0AAAAASUVORK5CYII='),c=>c.charCodeAt(0))],'fixture.png',{type:'image/png'}));input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.waitForSelector('.intake-image-preview img');
}
try {
  await fresh();
  await identifyText();
  await writes();
  await fill('.gen-two input','Reviewed Labs');
  await clickText('确认创建');
  await page.waitForFunction(()=>fixture.writes.length===1);
  assert.equal(await page.evaluate(()=>fixture.writes[0].company),'Reviewed Labs');
  assert.equal(await page.evaluate(()=>fixture.jobs.length),0);
  await page.waitForFunction(()=>document.activeElement===document.getElementById('open'));
  checks+=3;

  await fresh();
  await page.evaluate(()=>fixture.rows.push({id:'existing',company:'Fixture Labs',role:'Product Designer',sample:false}));
  await identifyText();
  assert.equal(await page.$eval('.intake-dialog .dlg-foot .btn-primary',el=>el.disabled),true);
  assert.match(await page.$eval('.intake-duplicate',el=>el.textContent),/已有相同岗位/);
  await writes(); checks+=2;

  await fresh();
  await identifyText();
  await page.evaluate(()=>fixture.rows.push({id:'late-existing',company:'Fixture Labs',role:'Product Designer',sample:false}));
  await clickText('确认创建');
  await page.waitForSelector('[role="alert"]');
  await writes();

  await fresh();
  await clickText('岗位链接');
  const url='https://jobs.fixture.test/openings?source=careers#/job/42';
  await fill('input',url);
  await clickText('识别并核对');
  await page.waitForFunction(()=>document.querySelector('.gen-two input')?.value==='Fixture Labs');
  await writes();
  await clickText('确认创建并分析');
  await page.waitForFunction(()=>fixture.jobs.length===1);
  assert.equal(await page.evaluate(()=>fixture.writes[0].url),url);
  checks++;

  await fresh();
  await clickText('岗位链接');
  await page.evaluate(()=>fixture.fail='link');
  await fill('input','https://jobs.fixture.test/unavailable');
  await clickText('识别并核对');
  await page.waitForSelector('[role="alert"]');
  assert.equal(await page.$('.intake-review-top'),null);
  await writes(); checks++;

  await fresh();
  await page.evaluate(()=>fixture.fail='extract');
  await fill('textarea',sourceText);
  await clickText('识别并核对');
  await page.waitForSelector('[role="alert"]');
  assert.equal(await page.$eval('textarea',el=>el.value),sourceText);
  await writes(); checks++;

  await fresh();
  await selectImage();
  await clickText('识别并核对');
  await page.waitForFunction(()=>document.querySelector('.gen-two input')?.value==='Fixture Labs');
  assert.deepEqual(await page.evaluate(()=>fixture.calls.map(call=>call.kind)),['vision','extract']);
  assert.equal(await page.evaluate(()=>fixture.calls[0].payload.question),'');
  await writes(); checks+=2;

  await fresh();
  await selectImage();
  await page.evaluate(()=>fixture.fail='vision');
  await clickText('识别并核对');
  await page.waitForSelector('[role="alert"]');
  assert.ok(await page.$('.intake-image-preview img'));
  await writes(); checks++;

  await fresh();
  await selectImage();
  await page.evaluate(()=>fixture.pause='vision');
  await clickText('识别并核对');
  await page.waitForFunction(()=>typeof fixture.release==='function');
  await clickText('停止识别');
  await page.waitForFunction(()=>fixture.cancels.length===1);
  await page.evaluate(()=>fixture.release());
  assert.equal(await page.$('.intake-review-top'),null);
  await writes(); checks+=2;

  await fresh();
  await clickText('岗位截图');
  await page.$eval('input[type="file"]',input=>{const data=new DataTransfer();data.items.add(new File([new Uint8Array(6*1024*1024+1)],'oversize.png',{type:'image/png'}));input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.waitForSelector('[role="alert"]');
  assert.match(await page.$eval('[role="alert"]',el=>el.textContent),/6 MB/);
  assert.equal(await page.evaluate(()=>fixture.calls.length),0); checks+=2;

  await fresh();
  await page.evaluate(()=>fixture.pause='extract');
  await fill('textarea',sourceText);
  await clickText('识别并核对');
  await page.waitForFunction(()=>typeof fixture.release==='function');
  await clickText('停止识别');
  await fill('.gen-two input','Manual after cancellation');
  await page.evaluate(()=>fixture.release());
  await page.waitForFunction(()=>document.querySelector('.gen-two input')?.value==='Manual after cancellation');
  await writes(); checks++;

  await fresh();
  await page.evaluate(()=>fixture.pause='extract');
  await fill('textarea',sourceText);
  await clickText('识别并核对');
  await page.waitForFunction(()=>typeof fixture.release==='function');
  await clickText('取消');
  await page.waitForSelector('[role="dialog"]',{hidden:true});
  await page.evaluate(()=>fixture.release());
  await page.click('#open');
  await page.waitForSelector('textarea');
  assert.equal(await page.$eval('textarea',el=>el.value),'');
  await writes(); checks++;

  for(const viewport of [{width:390,height:844},{width:320,height:568},{width:1280,height:500}]) {
    await fresh({...viewport,lang:'en'});
    await clickText('Enter manually');
    await page.waitForSelector('.gen-two');
    await page.evaluate(() => Promise.all(document.getAnimations().map(animation => animation.finished)));
    const geometry=await page.evaluate(()=>{const dialog=document.querySelector('[role="dialog"]');const footer=dialog.querySelector('.dlg-foot');const a=dialog.getBoundingClientRect(),b=footer.getBoundingClientRect();return {left:a.left,right:a.right,bottom:b.bottom,top:b.top,overflow:dialog.scrollWidth>dialog.clientWidth+1,w:innerWidth,h:innerHeight};});
    assert.ok(geometry.left>=0 && geometry.right<=geometry.w && geometry.bottom<=geometry.h && geometry.top>=0 && !geometry.overflow,JSON.stringify(geometry));
    checks++;
  }
  assert.deepEqual(errors,[]); checks++;
  console.log(`Opportunity intake: ${checks} checks passed (source review, confirmation, duplicates, image input, failure recovery, cancellation, focus, and narrow/short layouts).`);
} finally { await browser.close(); }
