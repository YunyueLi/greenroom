import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {statements} from '../../worker/test/helpers/schema.mjs';
import {startLab} from '../scripts/harness.mjs';
import {putRecord,pullRecords,deleteRecord} from '../src/store.ts';

function metered(db){
 const usage={reads:0,writes:0},raw=new WeakMap();
 const add=r=>{usage.reads+=r.meta?.rows_read??0;usage.writes+=r.meta?.rows_written??0;return r;};
 const wrap=statement=>{
  const proxy=new Proxy(statement,{get(target,property){
   if(property==='bind')return(...args)=>wrap(target.bind(...args));
   if(property==='first')return async()=>{const r=add(await target.all());return r.results[0]??null;};
   if(property==='all'||property==='run')return async()=>add(await target[property]());
   const value=target[property];return typeof value==='function'?value.bind(target):value;
  }});raw.set(proxy,statement);return proxy;
 };
 return {usage,db:{prepare:sql=>wrap(db.prepare(sql)),batch:async batch=>(await db.batch(batch.map(statement=>raw.get(statement)??statement))).map(add)}};
}
async function assertCounters(db){
 const rows=(await db.prepare('SELECT user_id,SUM(size_bytes) AS bytes,COUNT(*) AS records FROM workspace_record GROUP BY user_id').all()).results;
 const total=rows.reduce((a,r)=>({bytes:a.bytes+r.bytes,records:a.records+r.records}),{bytes:0,records:0});
 const global=await db.prepare("SELECT bytes,records FROM workspace_usage WHERE scope='global' AND owner=''").first();assert.deepEqual(global,total);
 for(const row of rows)assert.deepEqual(await db.prepare("SELECT bytes,records FROM workspace_usage WHERE scope='account' AND owner=?").bind(row.user_id).first(),{bytes:row.bytes,records:row.records});
}
test('delta lookup and capacity enforcement have bounded row costs',async()=>{
 const lab=await startLab({withAuth:false});
 try{
  for(let i=0;i<77;i++)await putRecord(lab.db,'fixture',{kind:'doc:chat',key:String(i)},{text:'fixture '+i},null);
  const first=await pullRecords(lab.db,'fixture',{}),known={'doc:chat':Object.fromEntries(first.rows.map(r=>[r.key,r.hash]))};
  const warm=await pullRecords(lab.db,'fixture',known);
  assert(warm.rows.every(r=>!Object.hasOwn(r,'data')));assert.equal(warm.usage.rowsWritten,0);
  assert(warm.usage.rowsRead<=77*5+10,`linear delta scan: ${warm.usage.rowsRead}`);
  const record=first.rows[0],same=metered(lab.db);
  await putRecord(same.db,'fixture',record,record.data,record.revision);
  assert.equal(same.usage.writes,0,'no-op save must not write counters or content');
  const updated=metered(lab.db);
  let saved=await putRecord(updated.db,'fixture',record,{text:'new and larger body'},record.revision);
  const before={...updated.usage};
  // Unrelated accounts increase total database rows; the target write should
  // still perform indexed counter lookups rather than a global content scan.
  for(let i=0;i<500;i++)await lab.db.prepare('INSERT INTO workspace_record VALUES(?,?,?,?,?,?,?)').bind('other-'+i,'job','one','revision','hash',null,100).run();
  const after=metered(lab.db);
  saved=await putRecord(after.db,'fixture',record,{text:'next slightly larger body'},saved.revision);
  assert(after.usage.reads<=before.reads+5,JSON.stringify({before,after:after.usage}));
  assert(after.usage.reads<40,'capacity checks must not scan unrelated accounts');
  await assertCounters(lab.db);
  await deleteRecord(lab.db,'fixture',record,saved.revision);
  await assertCounters(lab.db);
  console.log(JSON.stringify({scenario:'77-record workspace and 500 other accounts',cold:first.usage,warm:warm.usage,saveBeforeOtherAccounts:before,saveAfterOtherAccounts:after.usage}));
 }finally{await lab.mf.dispose()}
});
test('counter migration backfills idempotently and chunk failures roll it back',async()=>{
 const lab=await startLab({withAuth:false});
 try{
  for(const trigger of ['insert','delete','resize'])await lab.db.prepare('DROP TRIGGER workspace_usage_'+trigger).run();
  await lab.db.prepare('DROP TABLE workspace_usage').run();
  await lab.db.prepare('INSERT INTO workspace_record VALUES(?,?,?,?,?,?,?)').bind('existing','job','old','revision','hash',null,91).run();
  const migration=statements(await readFile(new URL('../migrations/0002_workspace_usage.sql',import.meta.url),'utf8'));
  for(let i=0;i<2;i++)await lab.db.batch(migration.map(sql=>lab.db.prepare(sql)));
  await assertCounters(lab.db);
  await lab.db.prepare("CREATE TRIGGER fail_fixture BEFORE INSERT ON workspace_chunk WHEN NEW.key='fail' BEGIN SELECT RAISE(ABORT,'fixture rollback'); END").run();
  const before=await lab.db.prepare("SELECT bytes,records FROM workspace_usage WHERE scope='global' AND owner=''").first();
  await assert.rejects(()=>putRecord(lab.db,'existing',{kind:'job',key:'fail'},{text:'rollback'},null));
  assert.deepEqual(await lab.db.prepare("SELECT bytes,records FROM workspace_usage WHERE scope='global' AND owner=''").first(),before);
  await assertCounters(lab.db);
 }finally{await lab.mf.dispose()}
});
