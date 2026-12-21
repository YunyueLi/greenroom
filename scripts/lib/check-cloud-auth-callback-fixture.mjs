// Only used by isolated browser acceptance, never imported by the product.
export function cloudAuthCallbackFixture(origin) {
  const state = { socialCalls: 0, sessionCalls: 0, sessionAvailable: true };
  const user = { id: 'callback-fixture-user', email: 'callback@example.test', name: '登录回跳验收' };
  return {
    state,
    respond(path, method, body = {}) {
      const headers = {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'content-type, authorization',
        'Access-Control-Expose-Headers': 'set-auth-token',
        'Cache-Control': 'no-store',
      };
      const reply = (status, data) => ({ status, headers, body: status === 204 ? '' : JSON.stringify(data) });
      if (method === 'OPTIONS') return reply(204);
      if (path === '/api/auth/sign-in/social' && method === 'POST') {
        const callback = new URL(body.callbackURL);
        if (callback.origin !== origin || !/^[a-f0-9]{64}$/.test(callback.searchParams.get('gr_auth') ?? '')) {
          throw new Error('Invalid callback in browser fixture');
        }
        state.socialCalls++;
        return reply(200, { url: callback.href });
      }
      if (path === '/api/auth/get-session' && method === 'GET') {
        state.sessionCalls++;
        if (!state.sessionAvailable) return reply(200, null);
        headers['set-auth-token'] = 'synthetic-callback-session';
        return reply(200, { user, session: { expiresAt: new Date(Date.now() + 3600_000).toISOString(), mfaVerified: true } });
      }
      if (path === '/api/auth/factors') return reply(200, { userId: user.id, factors: [] });
      if (path === '/api/workspace/manifest') return reply(200, { version: 1, rows: [] });
      return reply(404, { error: 'Unsupported isolated fixture route' });
    },
  };
}
