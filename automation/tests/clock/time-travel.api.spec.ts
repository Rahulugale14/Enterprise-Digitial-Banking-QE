import { test, expect } from '../../fixtures/api.fixtures';
import { expectError, expectSchema } from '../../assertions/api.assertions';
import { TokenSchema, FixedDepositSchema } from '../../api/schemas';
import { externalBeneficiary } from '../../data/factories/BeneficiaryFactory';
import { rupees } from '../../utils/money';
import { uuid } from '../../utils/ids';

// The server clock is global state. Every test that moves it lives in THIS file, which runs serially in its own
// project AFTER all other projects finish, and always restores the clock in a finally block.
test.describe.configure({ mode: 'serial' });
test.describe('Time-travel scenarios', { tag: ['@api', '@clock'] }, () => {
  test.afterEach(async ({ api }) => { await api.testSupport.resetClock(); });

  test('lockout expires automatically after the lockout window (controllable clock)', async ({ api, setup }) => {
    const c = await setup.customer({ approved: false });
    for (let i = 0; i < 5; i++) await api.auth.login(c.email, 'Wrong#Pass12345');
    expectError(await api.auth.login(c.email, c.password), 423, 'ACCOUNT_LOCKED');
    try {
      await api.testSupport.advanceClock(31 * 60);
      expect((await api.auth.login(c.email, c.password)).status).toBe(200);
    } finally { await api.testSupport.resetClock(); }
  });

  test('OTP expires after its TTL', async ({ api, setup }) => {
    const c = await setup.customer({ approved: false });
    const mfa = (await api.auth.login(c.email, c.password)).data.mfa_token;
    const otp = (await api.testSupport.otp(c.email)).data.otp;
    try {
      await api.testSupport.advanceClock(301);
      const res = await api.auth.verifyMfa(mfa, otp);
      expect(res.status).toBe(401);
      expect(['OTP_EXPIRED', 'TOKEN_EXPIRED']).toContain(res.errorCode);
    } finally { await api.testSupport.resetClock(); }
  });

  test('access token expiry then refresh rotation; reuse of a rotated refresh token revokes the session @regression', async ({ api, setup }) => {
    const c = await setup.customer({ approved: false });
    const t0 = c.token;
    try {
      await api.testSupport.advanceClock(16 * 60);
      expectError(await api.auth.me(t0.accessToken), 401, 'TOKEN_EXPIRED');
      const r1 = expectSchema(await api.auth.refresh(t0.refreshToken), TokenSchema);
      expect((await api.auth.me(r1.access_token)).status).toBe(200);
      expectError(await api.auth.refresh(t0.refreshToken), 401, 'REFRESH_TOKEN_REUSED');
      expectError(await api.auth.me(r1.access_token), 401, 'SESSION_REVOKED');
    } finally { await api.testSupport.resetClock(); }
  });

  test('beneficiary cooling period: VERIFIED stays unusable until the cooling window passes, then becomes ACTIVE', async ({ api, setup }) => {
    const c = await setup.customer({ balance: rupees(500) });
    const b = (await api.beneficiaries.add(c.token.accessToken, externalBeneficiary())).data;
    await api.beneficiaries.verify(b.id, c.token.accessToken);
    const req = { source_account_id: c.account!.id, beneficiary_id: b.id, amount: rupees(10), mode: 'IMPS' as const };
    expectError(await api.transfers.create(c.token.accessToken, req, uuid()), 409, 'BENEFICIARY_NOT_ACTIVE');
    await api.testSupport.advanceClock(1799);
    // advancing the clock also ages the access token (900s); use a fresh session at the shifted time
    const fresh = await sessionsLogin(api, c.email, c.password);
    expectError(await api.transfers.create(fresh, req, uuid()), 409, 'BENEFICIARY_NOT_ACTIVE');
    await api.testSupport.advanceClock(2);
    const fresh2 = await sessionsLogin(api, c.email, c.password);
    expect((await api.beneficiaries.list(fresh2)).data.items[0]!.status).toBe('ACTIVE');
    expect((await api.transfers.create(fresh2, req, uuid())).status).toBe(201);
  });

  test('fixed deposit maturity: not payable early, payable after maturity, credits the exact quoted amount', async ({ api, setup, adminSession }) => {
    const c = await setup.customer({ balance: rupees(100_000) });
    const fd = expectSchema(await api.deposits.create(c.token.accessToken, c.account!.id, rupees(50_000), 6), FixedDepositSchema, 201);
    expectError(await api.deposits.mature(fd.id, adminSession.accessToken), 409, 'FD_NOT_MATURED');
    await api.testSupport.advanceClock(200 * 86400);
    const admin = await sessionsLogin(api, 'admin@edb.test', 'Admin#Secure2026');
    const paid = (await api.deposits.mature(fd.id, admin)).data;
    expect(paid.status).toBe('MATURED');
    const cust = await sessionsLogin(api, c.email, c.password);
    expect((await api.accounts.get(c.account!.id, cust)).data.balance).toBe(rupees(50_000) + fd.maturity_amount);
    expectError(await api.deposits.mature(fd.id, admin), 409, 'FD_NOT_ACTIVE');
    expectError(await api.deposits.withdraw(fd.id, cust), 409, 'FD_NOT_ACTIVE');
  });

  test('daily transfer limit resets on the next day', async ({ api, setup }) => {
    const c = await setup.customer({ balance: rupees(1_500_000) });
    const ben = await setup.activeBeneficiary(c);
    const req = (amt: number) => ({ source_account_id: c.account!.id, beneficiary_id: ben.id, amount: rupees(amt), mode: 'IMPS' as const });
    for (let i = 0; i < 2; i++) expect((await api.transfers.create(c.token.accessToken, req(500_000), uuid())).status).toBe(201);
    expectError(await api.transfers.create(c.token.accessToken, req(1), uuid()), 422, 'DAILY_LIMIT_EXCEEDED');
    await api.testSupport.advanceClock(24 * 3600);
    const next = await sessionsLogin(api, c.email, c.password);
    expect((await api.transfers.create(next, req(1), uuid())).status).toBe(201);
  });

  test('premature FD withdrawal pays penalty-rate interest for the elapsed months', async ({ api, setup }) => {
    const c = await setup.customer({ balance: rupees(100_000) });
    const fd = (await api.deposits.create(c.token.accessToken, c.account!.id, rupees(50_000), 24)).data;
    await api.testSupport.advanceClock(95 * 86400);
    const t = await sessionsLogin(api, c.email, c.password);
    const w = (await api.deposits.withdraw(fd.id, t)).data;
    expect(w['payout_amount'] as number).toBeGreaterThan(fd.principal);
    expect(w['payout_amount'] as number).toBeLessThan(fd.maturity_amount);
  });
});

async function sessionsLogin(api: import('../../api/services/services').ApiServices, username: string, password: string): Promise<string> {
  const { SessionManager } = await import('../../api/services/SessionManager');
  return (await new SessionManager(api).login(username, password)).accessToken;
}
