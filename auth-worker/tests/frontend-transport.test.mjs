import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { client,startLab,ORIGIN } from '../scripts/harness.mjs';

async function frontendModule(path){const result=await build({entryPoints:[fileURLToPath(new URL('../../app-v2/src/lib/'+path,import.meta.url))],bundle:true,write:false,platform:'node',format:'esm'});return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));}
test('real frontend transport uses signed sessions, scoped revisions and unchanged-body suppression',async()=>{
 const [{CloudWorkspace},{fetchCloudSession}]=await Promise.all([frontendModule('cloud-workspace.ts'),frontendModule('cloud-auth.ts')]);
 const lab=await startLab();const original=globalThis.fetch;let bodies=0;const paths=[];
 try{
  const user=client(lab.mf);const signup=await user.request('/api/auth/sign-up/email',{body:{name:'Transport fixture',email:'transport@example.test',password:'transport-test-password'}});assert.equal(signup.response.status,200);
  const token=signup.response.headers.get('set-auth-token');assert(token);
  globalThis.fetch=(url,options={})=>{
   if(!String(url).startsWith(ORIGIN))return original(url,options);
   paths.push(new URL(url).pathname.split('/').at(-1));
   if(String(url).endsWith('/read'))bodies++;
   return lab.mf.dispatchFetch(url,{...options,headers:{...options.headers,origin:ORIGIN}});
  };
  const session=await fetchCloudSession(ORIGIN,token);assert.equal(session.user_id,signup.data.user.id);assert.equal(session.provider,'cloudflare');
  const config={url:ORIGIN,token:session.access_token,owner:session.user_id};
  const a=new CloudWorkspace(),b=new CloudWorkspace();const id={kind:'profile',key:''};
  await a.pull(config,{});const saved=await a.save(config,id,{z:2,a:1});assert.equal(saved.changed,true);
  const first=await a.pull(config,{});assert.deepEqual(first.rows[0].data,{a:1,z:2});assert.equal(bodies,1);
  const known={profile:{'':first.rows[0].hash}};const unchanged=await a.pull(config,known);assert.equal(bodies,1);assert(!Object.hasOwn(unchanged.rows[0],'data'));
  assert.equal((await a.save(config,id,{a:1,z:2})).changed,false);
  await b.pull(config,{});await a.save(config,id,{value:'first writer'});
  await assert.rejects(()=>b.save(config,id,{value:'stale writer'}),/云端内容已更新/);
  for(let i=0;i<5;i++)await a.save(config,{kind:'doc:chat',key:'cold-'+i},{text:'cold fixture '+i});
  paths.length=0;
  const cold=await new CloudWorkspace().pull(config,{});
  assert.equal(cold.rows.length,6);assert(cold.rows.every(row=>Object.hasOwn(row,'data')));
  assert.deepEqual(paths,['manifest','pull'],'real client and worker use the atomic cold-start contract');
  await user.request('/api/auth/sign-out',{body:{}});
  assert.equal(await fetchCloudSession(ORIGIN,token),null);
  await assert.rejects(()=>a.pull(config,{}),/登录状态已失效/);
 }finally{globalThis.fetch=original;await lab.mf.dispose();}
});


test('auth transport preserves actionable errors and distinguishes malformed service responses from network failures', async () => {
 const { cloudAuthCall, CloudAuthError } = await frontendModule('cloud-auth.ts');
 const original = globalThis.fetch;
 try {
  for (const [status, body, code] of [[400, JSON.stringify({ code: 'INVALID_PASSWORD', message: 'Invalid password' }), 'INVALID_PASSWORD'], [429, 'Too many requests', ''], [503, '<h1>Unavailable</h1>', '']]) {
   globalThis.fetch = async () => new Response(body, { status });
   await assert.rejects(() => cloudAuthCall(ORIGIN, 'two-factor/enable', {}), error => error instanceof CloudAuthError && error.status === status && error.code === code);
  }
  globalThis.fetch = async () => new Response('<h1>Invalid response</h1>', { status: 200 });
  for (const path of ['factors', 'get-session']) await assert.rejects(() => cloudAuthCall(ORIGIN, path), error => error instanceof CloudAuthError && error.status === 502);
  globalThis.fetch = async () => Response.json(null);
  assert.deepEqual((await cloudAuthCall(ORIGIN, 'get-session')).data, {});
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(() => cloudAuthCall(ORIGIN, 'factors'), TypeError);
 } finally { globalThis.fetch = original; }
});
