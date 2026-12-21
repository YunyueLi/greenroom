#!/usr/bin/env node
// Offline checks load the production context/store modules, with synthetic conversations only.
import assert from 'node:assert/strict';
Error.stackTraceLimit = 0;
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const require = createRequire(resolve('app-v2/package.json'));
const esbuild = require('esbuild');
const storage = new Map();
const tabStorage = new Map();
globalThis.sessionStorage = { getItem:k=>tabStorage.get(k)??null, setItem:(k,v)=>tabStorage.set(k,String(v)), removeItem:k=>tabStorage.delete(k) };
globalThis.localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,String(v)), removeItem: k => storage.delete(k) };
globalThis.window = { addEventListener() {}, removeEventListener() {}, location: { search: '', hostname: 'greenroom.ungetsu.net' } };
globalThis.location = window.location;
const built = await esbuild.build({ stdin: { resolveDir: resolve('app-v2/src'), contents: `
export * from './lib/conversation-context';
export * from './lib/chat-links';
export * from './lib/linkify';
export * from './data/chat';
export * from './lib/assistant-memory';
export * from './lib/attach';
export * from './lib/account-prefs';
`, loader:'ts' }, bundle:true, format:'esm', platform:'browser', write:false, define:{'import.meta.env.DEV':'false'} });
const api = await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const at = '2026-09-16T00:00:00Z';
const make = n => ({ id:'thread-a',title:'Test',at, msgs:Array.from({length:n}, (_,i)=>({ id:`m${i}`,turnId:`turn${Math.floor(i/2)}`, role:i%2?'assistant':'user',text:i===0?'只考虑上海岗位，不接受夜班。':`synthetic message ${i}`,at:new Date(Date.parse(at)+i*1000).toISOString(),...(i%2?{state:'completed'}:{}) })) });
let requests=[];
const signal = new AbortController().signal;
const compact = async (input,digest) => { requests.push({input,digest}); return JSON.stringify({summary:'用户要求：只考虑上海岗位，不接受夜班。已比较两家公司，尚未申请。'}); };
async function prepare(thread, opts={}) { return api.prepareConversationContext(thread,'none',{signal,compact,save:async c=>{thread.context=c;},...opts}); }
const short=make(8);
assert.equal((await prepare(short)).length,8);
assert.equal(requests.length,0,'short chats have no extra model call');
const material=make(2);
const fullText='合成岗位材料。'.repeat(900)+'末尾要求：保留原有格式。';
material.msgs[0].files=[{name:'岗位材料.txt',text:fullText}];
material.msgs[1].links=[{kind:'opp',id:'opp-fixture-stable',label:'测试岗位'}];
const resumedMaterial=JSON.parse(JSON.stringify(material));
const materialHistory=await prepare(resumedMaterial);
assert.ok(materialHistory[0].content.includes(fullText),'follow-up receives complete saved attachment, including text past 4000 characters');
assert.equal(materialHistory[1].role,'assistant');
assert.equal(materialHistory[1].content,material.msgs[1].text,'assistant history contains only the authored reply, not application metadata');
assert.equal(materialHistory[2].role,'user','application context uses the existing non-assistant checkpoint envelope');
const materialReference=JSON.parse(materialHistory[2].content).conversation_checkpoint.results;
assert.equal(materialReference,'[测试岗位](https://greenroom.ungetsu.net/app/opportunity/opp-fixture-stable)','history provides a usable URL rather than the UI control object');
assert.ok(!materialHistory[2].content.includes('"kind"') && !materialHistory[2].content.includes('"label"'),'UI representation does not cross into model-visible context');
for (const [link,path] of [
  [{kind:'opp',id:'opp-a',label:'岗位',sub:'合成公司',tab:'research'},'/app/opportunity/opp-a?tab=research'],
  [{kind:'studio',id:'opp-a',label:'材料'},'/app/studio?opp=opp-a'],
  [{kind:'story',id:'story-a',label:'经历'},'/app/stories?story=story-a'],
  [{kind:'screen',id:'/app/pipeline?update=mail',label:'更新进度'},'/app/pipeline?update=mail'],
]) {
  assert.equal(api.chatLinkPath(link),path,'card navigation preserves the existing destination');
  const reference=api.chatLinkReference(link);
  assert.equal(api.findLinks(reference)[0].href,'https://greenroom.ungetsu.net'+path,'the existing prose renderer recognizes the exact result destination');
}
assert.ok(!materialHistory.some(row=>row.content.includes('本轮结果入口：')),'history no longer injects a JSON reply template for the model to imitate');
assert.deepEqual(resumedMaterial.msgs,material.msgs,'context projection never rewrites saved messages or result links');
const contextRows=api.conversationHistory(resumedMaterial.msgs,'none');
assert.equal(contextRows[1].turnId,contextRows[2].turnId,'assistant reply and its context form one compaction group');
const grouped=make(18);
for (const message of grouped.msgs.filter(row=>row.role==='assistant')) {
  message.text=message.id+'：'+'合成正文。'.repeat(3200);
  message.links=[{kind:'opp',id:`opp-${message.id}`,label:'合成岗位'}];
}
let groupedBatches=0;
await prepare(grouped,{compact:async input=>{
  groupedBatches++;
  const states=input.messages.filter(row=>row.role==='user' && row.content.startsWith('{"conversation_checkpoint":'));
  for (const message of input.messages.filter(row=>row.role==='assistant')) {
    const id=message.content.split('：',1)[0];
    const state=states.find(row=>JSON.parse(row.content).conversation_checkpoint.source_message_id===id);
    assert.ok(state,'compaction never separates a reply from its application context');
    assert.ok(input.messages.indexOf(state)>input.messages.lastIndexOf(message),'runtime state follows authored text in compaction too');
    assert.ok(JSON.parse(state.content).conversation_checkpoint.results.includes('https://greenroom.ungetsu.net/app/opportunity/'),'each grouped reply retains its usable result reference');
  }
  return '{"summary":"已保存合成岗位，尚未投递。"}';
}});
assert.ok(groupedBatches>1,'large result-bearing history exercises multiple complete-turn compaction batches');
const onlyResult=make(2);
onlyResult.msgs[1].text='';
onlyResult.msgs[1].links=[{kind:'opp',id:'opp-context-only',label:'合成岗位'}];
assert.ok((await prepare(onlyResult)).some(row=>row.role==='user' && row.content.includes('opp-context-only')),'a result-only turn remains available without inventing an assistant reply');
const contaminated=JSON.parse(JSON.stringify(material));
contaminated.msgs.push({id:'old-bad-user',role:'user',text:'入口在哪里？',at},
  {id:'old-bad-assistant',role:'assistant',state:'completed',text:'入口：[{"kind":"opp","id":"opp-fabricated-old","label":"旧错误"}]',at});
