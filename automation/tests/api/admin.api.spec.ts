import { test, expect } from '../../fixtures/api.fixtures';
import { expectError } from '../../assertions/api.assertions';
import { rupees } from '../../utils/money';
import { uuid } from '../../utils/ids';

test.describe('Admin & RBAC API', { tag: ['@api', '@admin'] }, () => {
  test('role matrix on staff endpoints @regression @security', async ({ api, setup, sessions }) => {
    const cust = await setup.customer({});
    const auditor = await sessions.staff('auditor');
    const rm = await sessions.staff('rm');
    const admin = await sessions.staff('admin');
    const matrix: [string, (t: string) => Promise<{ status: number }>, Record<string, number>][] = [
      ['dashboard', (t) => api.admin.dashboard(t), { customer: 403, auditor: 200, rm: 200, admin: 200 }],
      ['audit logs', (t) => api.admin.auditLogs(t), { customer: 403, auditor: 200, rm: 403, admin: 200 }],
      ['users', (t) => api.admin.users(t), { customer: 403, auditor: 403, rm: 403, admin: 200 }],
      ['approvals', (t) => api.admin.approvals(t), { customer: 403, auditor: 403, rm: 200, admin: 200 }],
      ['customers search', (t) => api.admin.customers(t), { customer: 403, auditor: 200, rm: 200, admin: 200 }],
    ];
    const tokens = { customer: cust.token.accessToken, auditor: auditor.accessToken, rm: rm.accessToken, admin: admin.accessToken };
    for (const [name, call, expected] of matrix) for (const [role, token] of Object.entries(tokens)) expect((await call(token)).status, `${name} as ${role}`).toBe(expected[role]);
    expect((await api.admin.dashboard('')).status).toBe(401);
  });

  test('auditor is read-only: cannot approve, deposit or change roles', async ({ api, setup, sessions }) => {
    const cust = await setup.customer({ approved: false });
    const auditor = (await sessions.staff('auditor')).accessToken;
    expectError(await api.customers.approve(cust.customerId, auditor), 403, 'FORBIDDEN');
    expectError(await api.admin.deposit(uuid(), auditor, 100), 403, 'FORBIDDEN');
    expectError(await api.admin.setRoles(uuid(), auditor, ['ADMIN']), 403, 'FORBIDDEN');
  });

  test('dashboard reflects a new pending customer and the customer search finds it', async ({ api, setup, adminSession }) => {
    // Absolute assertions on data this test owns: global deltas are meaningless while other tests create/clean data in parallel.
    const c = await setup.customer({ approved: false, kyc: true });
    const found = (await api.admin.customers(adminSession.accessToken, { q: c.email })).data;
    expect(found.items).toHaveLength(1);
    expect(found.items[0]).toMatchObject({ status: 'PENDING_KYC', kyc_status: 'KYC_SUBMITTED' });
    const d = (await api.admin.dashboard(adminSession.accessToken)).data;
    expect(d['customers_pending_kyc']).toBeGreaterThanOrEqual(1);
    expect(d['customers_total']).toBeGreaterThanOrEqual(d['customers_pending_kyc']!);
  });

  test('role change revokes the target\'s sessions and is audited; admins cannot change their own role', async ({ api, setup, adminSession }) => {
    const c = await setup.customer({ approved: false });
    const users = (await api.admin.users(adminSession.accessToken)).data.items;
    const target = (await api.admin.customers(adminSession.accessToken, { q: c.email })).data.items[0]!;
    void users; void target;
    expectError(await api.admin.setRoles(adminSession.userId, adminSession.accessToken, ['AUDITOR']), 409, 'SELF_ROLE_CHANGE');
    expectError(await api.admin.setRoles(uuid(), adminSession.accessToken, ['AUDITOR']), 404, 'USER_NOT_FOUND');
    expectError(await api.client.patch(`/admin/users/${adminSession.userId}/roles`, { token: adminSession.accessToken, data: { roles: ['SUPERUSER'] } }), 422, 'VALIDATION_ERROR');
    const res = await api.admin.setRoles(c.token.userId, adminSession.accessToken, ['AUDITOR']);
    expect(res.status).toBe(200);
    expectError(await api.auth.me(c.token.accessToken), 401, 'SESSION_REVOKED');
    const logs = (await api.admin.auditLogs(adminSession.accessToken, { action: 'USER_ROLES_CHANGED', entity_id: c.token.userId })).data.items;
    expect(logs).toHaveLength(1);
    expect(logs[0]!.details).toMatchObject({ to: ['AUDITOR'] });
  });

  test('audit log masks sensitive values and is filterable and paginated', async ({ api, setup, adminSession }) => {
    const c = await setup.customer({ approved: false });
    await api.auth.login(c.email, 'Wrong#Pass12345');
    const failed = (await api.admin.auditLogs(adminSession.accessToken, { action: 'LOGIN_FAILED', actor_username: c.email })).data;
    expect(failed.total).toBeGreaterThanOrEqual(1);
    const everything = JSON.stringify((await api.admin.auditLogs(adminSession.accessToken, { page_size: 200 })).data.items);
    expect(everything).not.toContain('Wrong#Pass12345');
    expect(everything).not.toContain(c.profile.nationalId);
    const p = (await api.admin.auditLogs(adminSession.accessToken, { page_size: 5 })).data;
    expect(p.items.length).toBeLessThanOrEqual(5);
    expectError(await api.admin.auditLogs(adminSession.accessToken, { page_size: 500 }), 422, 'VALIDATION_ERROR');
  });

  test('cash deposit is admin-only, validated, audited and ledger-backed', async ({ api, setup, adminSession }) => {
    const c = await setup.customer({});
    expectError(await api.admin.deposit(c.account!.id, c.token.accessToken, 100), 403, 'FORBIDDEN');
    expectError(await api.admin.deposit(c.account!.id, adminSession.accessToken, 0), 422, 'VALIDATION_ERROR');
    expectError(await api.admin.deposit(uuid(), adminSession.accessToken, 100), 404, 'ACCOUNT_NOT_FOUND');
    const tx = (await api.admin.deposit(c.account!.id, adminSession.accessToken, rupees(75.25))).data;
    expect((await api.accounts.get(c.account!.id, c.token.accessToken)).data.balance).toBe(rupees(75.25));
    expect((await api.testSupport.ledger(tx.reference)).data.balanced).toBe(true);
  });
});
