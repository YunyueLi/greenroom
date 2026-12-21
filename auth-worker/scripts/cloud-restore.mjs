import assert from 'node:assert/strict';
import { statements } from '../../worker/test/helpers/schema.mjs';
import { createHash } from 'node:crypto';
import { readFile,writeFile,stat } from 'node:fs/promises';
import { resolve,join } from 'node:path';
import { cloudflareApi,remoteD1 } from './cloud-d1.mjs';
import { importAuth,authImportPlan } from '../src/import-auth.ts';
import { putRecord,readRecord,manifestRecords,canonicalJson } from '../src/store.ts';

const privateDir=resolve(process.argv[2]||'');
if(!process.argv[2]||process.argv.length!==3)throw new Error('Usage: node scripts/cloud-restore.mjs /private/backup/directory');
const hash=value=>createHash('sha256').update(value).digest('hex');
for(const file of ['business-snapshot.json','auth-snapshot.json'])assert.equal((await stat(join(privateDir,file))).mode&0o077,0,'Private backup permissions required');
const businessBytes=await readFile(join(privateDir,'business-snapshot.json'));
const authBytes=await readFile(join(privateDir,'auth-snapshot.json'));
const backup=JSON.parse(businessBytes),auth=JSON.parse(authBytes);
const meta=JSON.parse(await readFile(join(privateDir,'manifest.json'),'utf8'));
assert.equal(hash(businessBytes),meta.sha256,'Business backup hash mismatch');
assert.equal(hash(authBytes),'4d6b89aa9c8c7d2aadfebb8dfcba9f3a5c5564a0476dcb731d715f875ba407e3','Auth backup hash mismatch');
const plan=authImportPlan(auth),owners=new Set(plan.map(user=>user.id));
const rows=[...backup.tables.gr_profile.map(r=>({user_id:r.user_id,kind:'profile',key:'',updated_at:r.updated_at,data:r.data})),...backup.tables.gr_jobs.map(r=>({user_id:r.user_id,kind:'job',key:r.slug,updated_at:r.updated_at,data:r.data})),...backup.tables.gr_docs.map(r=>({user_id:r.user_id,kind:'doc:'+r.kind,key:r.key,updated_at:r.updated_at,data:r.data}))];
assert.equal(new Set(rows.map(r=>JSON.stringify([r.user_id,r.kind,r.key]))).size,rows.length);
assert(rows.every(row=>owners.has(row.user_id)));
const databases=await cloudflareApi('/d1/database');
// Never import into the live meter/share databases or the synthetic lab.
let target=databases.find(db=>db.name==='greenroom-workspace');
if(!target){target=await cloudflareApi('/d1/database',{method:'POST',body:JSON.stringify({name:'greenroom-workspace',primary_location_hint:'apac'})});console.log(JSON.stringify({createdDatabase:target.name,id:target.uuid}));}
const db=remoteD1(target.uuid);
const existing=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('user','workspace_record')").all();
if(existing.results.length){for(const {name}of existing.results)assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM "'+name+'"').first()).n,0,'Destination already contains records; inspect before continuing');}
for(const file of ['schema.sql','schema-auth.sql','schema-security.sql','migrations/0002_workspace_usage.sql']){
 const sql=await readFile(new URL('../'+file,import.meta.url),'utf8');
 for(const statement of statements(sql))await db.prepare(statement).run();
}
await db.prepare('CREATE TABLE IF NOT EXISTS migration_atomic_probe(id INTEGER PRIMARY KEY)').run();
await assert.rejects(()=>db.batch([db.prepare('INSERT INTO migration_atomic_probe VALUES(1)'),db.prepare('INSERT INTO migration_atomic_probe VALUES(1)')]));
assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM migration_atomic_probe').first()).n,0,'REST batch must roll back all statements');
console.log(JSON.stringify({atomicRollbackVerified:true}));
const authResult=await importAuth(db,auth);
console.log(JSON.stringify({authImported:authResult}));
let imported=0;
for(const row of rows){await putRecord(db,row.user_id,row,row.data,null,row.updated_at);if(++imported%25===0)console.log(JSON.stringify({businessRecordsImported:imported,total:rows.length}));}
const restored=[];
for(const user_id of owners){for(const head of(await manifestRecords(db,user_id)).rows){const row=await readRecord(db,user_id,head,head.revision);restored.push({user_id,kind:row.kind,key:row.key,updated_at:row.updated_at,data:row.data});}}
const fingerprint=values=>hash(JSON.stringify(values.map(value=>canonicalJson(value)).sort()));
assert.equal(restored.length,rows.length);assert.equal(fingerprint(restored),fingerprint(rows));
const accounts=await db.prepare('SELECT u.id,u.email,u.emailVerified,u.disabled,a.accountId,a.providerId,a.password FROM "user" u JOIN "account" a ON a.userId=u.id').all();
for(const user of plan){const found=accounts.results.filter(r=>r.id===user.id);assert(found.length);assert(found.every(r=>r.email===user.email&&r.emailVerified===Number(user.emailVerified)&&r.disabled===Number(user.disabled)));if(user.password)assert.equal(found.find(r=>r.providerId==='credential')?.password,user.password);for(const provider of user.providers)assert.equal(found.find(r=>r.providerId===provider.providerId)?.accountId,provider.accountId);}
assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM "session"').first()).n,0);
const report={at:new Date().toISOString(),databaseName:target.name,databaseId:target.uuid,...authResult,businessRecords:rows.length,businessChecksum:fingerprint(rows),exactContentVerified:true,passwordsAndProviderIdsPreserved:true,oldSessionsImported:0,publiclyAccessible:false,productionCutover:false};
await writeFile(new URL('../test-results/cloud-restore.json',import.meta.url),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
