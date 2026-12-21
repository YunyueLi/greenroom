import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { randomBytes,randomUUID } from 'node:crypto';
import { Agent, setGlobalDispatcher } from 'undici';
const root=process.argv[2];
if(!root) throw new Error('Private fixture directory required');
const secrets=JSON.parse(await readFile(root+'/secrets.json','utf8'));
const fixture=JSON.parse(await readFile(root+'/fixture.json','utf8'));
const origin = process.env.CLOUD_CHECK_ORIGIN;
if (!origin) throw new Error('CLOUD_CHECK_ORIGIN environment variable required');
// Some local resolvers return an unrelated address for workers.dev. Use the
// provider's HTTPS DNS response only for this exact host; TLS remains verified.
if(process.env.CLOUDFLARE_HTTPS_DNS === '1') {
 const hostname=new URL(origin).hostname;
 const answer=await fetch('https://cloudflare-dns.com/dns-query?type=A&name='+hostname,{headers:{accept:'application/dns-json'}}).then(r=>r.json());
 const address=answer.Answer?.find(row=>row.type===1)?.data;
 if(!address) throw new Error('Cloudflare DNS lookup failed');
 setGlobalDispatcher(new Agent({connect:{lookup(host,options,callback){
  if(host!==hostname) return callback(new Error('Unexpected host'));
  callback(null,options.all?[{address,family:4}]:address,4);
 }}}));
}
const checks=[];
function client(){ let cookie='';return {
 get cookie(){return cookie;},
 async call(path,body,{method=body===undefined?'GET':'POST',rawCookie=cookie,key=secrets.LAB_ACCESS_KEY}={}){
  const start=performance.now();
  const response=await fetch(origin+path,{method,headers:{origin,'content-type':'application/json','X-Greenroom-Lab-Key':key,cookie:rawCookie},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(60000)});
  const set=response.headers.getSetCookie();if(set.length)cookie=set.map(v=>v.split(';')[0]).join('; ');
  const text=await response.text();let data;try{data=JSON.parse(text);}catch{throw new Error(`${path}: non-JSON HTTP ${response.status}`);}
  return {status:response.status,data,bytes:Buffer.byteLength(text),wallMs:Math.round(performance.now()-start)};
 }
};}
function checked(name,fn){return fn().then(metrics=>{checks.push({name,passed:true,...metrics});console.log(name+': passed');});}
const alice=client(),bob=client();
await checked('Private cloud gate and unauthenticated access',async()=>{
 assert.equal((await alice.call('/api/workspace/export',undefined,{key:''})).status,403);
 assert.equal((await alice.call('/api/workspace/export')).status,401);
});
await checked('Original bcrypt password and immutable account ID',async()=>{
 const login=await alice.call('/api/auth/sign-in/email',{email:fixture.email,password:fixture.password});assert.equal(login.status,200);assert.equal(login.data.user.id,fixture.id);return {loginWallMs:login.wallMs};
});
await checked('New account with standard password hashing',async()=>{
 const signed=await bob.call('/api/auth/sign-up/email',{name:'Synthetic cloud isolation',email:`cloud-${randomUUID()}@example.test`,password:randomBytes(24).toString('base64url')});assert.equal(signed.status,200);return{signupWallMs:signed.wallMs};
});
const id={kind:'doc:chat',key:'cloud-'+randomUUID()};
const data={text:'a'.repeat(10*1024*1024-11)};
let revision,known;
await checked('10 MiB document save and exact export',async()=>{
 const saved=await alice.call('/api/workspace/save',{...id,data,expectedRevision:null});assert.equal(saved.status,200);revision=saved.data.revision;
 const full=await alice.call('/api/workspace/pull',{});assert.equal(full.status,200);assert.deepEqual(full.data.rows.find(v=>v.key===id.key).data,data);
 known={};for(const row of full.data.rows){known[row.kind]??={};known[row.kind][row.key]=row.hash;}
 return{saveWallMs:saved.wallMs,fullPullWallMs:full.wallMs,fullPullBytes:full.bytes};
});
await checked('No-op save performs zero business writes; unchanged pull omits bodies',async()=>{
 const save=await alice.call('/api/workspace/save',{...id,data,expectedRevision:revision});assert.equal(save.status,200);assert.equal(save.data.changed,false);assert.equal(save.data.rowsWritten,0);
 const pulled=await alice.call('/api/workspace/pull',known);assert.equal(pulled.status,200);assert(pulled.data.rows.every(v=>!Object.hasOwn(v,'data')));assert(pulled.bytes<2000);return{unchangedPullBytes:pulled.bytes};
});
await checked('Two accounts remain isolated',async()=>{
 const other=await bob.call('/api/workspace/export');assert.equal(other.status,200);assert.deepEqual(other.data.rows,[]);
 assert.equal((await bob.call('/api/workspace/delete',{...id,expectedRevision:revision,user_id:fixture.id})).status,409);
});
await checked('Concurrent save permits exactly one winner',async()=>{
 const results=await Promise.all(['first','second'].map(text=>alice.call('/api/workspace/save',{...id,data:{text},expectedRevision:revision})));
 assert.deepEqual(results.map(v=>v.status).sort(),[200,409]);
});
await checked('Signout invalidates the original credential',async()=>{
 const cookie=alice.cookie;assert.equal((await alice.call('/api/auth/sign-out',{})).status,200);assert.equal((await alice.call('/api/workspace/export',undefined,{rawCookie:cookie})).status,401);
});
await writeFile(new URL('../test-results/cloud-metrics.json',import.meta.url),JSON.stringify({at:new Date().toISOString(),environment:'Cloudflare Workers Free + SQLite Durable Objects + remote D1; synthetic data only',checks},null,2)+'\n');
