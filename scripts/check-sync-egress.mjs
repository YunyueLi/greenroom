#!/usr/bin/env node
// Real browser modules and cross-tab storage; all cloud traffic is intercepted.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { dirname,join } from 'node:path';
import { fileURLToPath,pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromePath } from './lib/chrome-path.mjs';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const req=createRequire(join(root,'app-v2/package.json'));
const {createServer}=await import(pathToFileURL(req.resolve('vite')).href);
const puppeteer=(await import(pathToFileURL(req.resolve('puppeteer-core')).href)).default;
const server=await createServer({
 root:join(root,'app-v2'),logLevel:'silent',envFile:false,
 define:{'import.meta.env.VITE_CLOUD_AUTH_URL':JSON.stringify('https://sync-fixture.auth.test')},
 plugins:[{name:'sync-egress-harness',configureServer(server){
  server.middlewares.use('/egress-harness',(_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Sync regression</title>');});
 }}],server:{host:'127.0.0.1',port:0}
});
await server.listen();
const base=`http://127.0.0.1:${server.httpServer.address().port}`;
const browser=await puppeteer.launch({executablePath:chromePath(),headless:true,args:process.env.CI?['--no-sandbox']:[]});
const ctx=await browser.createBrowserContext();
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hashOf=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const store=new Map();
const initialChat={id:'egress-thread',title:'Fixture',at:'2026-09-01T00:00:00.000Z',msgs:[{id:'message-1',role:'user',turnId:'turn-1',at:'2026-09-01T00:00:00.000Z',text:'fixture '.repeat(100000)}]};
const initialHash=hashOf(initialChat);
store.set('doc:chat::egress-thread',{kind:'doc:chat',key:'egress-thread',updated_at:'2026-09-01T00:00:00.000Z',hash:initialHash,revision:initialHash,size_bytes:JSON.stringify(initialChat).length,data:initialChat});
let reads=0,writes=0,bytes=0,bodyRows=0;
const cors={'Access-Control-Allow-Origin':base,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
async function open(seed=false){
 const page=await ctx.newPage();await page.setRequestInterception(true);
 page.on('request',request=>{
  const u=new URL(request.url());if(u.origin===base)return void request.continue();
  if(u.hostname!=='sync-fixture.auth.test')return void request.abort();
  const reply=(status,body='')=>request.respond({status,headers:cors,contentType:'application/json',body});
  if(request.method()==='OPTIONS')return void reply(204);
  const p=request.method()==='POST'?JSON.parse(request.postData()||'{}'):{};
  if(u.pathname==='/api/workspace/manifest'&&request.method()==='GET'){
   reads++;
   const rows=[...store.values()].map(({data:_d,...head})=>head);
   const body=JSON.stringify({version:1,rows});bytes+=Buffer.byteLength(body);return void reply(200,body);
  }
  if(u.pathname==='/api/workspace/read'&&request.method()==='POST'){
   const row=store.get(`${p.kind}::${p.key}`);
   if(!row||row.revision!==p.revision)return void reply(409,JSON.stringify({error:'conflict'}));
   bodyRows++;
   const body=JSON.stringify(row);bytes+=Buffer.byteLength(body);return void reply(200,body);
  }
  if(u.pathname==='/api/workspace/pull'&&request.method()==='POST'){
   const rows=[...store.values()].map(row=>p?.[row.kind]?.[row.key]===row.hash?(({data:_d,...h})=>h)(row):row);
   bodyRows+=rows.filter(r=>Object.hasOwn(r,'data')).length;
   const body=JSON.stringify({version:1,rows});bytes+=Buffer.byteLength(body);return void reply(200,body);
  }
  if(u.pathname==='/api/workspace/save'&&request.method()==='POST'){
   const id=`${p.kind}::${p.key}`,prev=store.get(id);
   if((prev?.revision??null)!==p.expectedRevision)return void reply(409,JSON.stringify({error:'conflict'}));
   const hash=hashOf(p.data),changed=prev?.hash!==hash;
   const revision=changed?createHash('sha256').update(`${prev?.revision??''}:${hash}`).digest('hex'):prev.revision;
   store.set(id,{kind:p.kind,key:p.key,updated_at:new Date().toISOString(),hash,revision,size_bytes:JSON.stringify(p.data).length,data:p.data});
   writes++;return void reply(200,JSON.stringify({changed,hash,revision}));
  }
  return void reply(400,JSON.stringify({unexpected:u.pathname}));
 });
 await page.goto(base+'/egress-harness');
 assert.equal(await page.title(),'Sync regression','the isolated harness must run before the product app');
 if(seed)await page.evaluate(()=>{
  localStorage.setItem('gr_session',JSON.stringify({access_token:'fixture-token',user_id:'egress-user',expires_at:Math.floor(Date.now()/1000)+3600}));
  localStorage.setItem('gr_owner',JSON.stringify({uid:'egress-user',hydrated:true}));
 });
 await page.evaluate(async()=>{
  const sync=await import('/src/lib/sync');window.egressSync=sync;
  const result=await sync.syncNow();if(result.state!=='ok')throw new Error(JSON.stringify(result));
  window.egressStop=sync.startAutoSync();
 });
 return page;
}
try{
 const a=await open(true),b=await open();
 for(const page of [a,b])await page.evaluate(async()=>{const r=await window.egressSync.syncNow();if(r.state!=='ok')throw new Error(JSON.stringify(r));});
 const before={reads,writes,bytes,bodyRows};
 for(let i=0;i<4;i++)await a.evaluate(async()=>{const r=await window.egressSync.syncNow();if(r.state!=='ok')throw new Error(JSON.stringify(r));});
 await new Promise(resolve=>setTimeout(resolve,11000));
 assert.equal(writes,before.writes,'unchanged data must not be written again');
 assert.equal(reads-before.reads,4,'no cross-tab feedback loop after four explicit syncs');
 assert.equal(bodyRows,before.bodyRows,'no unchanged row bodies downloaded');
 assert.ok(bytes-before.bytes<5000,'four syncs stay below 5 KB with 800 KB history');
 console.log(JSON.stringify({pass:true,scenario:'two tabs, jsonb reordered content, 4 no-op syncs plus 11 seconds idle',reads:reads-before.reads,writes:writes-before.writes,bodyRows:bodyRows-before.bodyRows,bytes:bytes-before.bytes}));
}finally{await ctx.close();await browser.close();await server.close();}
