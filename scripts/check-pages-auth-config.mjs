import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

// Pages is the managed production product and exclusively uses Cloudflare Auth.
const PRODUCTION_CLOUD_AUTH = 'https://greenroom-api.ungetsu.net';

function validAuth(env) {
  return (env.VITE_CLOUD_AUTH_URL ?? '').replace(/\/+$/, '') === PRODUCTION_CLOUD_AUTH
    && !env.VITE_SUPABASE_URL
    && !env.VITE_SUPABASE_ANON_KEY
    && !!env.VITE_TURNSTILE_SITE_KEY?.trim();
}

if (process.argv.includes('--test')) {
  const cloudflare = { VITE_CLOUD_AUTH_URL: PRODUCTION_CLOUD_AUTH, VITE_TURNSTILE_SITE_KEY: 'turnstile_fixture' };
  assert(validAuth(cloudflare));
  assert(validAuth({ ...cloudflare, VITE_CLOUD_AUTH_URL: `${PRODUCTION_CLOUD_AUTH}/` }));
  assert(!validAuth({ ...cloudflare, VITE_CLOUD_AUTH_URL: 'https://untrusted.example' }));
  assert(!validAuth({ ...cloudflare, VITE_SUPABASE_URL: 'https://legacy.supabase.co' }));
  assert(!validAuth({ ...cloudflare, VITE_TURNSTILE_SITE_KEY: '' }));
  assert(!validAuth({ ...cloudflare, VITE_TURNSTILE_SITE_KEY: '   ' }));
  assert(!validAuth({ VITE_SUPABASE_URL: 'https://legacy.supabase.co', VITE_SUPABASE_ANON_KEY: 'legacy', VITE_TURNSTILE_SITE_KEY: 'x' }));
  console.log('Pages auth project regression checks: PASS');
} else {
  const { loadEnv } = await import('../app-v2/node_modules/vite/dist/node/index.js');
  const env = { ...loadEnv('production', fileURLToPath(new URL('../app-v2', import.meta.url)), 'VITE_'), CI: process.env.CI };
  if (!validAuth(env)) {
    console.error('Pages 构建的登录配置与生产项目不符，或缺少安全验证配置，已停止。请配置 VITE_CLOUD_AUTH_URL=https://greenroom-api.ungetsu.net 与 VITE_TURNSTILE_SITE_KEY。');
    process.exitCode = 1;
  } else console.log('Pages production auth project: PASS');
}
