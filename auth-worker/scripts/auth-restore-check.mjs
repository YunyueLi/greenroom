import { readFile,writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { authImportPlan,importAuth } from '../src/import-auth.ts';
import { startLab } from './harness.mjs';
const backup=JSON.parse(await readFile(process.argv[2],'utf8'));
const plan=authImportPlan(backup);
const lab=await startLab();
try {
 const result=await importAuth(lab.db,backup);
 const restored=await lab.db.prepare('SELECT u.id,u.email,u.emailVerified,u.disabled,a.accountId,a.providerId,a.password FROM "user" u JOIN "account" a ON a.userId=u.id').all();
 for(const user of plan){
  const accounts=restored.results.filter(r=>r.id===user.id);assert(accounts.length);
  assert(accounts.every(r=>r.email===user.email && r.emailVerified===Number(user.emailVerified) && r.disabled===Number(user.disabled)));
  if(user.password)assert.equal(accounts.find(r=>r.providerId==='credential')?.password,user.password);
  for(const provider of user.providers)assert.equal(accounts.find(r=>r.providerId===provider.providerId)?.accountId,provider.accountId);
 }
 assert.equal((await lab.db.prepare('SELECT COUNT(*) as n FROM "session"').first()).n,0);
 console.log(JSON.stringify({pass:true,...result,originalIdsAndPasswordHashesPreserved:true,activeSessionsImported:0}));
 await writeFile(new URL('../test-results/auth-restore.json',import.meta.url),JSON.stringify({at:new Date().toISOString(),pass:true,...result,originalIdsAndPasswordHashesPreserved:true,activeSessionsImported:0},null,2)+'\n');
}finally{await lab.mf.dispose();}