const contaminatedInput=await prepare(contaminated);
assert.equal(contaminatedInput.at(-1).role,'user','runtime reference state follows old authored replies');
assert.ok(contaminatedInput.at(-1).content.includes('https://greenroom.ungetsu.net/app/opportunity/opp-fixture-stable'),
  'even after an old leaked JSON reply, the newest model-visible reference is the actual navigable URL');
assert.ok(!contaminatedInput.at(-1).content.includes('"kind"'),'the final reference does not expose UI object fields');
api.clearFiles();
api.rememberThreadFiles(resumedMaterial);
assert.equal(api.pickFile(material.id,'岗位材料.txt').text,fullText,'cold restart restores the tool file index from the same transcript');
resumedMaterial.msgs.push({id:'new-file',role:'user',text:'使用修订版',files:[{name:'岗位材料.txt',text:'修订后的全文'}]});
api.rememberThreadFiles(resumedMaterial);
assert.equal(api.pickFile(material.id,'岗位材料.txt').text,'修订后的全文','same-name correction supersedes older attachment');
const long=make(150);
const raw=JSON.stringify(long.msgs);
let result=await prepare(long);
assert.ok(requests.length>0);
assert.equal(JSON.stringify(long.msgs),raw,'compaction never changes the transcript');
assert.ok(result[0].content.includes('上海'));
assert.equal(result[0].role,'user','compaction summaries also stay outside authored assistant replies');
assert.ok(result.length<=41);
assert.ok(result.some(m=>m.content==='synthetic message 149'));
let packedRequests=0;
await prepare(make(500),{compact:async()=>{packedRequests++;return '{"summary":"保留约定与进度"}';}});
assert.equal(packedRequests,1,'many short messages fit one compaction request; do not bill per message-count batch');
const count=requests.length;
const refreshed=JSON.parse(JSON.stringify(long));
assert.deepEqual(await prepare(refreshed),result);
assert.equal(requests.length,count,'checkpoint is reused after refresh');
const merged=api.mergeChatThreads(make(150),refreshed);
assert.equal(merged.msgs.length,150,'sync preserves more than 120 messages');
assert.deepEqual(await prepare(merged),result);
assert.equal(requests.length,count,'sync preserves a usable checkpoint');
const changed=JSON.parse(JSON.stringify(long));
let rebuilt=0;
changed.msgs[0].text='改为只考虑杭州';
await prepare(changed,{compact:async input=>{if (!rebuilt++) assert.equal(input.previous,'','changed prefix invalidates checkpoint');return JSON.stringify({summary:'用户现在只考虑杭州。'});}});
assert.ok(changed.context.summary.includes('杭州'));
const truncated={...long,msgs:long.msgs.slice(0,6)};
const reverted=await prepare(truncated);
assert.ok(!reverted.some(m=>m.content.includes('conversation_checkpoint')),'rewind cannot revive later summary');
const removal=Object.fromEntries(long.msgs.slice(6).map(m=>[m.id, '2026-09-17T00:00:00Z']));
assert.equal(api.mergeChatThreads({...truncated, context:undefined, removedMsgs:removal},long).context,undefined,'sync cannot revive a checkpoint whose covered messages were deleted');
const failed=make(70);
await assert.rejects(()=>prepare(failed,{compact:async()=>{throw new Error('offline');}}),/offline/);
assert.equal(failed.context,undefined,'failure does not install a checkpoint or lose transcript');
await assert.rejects(()=>prepare(failed,{compact:async()=>'{"summary":""}'}),/Invalid/);
const ac=new AbortController();
await assert.rejects(()=>prepare(make(70),{signal:ac.signal,compact:async()=>{ac.abort();return '{"summary":"late"}';},save:async()=>assert.fail('late save after stop')}));
const undone=make(2);
undone.msgs[1].steps=[{state:'done',undone:true,label:'保存岗位',id:'s',callId:'s',attempt:1,tool:'x',startedAt:at}];
assert.ok(api.conversationHistory(undone.msgs,'none').some(row=>row.message.role==='user' && row.message.content.includes('已撤销')));
const storeId=api.newThread();
for(let i=0;i<130;i++) api.addMsg(storeId,{role:i%2?'assistant':'user',text:`row${i}`});
assert.equal(api.getChat().threads.find(t=>t.id===storeId).msgs.length,130);
api.beginTurn({threadId:storeId,text:'继续'});
assert.equal(JSON.parse(storage.get('gr_chat')).threads.find(t=>t.id===storeId).msgs.length,132,'durable save preserves the full transcript');
const beforePeerWrite=JSON.parse(storage.get('gr_chat'));
const ownCurrent=api.getChat().cur;
beforePeerWrite.threads.push({id:'peer-thread',title:'另一个标签页',at,msgs:[]});
beforePeerWrite.cur='peer-thread';
storage.set('gr_chat',JSON.stringify(beforePeerWrite));
const restarted=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text+'\n// refreshed tab').toString('base64'));
assert.equal(restarted.getChat().cur,ownCurrent,'refresh keeps this tab on its own conversation after another tab writes');
restarted.clearChat();
assert.equal(tabStorage.size,0,'sign-out clears the tab-specific conversation selection');
assert.equal(api.readAssistantMemory(),'');
api.writeAssistantMemory('','只考虑上海');
assert.equal(api.readAssistantMemory(),'只考虑上海');
assert.throws(()=>api.writeAssistantMemory('stale','overwrite'),/changed/);
const prefs=api.takeAccountPrefs();
assert.equal(JSON.parse(prefs.keys.gr_assistant_memory).text,'只考虑上海');
api.writeAssistantMemory('只考虑上海','');
const deleted=api.takeAccountPrefs();
assert.equal(JSON.parse(deleted.keys.gr_assistant_memory).text,'','deletion is explicit sync data');
const newer=api.mergeAccountPrefs({...prefs,at:'2026-09-03T00:00:00Z'},{...deleted,at:'2026-09-02T00:00:00Z'}).prefs;
api.applyAccountPrefs(newer);
assert.equal(api.readAssistantMemory(),'','older device cannot restore deleted memory');
api.writeAssistantMemory('','简洁回答');
api.clearAccountPrefs();
assert.equal(api.readAssistantMemory(),'','account switch clears memory');
assert.throws(()=>api.writeAssistantMemory('','x'.repeat(6001)),/long/);
console.log('Conversation context: compaction, replay, source invalidation, transcript retention, stop, explicit memory and account sync passed.');
