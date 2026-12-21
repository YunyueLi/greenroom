import assert from 'node:assert/strict';
import {test} from 'node:test';
import {startLab} from '../scripts/harness.mjs';
import {putRecord,readRecord,manifestRecords,exportRecords,MAX_DOCUMENT_BYTES,MAX_ACCOUNT_BYTES} from '../src/store.ts';

test('paged reads restore a workspace larger than the old whole-snapshot limit',async()=>{
 const lab=await startLab({withAuth:false});
 try{
  const data={text:'x'.repeat(MAX_DOCUMENT_BYTES-11)};
  for(let i=0;i<3;i++)await putRecord(lab.db,'synthetic-page-owner',{kind:'doc:chat',key:String(i)},data,null);
  const manifest=await manifestRecords(lab.db,'synthetic-page-owner');assert.equal(manifest.rows.length,3);assert(manifest.rows.every(r=>!Object.hasOwn(r,'data')));
  for(const head of manifest.rows)assert.deepEqual((await readRecord(lab.db,'synthetic-page-owner',head,head.revision)).data,data);
  const exported=await new Response(await exportRecords(lab.db,'synthetic-page-owner')).json();
  assert.equal(exported.rows.length,3);assert(exported.rows.every(row=>row.data.text.length===data.text.length));
  const head=manifest.rows[0];await putRecord(lab.db,'synthetic-page-owner',head,{text:'new revision'},head.revision);
  await assert.rejects(()=>readRecord(lab.db,'synthetic-page-owner',head,head.revision),e=>e.status===409);
  await assert.rejects(()=>readRecord(lab.db,'other-owner',head,head.revision),e=>e.status===409);
 }finally{await lab.mf.dispose();}
});
test('storage ceiling rejects growth atomically and preserves exportable existing data',async()=>{
 const lab=await startLab({withAuth:false});
 try{
  const id={kind:'profile',key:''},data={saved:true};const saved=await putRecord(lab.db,'capacity-owner',id,data,null);
  // Metadata-only reservation models an almost-full account without allocating
  // 64 MiB of unrelated fixture bodies. The target document remains real.
  await lab.db.prepare('INSERT INTO workspace_record VALUES(?,?,?,?,?,?,?)').bind('capacity-owner','job','reserved','reservation','hash',null,MAX_ACCOUNT_BYTES-20).run();
  await assert.rejects(()=>putRecord(lab.db,'capacity-owner',id,{text:'g'.repeat(100)},saved.revision),e=>e.status===413);
  assert.deepEqual((await readRecord(lab.db,'capacity-owner',id,saved.revision)).data,data);
  assert.equal((await putRecord(lab.db,'capacity-owner',id,data,saved.revision)).changed,false);
 }finally{await lab.mf.dispose();}
});
