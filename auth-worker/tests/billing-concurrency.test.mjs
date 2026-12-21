import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { statements } from '../../worker/test/helpers/schema.mjs';

test('real private authentication and billing preserve one credit under 100 concurrent requests', { timeout: 60000 }, async () => {
  const origin = 'http://127.0.0.1:8791';
  const result = await build({ entryPoints: [fileURLToPath(new URL('../../worker/src/entry.js', import.meta.url))],
    bundle: true, write: false, format: 'esm', platform: 'browser', conditions: ['workerd','worker','browser'], external: ['cloudflare:*','node:*'] });
  let modelCalls = 0, forbiddenCalls = 0;
  const upstream = async request => {
    if (new URL(request.url).hostname !== 'model.test' || !request.url.endsWith('/chat/completions')) {
      forbiddenCalls++;
      throw new Error('External request blocked in isolated billing test');
    }
    modelCalls++;
    return Response.json({ id:'fixture-completion', model:'test-model', choices:[{index:0,message:{role:'assistant',content:'Synthetic complete response'},finish_reason:'stop'}],
      usage:{prompt_tokens:10,completion_tokens:5,cost:0.00001} });
  };
  const common = { modules:true, compatibilityDate:'2026-09-14', compatibilityFlags:['nodejs_compat'], outboundService:upstream };
  const mf = new Miniflare(convertV4MiniflareOptions({host:'127.0.0.1',port:0,workers:[
    {...common,name:'billing-main',script:result.outputFiles[0].text,
      d1Databases:{DB:'billing-meter',SHARE:'billing-share'},serviceBindings:{AUTH_SERVICE:{name:'billing-auth'}},
      bindings:{APP_MODE:'staging',APP_ORIGINS:origin,API_VERSION:'1',AUTH_PROVIDER:'cloudflare',AUTH_BASE_URL:origin,
        MODEL_API_BASE:'https://model.test/v1',MODEL_API_KEY:'synthetic-key',MODEL_NAME:'test-model',ADMIN_EMAILS:'admin@example.test',
        STUDENT_VERIFICATION_SECRET:randomBytes(32).toString('base64url'),TRIAL_CREDITS:'0',FREE_GRANT_NEW:'0',FREE_GRANT_MONTH:'0',INVITE_REQUIRED:'0'}},
    {...common,name:'billing-auth',scriptPath:fileURLToPath(new URL('../dist/index.js',import.meta.url)),
      d1Databases:{DB:'billing-auth-db'},durableObjects:{CLIENT_SESSIONS:{className:'ClientSession',useSQLite:true}},
      bindings:{LAB_MODE:'local-only',AUTH_MODE:'synthetic',AUTH_BASE_URL:origin,APP_ORIGIN:origin,BETTER_AUTH_SECRET:randomBytes(48).toString('base64url')}},
  ]}));
  try {
    const auth = await mf.getD1Database('DB','billing-auth');
    const meter = await mf.getD1Database('DB','billing-main');
    const share = await mf.getD1Database('SHARE','billing-main');
    for (const [db,files] of [[auth,['../schema-auth.sql','../schema-security.sql','../schema.sql','../migrations/0002_workspace_usage.sql']],[meter,['../../worker/schema.sql']],[share,['../../worker/share-schema.sql']]]) {
      for (const file of files) await db.batch(statements(await readFile(new URL(file,import.meta.url),'utf8')).map(sql=>db.prepare(sql)));
    }
    const signup = await mf.dispatchFetch(origin+'/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},
      body:JSON.stringify({name:'Billing fixture',email:'billing@example.test',password:'Synthetic-billing-password-2026!'})});
    assert.equal(signup.status,200);
    const user = (await signup.json()).user;
    const token = signup.headers.get('set-auth-token');
    assert(token);
    const headers = {Authorization:'Bearer '+token,Origin:origin,'Content-Type':'application/json'};
    await meter.prepare('INSERT INTO credit_lot(user_id,source,source_ref,granted,remaining,created_at) VALUES(?,?,?,?,?,?)')
      .bind(user.id,'test','native-billing-fixture',1,1,new Date().toISOString()).run();
    const initial = await mf.dispatchFetch(origin+'/api/credits',{headers});
    assert.equal(initial.status,200);assert.equal((await initial.json()).balance,1);
    const replies = await Promise.all(Array.from({length:100},(_,i)=>mf.dispatchFetch(origin+'/api/model',{
      method:'POST',headers:{...headers,'X-Greenroom-Operation-Id':'native-burst:'+i},
      body:JSON.stringify({messages:[{role:'user',content:'Synthetic billing concurrency probe'}],stream:false}),
    }).then(async response=>({status:response.status,body:await response.text()}))));
    assert.deepEqual(replies.filter(r=>![200,402].includes(r.status)),[]);
    assert.equal(replies.filter(r=>r.status===200).length,1);
    let state;
    const deadline=Date.now()+20000;
    do {
      state=await meter.prepare(`SELECT
        (SELECT balance FROM credit_balance WHERE user_id=?) AS balance,
        (SELECT COUNT(*) FROM credit_ledger WHERE user_id=? AND ref LIKE 'settle:%') AS settled,
        (SELECT COUNT(*) FROM credit_reservation WHERE user_id=? AND state IN ('pending','reserved')) AS pending,
        (SELECT calls FROM usage WHERE user_id=? AND endpoint='model') AS calls`).bind(user.id,user.id,user.id,user.id).first();
      if(state.calls===100 && state.settled===1 && state.pending===0)break;
      await new Promise(resolve=>setTimeout(resolve,25));
    } while(Date.now()<deadline);
    assert.deepEqual(state,{balance:0,settled:1,pending:0,calls:100});
    assert.equal(modelCalls,1);assert.equal(forbiddenCalls,0);
    const logout = await mf.dispatchFetch(origin+'/api/auth/sign-out',{method:'POST',headers,body:'{}'});
    assert.equal(logout.status,200);await logout.text();
    assert.equal((await mf.dispatchFetch(origin+'/api/credits',{headers})).status,401);
    assert.equal((await meter.prepare('SELECT balance FROM credit_balance WHERE user_id=?').bind(user.id).first()).balance,0);
  } finally { await mf.dispose(); }
});
