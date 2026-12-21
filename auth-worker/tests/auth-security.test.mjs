import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { createOTP } from '@better-auth/utils/otp';
import { base32 } from '@better-auth/utils/base32';
import { startLab,client,ORIGIN } from '../scripts/harness.mjs';

test('MFA gates existing sessions and every sensitive account operation until a real TOTP passes',async()=>{
 const lab=await startLab();
 try{
  const person=client(lab.mf), password=randomBytes(24).toString('base64url');
  let result=await person.request('/api/auth/sign-up/email',{body:{name:'Synthetic MFA',email:'mfa@example.test',password}});assert.equal(result.response.status,200);
  const before=person.cookie;
  result=await person.request('/api/auth/two-factor/enable',{body:{password}});assert.equal(result.response.status,200);
  const secret=base32.decode(new URL(result.data.totpURI).searchParams.get('secret'));
  const otp=createOTP(new TextDecoder().decode(secret));
  result=await person.request('/api/auth/two-factor/verify-totp',{body:{code:await otp.totp()}});assert.equal(result.response.status,200);
  assert.equal((await person.request('/api/workspace/identity',{method:'GET'})).response.status,200);
  assert.equal((await person.request('/api/workspace/identity',{method:'GET',rawCookie:before})).response.status,401);
  await person.request('/api/auth/sign-out',{body:{}});
  result=await person.request('/api/auth/sign-in/email',{body:{email:'mfa@example.test',password}});assert.equal(result.response.status,200);
  assert.equal((await person.request('/api/workspace/export',{method:'GET'})).response.status,403);
  for(const [path,body] of [['/api/auth/two-factor/disable',{password}],['/api/auth/update-user',{name:'attacker'}],['/api/auth/change-password',{currentPassword:password,newPassword:randomBytes(24).toString('base64url')}],['/api/auth/change-email',{newEmail:'other@example.test'}]])assert.equal((await person.request(path,{body})).response.status,403);
  result=await person.request('/api/auth/two-factor/verify-totp',{body:{code:'invalid'}});assert.notEqual(result.response.status,200);
  assert.equal((await person.request('/api/workspace/export',{method:'GET'})).response.status,403);
  result=await person.request('/api/auth/two-factor/verify-totp',{body:{code:await otp.totp()}});assert.equal(result.response.status,200);
  const identity=await person.request('/api/workspace/identity',{method:'GET'});assert.equal(identity.response.status,200);assert.equal(identity.data.aal,'aal2');
 } finally {await lab.mf.dispose();}
});

test('verified-email signup sends through intercepted mail only and blocks unverified access',async()=>{
 const sent=[];
 const lab=await startLab({overrides:{AUTH_MODE:'verified-email',APP_ORIGIN:ORIGIN,TURNSTILE_SECRET_KEY:'isolated-captcha-fixture',RESEND_API_KEY:'isolated-mail-fixture',AUTH_MAIL_FROM:'Greenroom <test@example.test>'},outboundService:async req=>{
  if(new URL(req.url).hostname==='challenges.cloudflare.com')return Response.json({success:(await req.json()).response==='synthetic-captcha',hostname:'127.0.0.1'});
  assert.equal(new URL(req.url).origin,'https://api.resend.com');sent.push(await req.json());return Response.json({id:'synthetic-message'});
 }});
 try{
  const person=client(lab.mf),password=randomBytes(24).toString('base64url');
  assert.equal((await person.request('/api/auth/sign-up/email',{body:{name:'Synthetic mail',email:'mail@example.test',password}})).response.status,403);
  const signup=await person.request('/api/auth/sign-up/email',{body:{name:'Synthetic mail',email:'mail@example.test',password,callbackURL:ORIGIN+'/callback',captchaToken:'synthetic-captcha'}});assert.equal(signup.response.status,200);assert.equal(sent.length,1);
  const rejected=await person.request('/api/auth/sign-in/email',{body:{email:'mail@example.test',password}});assert.equal(rejected.response.status,403);
  assert.equal((await person.request('/api/workspace/export',{method:'GET'})).response.status,401);
  const link=sent[0].text.match(/https?:\/\/[^\s]+/)[0];
  const verified=await lab.mf.dispatchFetch(link,{redirect:'manual'});assert.equal(verified.status,302);
  const login=await person.request('/api/auth/sign-in/email',{body:{email:'mail@example.test',password,captchaToken:'synthetic-captcha'}});assert.equal(login.response.status,200);
  const signedToken=login.response.headers.get('set-auth-token');assert(signedToken);
  const identity=await lab.mf.dispatchFetch(ORIGIN+'/api/workspace/identity',{headers:{authorization:'Bearer '+signedToken}});assert.equal(identity.status,200);
  await person.request('/api/auth/sign-out',{body:{}});
  assert.equal((await lab.mf.dispatchFetch(ORIGIN+'/api/workspace/identity',{headers:{authorization:'Bearer '+signedToken}})).status,401);
 } finally {await lab.mf.dispose();}
});
