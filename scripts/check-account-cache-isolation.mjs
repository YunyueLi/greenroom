#!/usr/bin/env node
// Real production modules, synthetic users, isolated storage and no network.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(new URL('../app-v2/package.json', import.meta.url));
const { build } = require('esbuild');
const code = (await build({
  stdin: { contents: `import * as auth from './src/lib/auth'; import * as owner from './src/lib/local-owner'; import * as store from './src/data/store'; import * as chat from './src/data/chat'; import * as sync from './src/lib/sync'; globalThis.h={auth,owner,store,chat,sync};`, resolveDir: root + 'app-v2' },
  bundle: true, write: false, format: 'iife', platform: 'browser',
  define: { 'import.meta.env': JSON.stringify({ VITE_CLOUD_AUTH_URL: 'https://fixture.invalid', MODE: 'test', DEV: false }), 'process.env.NODE_ENV': '"test"' },
})).outputFiles[0].text;
const session = uid => JSON.stringify({ provider: 'cloudflare', access_token: 'fixture-' + uid, user_id: uid, expires_at: Date.now() / 1000 + 3600 });
const workspace = tag => JSON.stringify({ v: 4, opportunities: [], stories: [{ id: tag, title: tag, org: 'Fixture', facts: [tag], bestFor: [], metrics: [], traps: [] }], bullets: {}, removed: {}, touched: true });
function open(data, options = {}) {
  const events = new Map(), timers = new Map(), requests = []; let timer = 0, reloads = 0;
  const emit = (name, event = {}) => { for (const fn of events.get(name) ?? []) fn(event); };
  const storage = {
    get length() { return data.size; },
    key: i => [...data.keys()][i] ?? null,
    getItem: k => data.get(k) ?? null,
    setItem(k,v) { if (options.quota && k.startsWith('gr_unclaimed')) throw Error('Quota exceeded'); data.set(k,String(v)); },
    removeItem: k => data.delete(k),
  };
  const context = { console, crypto: webcrypto, TextEncoder, TextDecoder, URL, URLSearchParams, Response, Request, Headers, AbortSignal, AbortController, Blob, atob, btoa, structuredClone, performance,
    localStorage: storage, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, navigator: { onLine: true },
    location: { origin: 'https://fixture.invalid', hostname: 'fixture.invalid', pathname: '/app', search: '', hash: '', reload() { reloads++; emit('pagehide'); } },
    document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
    addEventListener(name,fn) { if (!events.has(name)) events.set(name,new Set()); events.get(name).add(fn); }, removeEventListener(name,fn) { events.get(name)?.delete(fn); },
    setTimeout(fn) { timers.set(++timer,fn); return timer; }, clearTimeout(id) { timers.delete(id); }, setInterval() { return ++timer; }, clearInterval() {},
    fetch: async (url,init) => { assert.equal(new URL(url).origin, 'https://fixture.invalid'); requests.push(url); if(options.fetchHandler)return options.fetchHandler(url,init); throw Error('No network expected'); },
  };
  context.window = context; vm.createContext(context); vm.runInContext(code,context);
  return { h: context.h, emit, requests, reloads: () => reloads, timers() { const pending=[...timers.values()]; timers.clear(); for (const fn of pending) fn(); } };
}
const storageFor = (uid, tag = uid) => new Map([['gr_owner', JSON.stringify({ uid, hydrated: true })], ['gr_session',session(uid)], ['gr_workspace',workspace(tag)]]);
const realStories = c => c.h.store.getWorkspace().stories.filter(x => !x.sample).map(x => x.title);

for (const owner of [null, '{broken', JSON.stringify({ uid: '' })]) {
  const data=storageFor('bob','alice-private'); if(owner===null)data.delete('gr_owner');else data.set('gr_owner',owner);
  const c=open(data); c.h.auth.enforceLocalOwner(); c.h.store.flushSave();
  assert(!realStories(c).includes('alice-private'),'unowned legacy data must not be adopted by a cached session');
  assert(data.get('gr_unclaimed_cache_v1')?.includes('alice-private'),'unowned data must remain recoverable outside the active workspace');
  assert.equal(c.h.owner.getLocalOwner().uid,'bob');
}
console.log('PASS missing/corrupt owner quarantines legacy cache before cached-session startup');

