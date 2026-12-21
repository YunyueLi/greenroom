import {env} from 'cloudflare:test';
import {describe,it,expect} from 'vitest';
import worker from '../../src/index.js';
import {signToken} from '../helpers/auth.js';
import {publicPageUrl,publicAddress,publicHostChecker} from '../../src/page-reader.js';
const call = (headers, url, overrides = {}) => worker.fetch(new Request('https://greenroom-api.ungetsu.net/api/page-read', {
  method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify({url}),
}), {...env,...overrides}, {waitUntil(){}});
describe('统一网页读取边界',()=>{
  it('保留 query 与 hash，拒绝凭据、内网和危险协议',()=>{
    const url='https://careers.example.org/job?positionId=123456#/detail/789';
    expect(publicPageUrl(url)).toBe(url);
    for(const value of ['http://127.0.0.1','http://2130706433','http://[::1]','http://localhost','http://x.local','https://u:p@example.org','file:///etc/passwd','https://example.org:8787']) expect(publicPageUrl(value)).toBeNull();
    for(const value of ['127.0.0.1','10.0.0.1','172.16.1.1','169.254.169.254','192.168.1.1','100.64.0.1','::1','fd00::1','::ffff:127.0.0.1','2001:db8::1']) expect(publicAddress(value)).toBe(false);
    expect(publicAddress('1.1.1.1')).toBe(true);
    expect(publicAddress('2606:4700:4700::1111')).toBe(true);
  });
  it('DNS 混入内网地址或解析失败时拒绝访问',async()=>{
    const check=publicHostChecker(async()=>Response.json({Answer:[{type:1,data:'1.1.1.1'},{type:1,data:'127.0.0.1'}]}));
    expect(await check('https://jobs.example.org/path')).toBe(false);
    expect(await publicHostChecker(async()=>{throw Error('offline')})('https://jobs.example.org')).toBe(false);
  });
  it('没有账号时不启动付费浏览器',async()=>{
    expect((await call({},'https://example.org/job')).status).toBe(401);
  });
  it('先校验地址，再消耗读取次数',async()=>{
    let calls=0;
    const response=await call({Authorization:`Bearer ${await signToken()}`},'http://127.0.0.1',{PAGE_READ_RATE_LIMITER:{limit(){calls++;return {success:true}}}});
    expect(response.status).toBe(400);expect(calls).toBe(0);
  });
  it('限流或缺少配置时不启动浏览器',async()=>{
    const headers={Authorization:`Bearer ${await signToken()}`};
    expect((await call(headers,'https://example.org',{PAGE_READ_RATE_LIMITER:undefined})).status).toBe(503);
    expect((await call(headers,'https://example.org',{PAGE_READ_RATE_LIMITER:{limit:async()=>({success:false})}})).status).toBe(429);
  });
  it('渲染成功和失败均只调用一次读取，失败不伪造正文',async()=>{
    const headers={Authorization:`Bearer ${await signToken()}`};
    const url='https://jobs.example.org/position?positionId=123#detail';
    let calls=0;
    const overrides={PAGE_READ_RATE_LIMITER:{limit:async()=>({success:true})},renderJobPage:async(_binding,input)=>{calls++;expect(input).toBe(url);return {text:'完整招聘原文',title:'岗位',finalUrl:url}}};
    const success=await call(headers,url,overrides);
    expect(success.status).toBe(200);expect((await success.json()).text).toBe('完整招聘原文');expect(calls).toBe(1);
    const failed=await call(headers,url,{...overrides,renderJobPage:async()=>{calls++;throw Error('page-content-timeout')}});
    expect(failed.status).toBe(422);expect(await failed.json()).toEqual({error:'page-unreadable'});expect(calls).toBe(2);
  });

});
