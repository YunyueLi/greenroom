#!/usr/bin/env node
// Production sync/store/chat modules in isolated browser contexts. Every cloud
// request is intercepted; the test never opens a signed-in user profile.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createHash, randomUUID} from 'node:crypto';
const root=fileURLToPath(new URL('../',import.meta.url)), req=createRequire(new URL('../app-v2/package.json',import.meta.url));
const {createServer}=await import(pathToFileURL(req.resolve('vite')).href);
const puppeteer=(await import(pathToFileURL(req.resolve('puppeteer-core')).href)).default;
const fixture='https://sync-fixture.invalid';
// Register before Vite's SPA fallback. Otherwise /sync-harness boots the real
// app before fixture ownership is installed, creating a stale-page identity.
const server=await createServer({root:root+'app-v2',logLevel:'silent',define:{'import.meta.env.VITE_CLOUD_AUTH_URL':JSON.stringify(fixture)},server:{host:'127.0.0.1',port:0},plugins:[{
 name:'isolated-sync-harness',configureServer(server){
  server.middlewares.use('/sync-harness',async (_req,res,next)=>{
   try { res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/sync-harness','<!doctype html><title>Sync fixture</title>')); }
   catch(error){next(error);}
  });
 },
}]});
await server.listen();
const base=`http://127.0.0.1:${server.httpServer.address().port}`;
const harnessHtml=await (await fetch(base+'/sync-harness')).text();
assert(harnessHtml.includes('Sync fixture')&&!harnessHtml.includes('/src/main.tsx'),'sync fixture must not boot the product before its account is installed');
const browser=await puppeteer.launch({executablePath:[process.env.GR_CHROME,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome','/usr/bin/chromium'].find(p=>p&&existsSync(p)),headless:true,args:process.env.CI?['--no-sandbox']:[]});
const rows=new Map(); let hold=null, observer=null, requests=0, writes=0, failure=0;
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=data=>createHash('sha256').update(JSON.stringify(canonical(data))).digest('hex');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const bounded=async(p,label)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(label)),12000);})]);}finally{clearTimeout(timer);}};
function pauseChatWrite(){const entered=deferred(),release=deferred();hold={entered,release};return hold;}
async function open(){
 const ctx=await browser.createBrowserContext(),page=await ctx.newPage(); await page.setRequestInterception(true);
 page.on('request',async request=>{
  const url=new URL(request.url());if(url.origin===base)return void request.continue();
  if(url.origin!==fixture)return void request.abort();
  const headers={'Access-Control-Allow-Origin':base,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
  const reply=(status,data={})=>request.respond({status,headers,contentType:'application/json',body:JSON.stringify(data)});
  if(request.method()==='OPTIONS')return void reply(204);
  requests++;const body=JSON.parse(request.postData()||'{}'),path=url.pathname.split('/').at(-1),id=JSON.stringify([body.kind,body.key]);
  if(failure)return void reply(failure);
  if(path==='manifest')return void reply(200,{version:1,rows:[...rows.values()].map(({data,...head})=>head)});
  if(path==='pull')return void reply(200,{version:1,rows:[...rows.values()].map(({size_bytes,...row})=>{const {data,...head}=row;return body[row.kind]?.[row.key]===row.hash?head:row;})});
  if(path==='read'){const row=rows.get(id);return void reply(row?.revision===body.revision?200:409,row??{});}
  if(path==='save'){
   const previous=rows.get(id),fingerprint=hash(body.data);
   if(previous?.hash===fingerprint)return void reply(200,{revision:previous.revision,hash:fingerprint,changed:false});
   if((previous?.revision??null)!==body.expectedRevision)return void reply(409);
   const revision=randomUUID();writes++;rows.set(id,{kind:body.kind,key:body.key,data:body.data,hash:fingerprint,revision,updated_at:new Date().toISOString(),size_bytes:JSON.stringify(body.data).length});
   observer?.(body);
   if(body.kind==='doc:chat'&&hold){const current=hold;hold=null;current.entered.resolve();await current.release.promise;}
   return void reply(200,{revision,hash:fingerprint,changed:true});
  }
  if(path==='delete'){if(rows.get(id)?.revision!==body.expectedRevision)return void reply(409);rows.delete(id);writes++;return void reply(200);}
  return void reply(404);
 });
 await page.goto(base+'/sync-harness');
 await page.evaluate(()=>{localStorage.setItem('gr_session',JSON.stringify({provider:'cloudflare',access_token:'fixture-token',user_id:'fixture-owner',expires_at:Math.floor(Date.now()/1000)+3600}));localStorage.setItem('gr_owner',JSON.stringify({uid:'fixture-owner',hydrated:true}));});
 await page.evaluate(async()=>{const sync=await import('/src/lib/sync.ts'),chat=await import('/src/data/chat.ts'),store=await import('/src/data/store.ts');window.s={sync,chat,store};const r=await sync.syncNow();if(r.state!=='ok')throw new Error(JSON.stringify(r));});
 return {ctx,page};
}
try{
 const a=await open();
 await a.page.evaluate(()=>{const {chat,sync}=window.s;window.thread=chat.newThread();chat.addMsg(window.thread,{role:'user',text:'first'});window.stopSync=sync.startAutoSync();});
 const first=pauseChatWrite();
 await a.page.evaluate(()=>{window.firstSync=window.s.sync.syncNow();});
 await bounded(first.entered.promise,'first upload did not start');
 await a.page.evaluate(()=>window.s.chat.addMsg(window.thread,{role:'user',text:'during-first-upload'}));
 const second=pauseChatWrite();first.release.resolve();
 await bounded(second.entered.promise,'chat edit during upload was not queued');
 const completed=deferred();observer=body=>{if(body.data.msgs?.some(m=>m.text==='during-followup-upload'))completed.resolve();};
 await a.page.evaluate(()=>window.s.chat.addMsg(window.thread,{role:'user',text:'during-followup-upload'}));
 second.release.resolve();
 await bounded(completed.promise,'edit during follow-up upload was not queued');observer=null;
 await a.page.evaluate(async()=>{await window.s.sync.syncLatest();window.stopSync();});
 console.log('PASS chat edits during both original and follow-up uploads reach the cloud');
 const b=await open();
 assert.equal(await b.page.evaluate(()=>window.s.chat.getChat().threads.find(t=>t.msgs.some(m=>m.text==='first'))?.msgs.length),3);
 console.log('PASS a fresh isolated device restores all three messages');
 const beforeWrites=writes,beforeRequests=requests;
 for(const client of[a,b])await client.page.evaluate(async()=>{for(let i=0;i<3;i++){const r=await window.s.sync.syncNow();if(r.state!=='ok')throw new Error(JSON.stringify(r));}});
 assert.equal(writes,beforeWrites);
 console.log(JSON.stringify({pass:true,scenario:'two independent devices, six unchanged syncs',requests:requests-beforeRequests,businessWrites:writes-beforeWrites}));
 await a.page.evaluate(()=>{window.s.chat.removeThread(window.thread);});
 await a.page.evaluate(async()=>{const r=await window.s.sync.syncNow();if(r.state!=='ok')throw new Error(JSON.stringify(r));});
 await b.page.evaluate(async()=>{const r=await window.s.sync.syncNow();if(r.state!=='ok')throw new Error(JSON.stringify(r));});
 assert.equal(await b.page.evaluate(()=>window.s.chat.getChat().threads.some(t=>t.msgs.some(m=>m.text==='first'))),false);
 console.log('PASS deletion converges on the second isolated device');
 // Drive only the retry timers, without waiting real minutes or mocking sync.
 await b.page.evaluate(()=>{
  window.originalTimeout=window.setTimeout;window.retryTimers=[];
  window.setTimeout=(fn,delay,...args)=>new Error().stack.includes('settleAutoRetry')
   ? (window.retryTimers.push({fn,delay}),100000+window.retryTimers.length)
   : window.originalTimeout(fn,delay,...args);
  window.stopSync=window.s.sync.startAutoSync();
 });
 failure=503;const beforeFailures=requests;
 await b.page.evaluate(async()=>{
  await window.s.sync.syncNow();
  const ceilings=[5000,15000,30000,60000];
  for(let i=0;i<ceilings.length;i++){
   const timer=window.retryTimers.shift();
   if(!timer||timer.delay<ceilings[i]/2||timer.delay>ceilings[i])throw new Error('Retry backoff outside budget: '+JSON.stringify({i,delay:timer?.delay,status:window.s.sync.getSyncStatus(),queued:window.retryTimers.map(t=>t.delay)}));
   timer.fn();await window.s.sync.syncNow();
  }
  if(window.retryTimers.length)throw new Error('Retry budget exceeded');
  window.stopSync();
 });
 assert.equal(requests-beforeFailures,5,'one initial attempt and four retries');
 failure=413;
 assert.equal(await b.page.evaluate(async()=>{
  window.stopSync=window.s.sync.startAutoSync();const result=await window.s.sync.syncNow();
  if(window.retryTimers.length)throw new Error('Capacity errors must not retry');window.stopSync();return result.failure;
 }),'capacity');
 failure=503;
 await b.page.evaluate(async()=>{
  Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false});
  window.stopSync=window.s.sync.startAutoSync();await window.s.sync.syncNow();
  if(window.retryTimers.length)throw new Error('Offline retries must stop');window.stopSync();
  delete navigator.onLine;window.setTimeout=window.originalTimeout;
 });
 console.log('PASS transient failures have four jittered retries; capacity and offline failures do not retry');
 failure=0;
 await a.ctx.close();await b.ctx.close();
}finally{await browser.close();await server.close();}