{
  const data=storageFor('alice'); const stale=open(data);
  stale.h.store.setResumeText('alice-pending-private');
  const bWorkspace=workspace('bob-private'); data.set('gr_workspace',bWorkspace); data.set('gr_owner',JSON.stringify({uid:'bob'})); data.set('gr_session',session('bob'));
  stale.emit('storage',{key:'gr_owner',newValue:data.get('gr_owner')});
  assert.equal(stale.reloads(),1); assert.equal(data.get('gr_workspace'),bWorkspace,'reload pagehide must not flush the previous account');
  stale.timers(); assert.equal(data.get('gr_workspace'),bWorkspace);
  await stale.h.sync.syncNow(); assert.equal(stale.requests.length,0,'stale memory must not sync with another account session');
  assert.equal(stale.h.auth.currentAccount(),null);
  assert.equal(await stale.h.auth.freshToken(),null);
  await assert.rejects(stale.h.sync.deleteCloudData());
  assert.equal(stale.requests.length,0);
  stale.h.owner.markHydrated('alice'); assert.equal(JSON.parse(data.get('gr_owner')).uid,'bob');
  await stale.h.auth.logOut(); assert.equal(data.get('gr_workspace'),bWorkspace);
  assert.equal(JSON.parse(data.get('gr_session')).user_id,'bob');
}
console.log('PASS account switch blocks pagehide, pending timers and cloud sync from stale memory');

{
  const data=storageFor('alice'); const stale=open(data); stale.h.store.setResumeText('alice-pending-private');
  const bWorkspace=workspace('bob-private'); data.set('gr_workspace',bWorkspace); data.set('gr_owner',JSON.stringify({uid:'bob'})); data.set('gr_session',session('bob'));
  stale.emit('storage',{key:'gr_session',newValue:data.get('gr_session')});
  assert.equal(data.get('gr_workspace'),bWorkspace,'session event arriving before owner event must not wipe the new account');
  stale.emit('pageshow',{persisted:true}); assert(stale.reloads()>=1);
}
console.log('PASS reordered storage events and restored pages fail closed');

{
  const data=storageFor('alice');const c=open(data); c.h.auth.enforceLocalOwner();c.h.store.setResumeText('alice-legitimate-edit');c.emit('pagehide');
  assert(data.get('gr_workspace').includes('alice-legitimate-edit'));assert(realStories(c).includes('alice'));
  assert.equal(c.h.auth.currentAccount().userId,'alice');assert(!data.has('gr_unclaimed_cache_v1'));
}
console.log('PASS same-account startup and pending legitimate edits remain intact');

{
  const data=storageFor('bob','alice-private');data.delete('gr_owner');const c=open(data,{quota:true});
  c.h.auth.enforceLocalOwner();assert.equal(c.h.auth.currentAccount(),null);assert(data.get('gr_workspace').includes('alice-private'));assert(!data.has('gr_owner'));
  await c.h.sync.syncNow();assert.equal(c.requests.length,0,'failed quarantine must not permit upload');
}
console.log('PASS full storage preserves the old cache and refuses to upload it');

