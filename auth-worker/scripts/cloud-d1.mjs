import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
export const ACCOUNT='d84554e501690d4644c0e65264d449ea';
export async function cloudflareApi(path,options={}) {
  const config=await readFile(join(homedir(),'Library/Preferences/.wrangler/config/default.toml'),'utf8');
  const token=/^oauth_token\s*=\s*"([^"]+)"/m.exec(config)?.[1];
  if(!token)throw new Error('Cloudflare login required');
  const response=await fetch('https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+path,{
    ...options,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...options.headers},signal:AbortSignal.timeout(60_000),
  });
  const data=await response.json();
  // Error output can echo bound private records: only expose status/error codes.
  if(!response.ok||!data.success)throw new Error('Cloudflare operation failed: HTTP '+response.status+' codes '+(data.errors||[]).map(e=>e.code).join(','));
  return data.result;
}
export function remoteD1(databaseId) {
  if(!/^[a-f0-9-]{36}$/.test(databaseId))throw new Error('Invalid database ID');
  const query=async statements=>{
    const results=await cloudflareApi('/d1/database/'+databaseId+'/query',{method:'POST',body:JSON.stringify({batch:statements})});
    if(!Array.isArray(results)||results.length!==statements.length||results.some(result=>!result.success))throw new Error('D1 batch incomplete');
    return results;
  };
  const prepare=sql=>{
    const statement={sql,params:[]};
    return {
      statement,
      bind(...params){return {...this,statement:{sql,params}};},
      async all(){return (await query([this.statement]))[0];},
      async run(){return this.all();},
      async first(column){const row=(await this.all()).results[0]??null;return column?row?.[column]??null:row;},
    };
  };
  return {prepare,batch:statements=>query(statements.map(statement=>statement.statement))};
}
