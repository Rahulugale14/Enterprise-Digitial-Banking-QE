import { test, expect } from '../../fixtures/api.fixtures';
import { expectError, expectSchema, expectSecurityHeaders } from '../../assertions/api.assertions';
import { TokenSchema } from '../../api/schemas';
import { config } from '../../config';
import { DEFAULT_PASSWORD } from '../../data/factories/CustomerFactory';

test.describe('Authentication API', { tag: ['@api', '@auth'] }, () => {
  test.beforeEach(async ({ api }) => { await api.testSupport.resetRateLimit(); });

  test('full login with MFA returns a valid token pair @smoke @regression', async ({ api, setup }) => {
    const c = await setup.customer({ approved: false });
    const step1 = await api.auth.login(c.email, c.password);
    expect(step1.status).toBe(200);
    expect(step1.body.mfa_token).toBeTruthy();
    const otp = (await api.testSupport.otp(c.email)).data.otp;
    const res = await api.auth.verifyMfa(step1.body.mfa_token, otp);
    const t = expectSchema(res, TokenSchema);
    expect(t.user.roles).toEqual(['CUSTOMER']);
    expectSecurityHeaders(res);
  });

  test('wrong password and unknown user return the same generic error (no user enumeration)', async ({ api, setup }) => {
    const c = await setup.customer({ approved: false });
    const wrong = await api.auth.login(c.email, 'Wrong#Pass12345');
    const unknown = await api.auth.login(`nobody-${Date.now()}@qe.test`, 'Wrong#Pass12345');
    const a = expectError(wrong, 401, 'INVALID_CREDENTIALS');
    const b = expectError(unknown, 401, 'INVALID_CREDENTIALS');
    expect(a.error.message).toBe(b.error.message);
  });

  test('account locks on the 5th failed attempt, blocks the correct password, and admin can unlock @regression', async ({ api, setup, adminSession }) => {
    const c = await setup.customer({ approved: false });
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await api.auth.login(c.email, 'Wrong#Pass12345')).status);
    expect(codes).toEqual([401, 401, 401, 401, 423]);
    expectError(await api.auth.login(c.email, c.password), 423, 'ACCOUNT_LOCKED');
    const users = (await api.admin.users(adminSession.accessToken)).data;
    const target = users.items.find((u) => u.username === c.email);
    expect(target?.status).toBe('LOCKED');
    expect((await api.admin.unlock(target!.id, adminSession.accessToken)).status).toBe(200);
    expect((await api.auth.login(c.email, c.password)).status).toBe(200);
  });

  test('OTP: wrong code is rejected and 3 failures invalidate it', async ({ api, setup }) => {
    const c = await setup.customer({ approved: false });
    const mfa = (await api.auth.login(c.email, c.password)).data.mfa_token;
    expectError(await api.auth.verifyMfa(mfa, '000000'), 401, 'INVALID_OTP');
    expectError(await api.auth.verifyMfa(mfa, '000001'), 401, 'INVALID_OTP');
    expectError(await api.auth.verifyMfa(mfa, '000002'), 401, 'OTP_ATTEMPTS_EXCEEDED');
    expectError(await api.auth.verifyMfa(mfa, '123456'), 401, 'OTP_NOT_FOUND');
  });

  test('logout revokes the session immediately', async ({ api, setup }) => {
    const c = await setup.customer({ approved: false });
    expect((await api.auth.logout(c.token.accessToken)).status).toBe(204);
    expectError(await api.auth.me(c.token.accessToken), 401, 'SESSION_REVOKED');
  });

  test('protected endpoints reject missing, malformed and tampered tokens', async ({ api, setup }) => {
    const c = await setup.customer({ approved: false });
    expectError(await api.accounts.list(''), 401, 'UNAUTHENTICATED');
    expectError(await api.accounts.list('not.a.jwt'), 401, 'INVALID_TOKEN');
    const [h, p, s] = c.token.accessToken.split('.');
    const forgedPayload = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p!, 'base64url').toString()), roles: ['ADMIN'] })).toString('base64url');
    expectError(await api.admin.dashboard(`${h}.${forgedPayload}.${s}`), 401, 'INVALID_TOKEN');
  });

  test('password reset: token is single-use, sessions are revoked, new password works; request never reveals existence', async ({ api, setup }) => {
    test.skip(!config.testSupportEnabled, 'needs test-support to read the reset token');
    const c = await setup.customer({ approved: false });
    const known = await api.auth.requestReset(c.email);
    const unknown = await api.auth.requestReset(`ghost-${Date.now()}@qe.test`);
    expect(known.status).toBe(202); expect(unknown.status).toBe(202);
    expect(known.body).toEqual(unknown.body);
    const token = (await api.testSupport.resetToken(c.email)).data.token;
    expectError(await api.auth.confirmReset(token, 'weak'), 422, 'WEAK_PASSWORD');
    const newPw = 'Brand#NewPass99';
    expect((await api.auth.confirmReset(token, newPw)).status).toBe(200);
    expectError(await api.auth.confirmReset(token, newPw), 400, 'INVALID_RESET_TOKEN');
    expectError(await api.auth.me(c.token.accessToken), 401, 'SESSION_REVOKED');
    expect((await api.auth.login(c.email, DEFAULT_PASSWORD)).status).toBe(401);
    expect((await api.auth.login(c.email, newPw)).status).toBe(200);
  });

  test('login endpoint is rate limited with Retry-After', async ({ api }) => {
    const user = `ratelimit-${Date.now()}@qe.test`;
    let limited: Awaited<ReturnType<typeof api.auth.login>> | undefined;
    for (let i = 0; i < 40 && !limited; i++) { const r = await api.auth.login(user, 'Wrong#Pass12345'); if (r.status === 429) limited = r; }
    if (!limited) throw new Error('a 429 must occur within 40 attempts');
    expectError(limited, 429, 'RATE_LIMITED');
    expect(limited.headers['retry-after']).toBeTruthy();
  });
});