for (const kind of ['chat', 'history']) {
  const data=storageFor('bob');data.delete('gr_owner');data.delete('gr_workspace');
  if(kind==='chat')data.set('gr_chat',JSON.stringify({v:1,cur:'old',threads:[{id:'old',title:'Private',msgs:[{id:'m',role:'user',text:'alice-private-chat'}],at:'2026-09-01'}],removed:{}}));
  else data.set('gr_workspace',JSON.stringify({v:4,opportunities:[],stories:[],bullets:{},resumeVersions:[{id:'v',text:'alice-private-history',at:'2026-09-01'}]}));
  const c=open(data);c.h.auth.enforceLocalOwner();
  assert(data.get('gr_unclaimed_cache_v1')?.includes('alice-private-'));
  assert.equal(c.h.chat.getChat().threads.length,0);
  assert(!c.h.store.getWorkspace().resumeVersions?.some(v=>v.text.includes('alice-private')));
}
console.log('PASS chat-only and resume-history-only legacy data remain isolated');
{
  const data=storageFor('alice');const c=open(data);const id=c.h.chat.newThread();c.h.chat.addMsg(id,{role:'user',text:'alice-pending-chat'});
  const bob=JSON.stringify({v:1,cur:null,threads:[],removed:{}});
  data.set('gr_owner',JSON.stringify({uid:'bob'}));data.set('gr_chat',bob);
  c.emit('storage',{key:'gr_chat',newValue:bob});c.timers();c.emit('pagehide');
  assert.equal(data.get('gr_chat'),bob);
  assert(c.h.chat.getChat().threads.some(t=>t.msgs.some(m=>m.text==='alice-pending-chat')),'foreign storage event must not merge into old memory');
}
console.log('PASS pending chat saves and chat storage events cannot cross account boundaries');

{
  const data=storageFor('alice');const c=open(data);c.h.store.setResumeText('alice-delayed');
  data.set('gr_owner',JSON.stringify({uid:'bob'}));data.set('gr_session',session('bob'));
  const bob=workspace('bob-private');data.set('gr_workspace',bob);
  c.emit('storage',{key:'gr_owner',newValue:JSON.stringify({uid:'alice',hydrated:true})});
  assert.equal(c.h.owner.getLocalOwner().uid,'alice','queued old event cannot relabel old memory as Bob');
  c.h.store.flushSave();assert.equal(data.get('gr_workspace'),bob);
  const prefs=JSON.stringify({mePhoto:'bob-photo'});data.set('gr_prefs',prefs);
  c.h.owner.writeAccountCache('gr_prefs',JSON.stringify({mePhoto:'alice-delayed-photo'}));
  assert.equal(data.get('gr_prefs'),prefs,'delayed avatar completion cannot replace the new account preferences');
}
console.log('PASS queued old owner notifications, tokens, deletion and delayed preference writes stay isolated');

{
  let signingIn='alice';
  const data=storageFor('alice');
  const c=open(data,{fetchHandler:(url)=>new URL(url).pathname.endsWith('/get-session')
    ?Response.json({user:{id:signingIn,email:signingIn+'@fixture.invalid'},session:{expiresAt:new Date(Date.now()+3600000).toISOString()}},{headers:{'set-auth-token':'fixture-'+signingIn}})
    :Response.json({},{headers:{'set-auth-token':'fixture-'+signingIn}})});
  await c.h.auth.signIn('alice@fixture.invalid','synthetic-password','synthetic-captcha');
  assert(realStories(c).includes('alice'),'same user explicit login retains own data');
  await c.h.auth.refresh();assert(realStories(c).includes('alice'));
  data.set('gr_resume_studio_draft_v1:alice:master:rs-base', JSON.stringify({ text: 'alice-unsaved-resume-draft', at: new Date().toISOString(), blank: false, pending: true }));
  data.set('gr_resume_studio_draft_v1', JSON.stringify({ text: 'alice-legacy-resume-draft', at: new Date().toISOString(), blank: false }));
  signingIn='bob';await c.h.auth.signIn('bob@fixture.invalid','synthetic-password','synthetic-captcha');
  assert.equal(c.h.auth.currentAccount().userId,'bob');assert(!realStories(c).includes('alice'));
  assert.equal(data.has('gr_resume_studio_draft_v1:alice:master:rs-base'), false, 'switching account must wipe scoped resume studio drafts');
  assert.equal(data.has('gr_resume_studio_draft_v1'), false, 'switching account must wipe legacy resume studio draft');
  c.h.store.setResumeText('bob-private-resume');
  signingIn='alice';await c.h.auth.signIn('alice@fixture.invalid','synthetic-password','synthetic-captcha');
  assert.equal(c.h.auth.currentAccount().userId,'alice');
  assert(!JSON.stringify(c.h.store.getWorkspace()).includes('bob-private-resume'));
}
console.log('PASS real signIn and refresh modules preserve same-account edits and isolate Alice -> Bob -> Alice');
