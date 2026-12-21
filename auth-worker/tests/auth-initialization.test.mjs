import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createAuth} from '../src/auth.ts';
import {startLab} from '../scripts/harness.mjs';

test('reuse adapter schema validation, but query sessions for every request',async()=>{
 const lab=await startLab();
 try{
  const queries=[];
  const db=new Proxy(lab.db,{get(target,property){if(property==='prepare')return(sql)=>{queries.push(sql);return target.prepare(sql)};const value=target[property];return typeof value==='function'?value.bind(target):value;}});
  const env={...lab.bindings,DB:db};
  const auth=createAuth(env);
  const registered=await auth.api.signUpEmail({body:{name:'Fixture',email:'fixture@example.test',password:'fixture-password-123456'},asResponse:true});
  assert.equal(registered.status,200);
  const cookie=registered.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
  const headers=new Headers({cookie});
  const identity=await auth.api.getSession({headers});assert(identity?.user.id);
  const schemaCount=()=>queries.filter(sql=>/sqlite_master|pragma_table_info/i.test(sql)).length;
  const first=schemaCount();assert(first>0,'real schema validation should run');
  for(let i=0;i<5;i++){
   assert.equal(createAuth(env),auth);
   assert.equal((await createAuth(env).api.getSession({headers})).user.id,identity.user.id);
  }
  assert.equal(schemaCount(),first,'warm requests must not introspect every table again');
  assert(queries.filter(sql=>/from \"session\"/i.test(sql)).length>=6,'session must still be read for every request');
  await lab.db.prepare('UPDATE user SET disabled=1 WHERE id=?').bind(identity.user.id).run();
  assert.equal((await auth.api.getSession({headers})).user.disabled,true,'account changes are not cached');
  const repeatedSchemaQueries=schemaCount()-first;
  const other=createAuth({...env});assert.notEqual(other,auth,'different configuration has a different adapter');
  await other.api.getSession({headers});
  console.log(JSON.stringify({scenario:'six requests with one environment',schemaQueries:first,repeatedSchemaQueries}));
 }finally{await lab.mf.dispose()}
});
