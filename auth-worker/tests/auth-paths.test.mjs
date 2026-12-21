import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes,randomUUID } from 'node:crypto';
import { startLab,client,ORIGIN } from '../scripts/harness.mjs';
import { importAuth } from '../src/import-auth.ts';

test('imported GitHub identity returns to the original owner through the real OAuth callback',async()=>{
 const userId=randomUUID(),providerId='987654321',calls=[];
 const lab=await startLab({overrides:{GITHUB_CLIENT_ID:'synthetic-client',GITHUB_CLIENT_SECRET:'synthetic-client-secret'},outboundService:async request=>{
  const url=new URL(request.url);calls.push(url.origin+url.pathname);
  if(url.origin==='https://github.com'&&url.pathname==='/login/oauth/access_token')return Response.json({access_token:'synthetic-provider-token',token_type:'bearer',scope:'read:user user:email'});
  if(url.origin==='https://api.github.com'&&url.pathname==='/user')return Response.json({id:Number(providerId),login:'synthetic',name:'Synthetic GitHub',email:'github-existing@example.test',avatar_url:null});
  if(url.origin==='https://api.github.com'&&url.pathname==='/user/emails')return Response.json([{email:'github-existing@example.test',primary:true,verified:true}]);
  throw new Error('Unexpected synthetic OAuth request');
 }});
 try{
  await importAuth(lab.db,{format:'greenroom-auth-backup-v1',project:'bdvxwfszpwucboexfnry',users:[{id:userId,email:'github-existing@example.test',email_confirmed_at:'2026-01-01T00:00:00Z',created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z'}],identities:[{user_id:userId,provider:'github',provider_id:providerId}],mfa_factors:[]});
  const person=client(lab.mf);
  const begin=await person.request('/api/auth/sign-in/social',{body:{provider:'github',callbackURL:ORIGIN+'/app',disableRedirect:true}});assert.equal(begin.response.status,200);
  const authorize=new URL(begin.data.url);assert.equal(authorize.origin,'https://github.com');assert.equal(authorize.searchParams.get('redirect_uri'),ORIGIN+'/api/auth/callback/github');
  const callback=await lab.mf.dispatchFetch(ORIGIN+'/api/auth/callback/github?code=synthetic-code&state='+encodeURIComponent(authorize.searchParams.get('state')),{headers:{cookie:person.cookie},redirect:'manual'});
  assert.equal(callback.status,302);assert.equal(callback.headers.get('location'),ORIGIN+'/app');
  const cookie=callback.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
  const identity=await lab.mf.dispatchFetch(ORIGIN+'/api/workspace/identity',{headers:{cookie}});assert.equal(identity.status,200);assert.equal((await identity.json()).userId,userId);
  assert.equal((await lab.db.prepare('SELECT COUNT(*) AS n FROM "user"').first()).n,1);
  assert(calls.includes('https://api.github.com/user'));
 }finally{await lab.mf.dispose();}
});

test('password recovery revokes old sessions and magic links are single use without implicit signup',async()=>{
 const sent=[];
 const lab=await startLab({overrides:{AUTH_MODE:'verified-email',APP_ORIGIN:ORIGIN,TURNSTILE_SECRET_KEY:'fixture-captcha',RESEND_API_KEY:'fixture-mail',AUTH_MAIL_FROM:'Greenroom <fixture@example.test>'},outboundService:async request=>{
  const url=new URL(request.url);
  if(url.hostname==='challenges.cloudflare.com')return Response.json({success:true,hostname:'127.0.0.1'});
  assert.equal(url.origin,'https://api.resend.com');sent.push(await request.json());return Response.json({id:randomUUID()});
 }});
 try{
  const person=client(lab.mf),email='recovery@example.test',password=randomBytes(24).toString('base64url');
  await person.request('/api/auth/sign-up/email',{body:{email,password,name:'Recovery fixture',captchaToken:'fixture'}});
  const link=()=>sent.at(-1).text.match(/https?:\/\/[^\s]+/)[0];
  await lab.mf.dispatchFetch(link(),{redirect:'manual'});
  await person.request('/api/auth/sign-in/email',{body:{email,password,captchaToken:'fixture'}});
  const oldCookie=person.cookie;
  assert.equal((await person.request('/api/auth/request-password-reset',{body:{email,redirectTo:ORIGIN+'/login?gr_auth=fixture',captchaToken:'fixture'}})).response.status,200);
  const reset=await lab.mf.dispatchFetch(link(),{redirect:'manual'});assert.equal(reset.status,302);
  const resetToken=new URL(reset.headers.get('location')).searchParams.get('token');assert(resetToken);
  const nextPassword=randomBytes(24).toString('base64url');
  assert.equal((await person.request('/api/auth/reset-password',{body:{token:resetToken,newPassword:nextPassword}})).response.status,200);
  assert.equal((await person.request('/api/workspace/identity',{method:'GET',rawCookie:oldCookie})).response.status,401);
  assert.notEqual((await person.request('/api/auth/reset-password',{body:{token:resetToken,newPassword:password}})).response.status,200);
  const oldLogin=await person.request('/api/auth/sign-in/email',{body:{email,password,captchaToken:'fixture'}});assert.equal(oldLogin.response.status,401);
  assert.equal((await person.request('/api/auth/sign-in/email',{body:{email,password:nextPassword,captchaToken:'fixture'}})).response.status,200);
  await person.request('/api/auth/sign-out',{body:{}});
  const before=sent.length;
  await person.request('/api/auth/sign-in/magic-link',{body:{email:'unknown@example.test',metadata:{createUser:false},captchaToken:'fixture'}});assert.equal(sent.length,before);
  await person.request('/api/auth/sign-in/magic-link',{body:{email,metadata:{createUser:false},callbackURL:ORIGIN+'/app',captchaToken:'fixture'}});
  const magic=link();const accepted=await lab.mf.dispatchFetch(magic,{redirect:'manual'});assert.equal(accepted.status,302);assert.equal(accepted.headers.get('location'),ORIGIN+'/app');
  const replay=await lab.mf.dispatchFetch(magic,{redirect:'manual'});assert.notEqual(replay.headers.get('location'),ORIGIN+'/app');
  assert.equal((await lab.db.prepare('SELECT COUNT(*) AS n FROM "user"').first()).n,1);
 }finally{await lab.mf.dispose();}
});
