import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createOTP } from '@better-auth/utils/otp';
import { base32 } from '@better-auth/utils/base32';
import { startLab, client, ORIGIN } from '../scripts/harness.mjs';

for (const passwordless of [false, true]) test(`MFA settings follow the real account password policy (${passwordless ? 'OAuth' : 'password'})`, async () => {
  const lab = await startLab();
  try {
    const person = client(lab.mf), password = 'Synthetic-MFA-password-2026!';
    const signup = await person.request('/api/auth/sign-up/email', { body: { name: 'MFA settings fixture', email: 'mfa-settings@example.test', password } });
    assert.equal(signup.response.status, 200);
    const userId = signup.data.user.id;
    if (passwordless) await lab.db.prepare('UPDATE "account" SET providerId=?,password=NULL WHERE userId=?').bind('github', userId).run();
    const settings = await person.request('/api/auth/factors', { method: 'GET' });
    assert.deepEqual(settings.data, { userId, passwordRequired: !passwordless, factors: [] });
    assert.equal((await client(lab.mf).request('/api/auth/factors', { method: 'GET' })).response.status, 401);
    if (!passwordless) for (const supplied of [undefined, 'incorrect']) {
      const failed = await person.request('/api/auth/two-factor/enable', { body: supplied ? { password: supplied } : {} });
      assert.equal(failed.response.status, 400);
      assert.equal(failed.data.code, 'INVALID_PASSWORD');
      assert.deepEqual((await person.request('/api/auth/factors', { method: 'GET' })).data.factors, []);
    }
    const credentials = passwordless ? {} : { password };
    // Start, cancel, and start again using the same contract as the settings UI.
    assert.equal((await person.request('/api/auth/two-factor/enable', { body: credentials })).response.status, 200);
    assert.equal((await person.request('/api/auth/two-factor/disable', { body: credentials })).response.status, 200);
    assert.deepEqual((await person.request('/api/auth/factors', { method: 'GET' })).data.factors, []);
    const enrollment = await person.request('/api/auth/two-factor/enable', { body: credentials });
    assert.equal(enrollment.response.status, 200);
    assert.equal((await person.request('/api/auth/factors', { method: 'GET' })).data.factors[0].status, 'unverified');
    const otp = createOTP(new TextDecoder().decode(base32.decode(new URL(enrollment.data.totpURI).searchParams.get('secret'))));
    const invalid = await person.request('/api/auth/two-factor/verify-totp', { body: { code: 'invalid' } });
    assert.equal(invalid.data.code, 'INVALID_CODE');
    assert.equal((await person.request('/api/auth/two-factor/verify-totp', { body: { code: await otp.totp() } })).response.status, 200);
    assert.equal((await person.request('/api/auth/factors', { method: 'GET' })).data.factors[0].status, 'verified');
    assert.equal((await person.request('/api/auth/two-factor/enable', { body: credentials })).data.code, 'TOTP_ALREADY_ENABLED');
    if (!passwordless) {
      const failed = await person.request('/api/auth/two-factor/disable', { body: { password: 'incorrect' } });
      assert.equal(failed.data.code, 'INVALID_PASSWORD');
      assert.equal((await person.request('/api/auth/factors', { method: 'GET' })).data.factors[0].status, 'verified');
    }
    assert.equal((await person.request('/api/auth/two-factor/disable', { body: credentials })).response.status, 200);
    assert.deepEqual((await person.request('/api/auth/factors', { method: 'GET' })).data.factors, []);
    const session = await person.request('/api/auth/get-session', { method: 'GET' });
    assert.equal(session.data.user.twoFactorEnabled, false);
  } finally { await lab.mf.dispose(); }
});
