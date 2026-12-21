import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Miniflare,convertV4MiniflareOptions } from 'miniflare';
import { getMigrations } from 'better-auth/db/migration';
import { authOptions } from '../src/auth.ts';
const API='http://127.0.0.1:8789',APP='http://127.0.0.1:5385';
const authBindings={LAB_MODE:'local-only',AUTH_BASE_URL:API,APP_ORIGIN:APP,AUTH_MODE:'synthetic',BETTER_AUTH_SECRET:randomBytes(48).toString('base64url'),LAB_ACCESS_KEY:randomBytes(48).toString('base64url'),LAB_EXPIRES_AT:'',AUTH_MAIL_FROM:'',GOOGLE_CLIENT_ID:'',GITHUB_CLIENT_ID:''};
const common={modules:true,compatibilityDate:'2026-09-14',compatibilityFlags:['nodejs_compat'],outboundService:()=>{throw new Error('Real upstream disabled in local product acceptance');}};
const mf=new Miniflare(convertV4MiniflareOptions({host:'127.0.0.1',port:8789,workers:[
 {...common,name:'greenroom-product-preview',scriptPath:fileURLToPath(new URL('../dist/product-worker/index.js',import.meta.url)),d1Databases:{DB:'local-meter',SHARE:'local-share'},serviceBindings:{AUTH_SERVICE:{name:'greenroom-auth-preview'}},bindings:{APP_MODE:'staging',APP_ORIGINS:APP,API_VERSION:'1',AUTH_PROVIDER:'cloudflare',AUTH_BASE_URL:API,MODEL_API_BASE:'https://model.invalid/v1',MODEL_API_KEY:'synthetic-no-upstream',MODEL_NAME:'synthetic',ADMIN_EMAILS:'admin@example.test',STUDENT_VERIFICATION_SECRET:randomBytes(32).toString('base64url'),TRIAL_CREDITS:'0',FREE_GRANT_NEW:'0',FREE_GRANT_MONTH:'0',INVITE_REQUIRED:'0'}},
 {...common,name:'greenroom-auth-preview',scriptPath:fileURLToPath(new URL('../dist/index.js',import.meta.url)),d1Databases:{DB:'local-workspace'},durableObjects:{CLIENT_SESSIONS:{className:'ClientSession',useSQLite:true}},bindings:authBindings},
]}));
function statements(sql){const out=[];let buf='',trigger=false;for(const line of sql.split('\n').map(l=>l.replace(/--.*$/,''))){if(!buf.trim()&&/^\s*CREATE\s+TRIGGER\b/i.test(line))trigger=true;buf+=line+'\n';if(trigger){if(/^\s*END\s*;\s*$/i.test(line)){out.push(buf.trim().replace(/;\s*$/,''));buf='';trigger=false;}continue;}let i;while((i=buf.indexOf(';'))>=0){const s=buf.slice(0,i).trim();if(s)out.push(s);buf=buf.slice(i+1);}}if(buf.trim())out.push(buf.trim());return out;}
try{
 const db=await mf.getD1Database('DB','greenroom-auth-preview');
 const meter=await mf.getD1Database('DB','greenroom-product-preview');
 const share=await mf.getD1Database('SHARE','greenroom-product-preview');
 for(const [target,file]of[[db,'../schema.sql'],[db,'../migrations/0002_workspace_usage.sql'],[meter,'../../worker/schema.sql'],[share,'../../worker/share-schema.sql']]){
  for(const sql of statements(await readFile(new URL(file,import.meta.url),'utf8')))await target.prepare(sql).run();
 }
 const migration=await getMigrations(authOptions({...authBindings,DB:db}));await migration.runMigrations();
 for(const sql of statements(await readFile(new URL('../schema-security.sql',import.meta.url),'utf8')))await db.prepare(sql).run();
 for(const [email,name]of[['cf-preview-a@example.test','迁移验收甲'],['cf-preview-b@example.test','迁移验收乙']]){
  const response=await mf.dispatchFetch(API+'/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:APP},body:JSON.stringify({email,name,password:'Local-Migration-Only-2026!'})});
  if(!response.ok)throw new Error('Synthetic account setup failed: '+response.status);
  const data=await response.json();
  await meter.prepare('INSERT INTO credit_lot(user_id,source,source_ref,granted,remaining,created_at) VALUES(?,?,?,?,?,?)').bind(data.user.id,'test','preview:'+data.user.id,12345,12345,new Date().toISOString()).run();
 }
 console.log(JSON.stringify({ready:true,api:API,app:APP,syntheticAccounts:2,externalRequests:'blocked'}));
 for(const signal of ['SIGTERM','SIGINT'])process.on(signal,async()=>{await mf.dispose();process.exit(0);});
 await new Promise(()=>{});
}catch(error){await mf.dispose();throw error;}
