import { spawn, type ChildProcess } from 'node:child_process';
import { test, expect } from '../../fixtures/api.fixtures';
import { expectError, expectSecurityHeaders } from '../../assertions/api.assertions';
import { aCustomer } from '../../data/factories/CustomerFactory';
import { rupees } from '../../utils/money';
import { uuid } from '../../utils/ids';
import { config } from '../../config';

test.describe('API security', { tag: ['@security', '@api', '@regression'] }, () => {
  test('security headers are present on API and SPA responses', async ({ api, request }) => {
    expectSecurityHeaders(await api.testSupport.health());
    const spa = await request.get(`${config.baseUrl}/login`);
    expect(spa.headers()['x-content-type-options']).toBe('nosniff');
    expect(spa.headers()['content-security-policy']).toContain("script-src 'self'");
    expect(spa.headers()['strict-transport-security']).toContain('max-age=');
    expect((await api.accounts.list('x')).headers['cache-control']).toBe('no-store');
  });

  test('CORS is not open: no wildcard and no reflection of an arbitrary Origin', async ({ api }) => {
    const res = await api.client.get('/health', { headers: { Origin: 'https://evil.example' } });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.headers['access-control-allow-credentials']).toBeUndefined();
  });

  test('errors never leak stack traces, framework or database internals', async ({ api }) => {
    const probes = [
      api.client.post('/auth/login', { data: '{not json', headers: { 'Content-Type': 'application/json' } }),
      api.client.get('/accounts/%00'), api.client.get('/does-not-exist'), api.client.post('/transfers', { data: [] }),
      api.client.get('/transactions', { params: { page: 'NaN' } }),
    ];
    for (const r of await Promise.all(probes)) {
      expect(r.status, r.raw.slice(0, 200)).toBeLessThan(500);
      expect(r.raw).not.toMatch(/Traceback|File "|pymongo|mongomock|motor|starlette|uvicorn|\.py/i);
      expect(r.headers['server'] ?? '').not.toMatch(/\d+\.\d+/);
    }
  });

  test('NoSQL operator injection in login is rejected as a validation error, never an auth bypass', async ({ api }) => {
    for (const body of [{ username: { $ne: null }, password: { $ne: null } }, { username: { $gt: '' }, password: 'x' }, { username: 'admin@edb.test', password: { $ne: '' } }]) {
      const r = await api.client.post('/auth/login', { data: body });
      expectError(r, 422, 'VALIDATION_ERROR');
    }
  });

  test('query-string operator injection is treated literally', async ({ api, adminSession }) => {
    const t = adminSession.accessToken;
    expect((await api.client.get('/admin/customers', { token: t, params: { 'q[$ne]': 'x' } })).status).toBeLessThan(500);
    const r = await api.client.get('/admin/audit-logs', { token: t, params: { action: '{"$ne":null}' } });
    expect(r.status).toBe(200);
    expect((r.body as { total: number }).total).toBe(0);
  });

  test('test-support filter endpoint refuses operators and unknown collections', async ({ api }) => {
    expect((await api.testSupport.dbQuery('users', { $where: 'sleep(5000)' })).status).toBe(422);
    expect((await api.testSupport.dbQuery('users', { username: { $regex: '.*' } })).status).toBe(422);
    expect((await api.testSupport.dbQuery('system.profile', {})).status).toBe(422);
    const users = (await api.testSupport.dbQuery('users', {}, 5)).raw;
    expect(users).not.toMatch(/\$argon2|"password_hash"/); // scheme name is exposed on purpose; the hash never is
  });

  test('JWT attacks: alg=none, wrong signature, missing claims, refresh token used as access token', async ({ api, setup }) => {
    const c = await setup.customer({ approved: false });
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const payload = JSON.parse(Buffer.from(c.token.accessToken.split('.')[1]!, 'base64url').toString());
    const none = `${enc({ alg: 'none', typ: 'JWT' })}.${enc({ ...payload, roles: ['ADMIN'] })}.`;
    const badSig = `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc({ ...payload, roles: ['ADMIN'] })}.${Buffer.from('forged').toString('base64url')}`;
    for (const tok of [none, badSig, `${enc({ alg: 'HS256' })}.${enc({})}.x`, c.token.refreshToken]) expectError(await api.admin.dashboard(tok), 401, 'INVALID_TOKEN');
  });

  test('mass assignment: privileged fields in registration are ignored @regression', async ({ api, db, setup }) => {
    const p = aCustomer().build();
    const res = await api.customers.raw({ first_name: p.firstName, last_name: p.lastName, email: p.email, phone: p.phone, date_of_birth: p.dateOfBirth, national_id: p.nationalId,
      password: p.password, address: { line1: p.address.line1, city: 'Pune', state: 'MH', postal_code: '411001' },
      roles: ['ADMIN'], status: 'ACTIVE', kyc_status: 'VERIFIED', balance: 1_000_000, is_system: true });
    setup.created.push(p.email);
    expect(res.status).toBe(201);
    expect(await db.users.byUsername(p.email)).toMatchObject({ roles: ['CUSTOMER'] });
    expect(await db.customers.byEmail(p.email)).toMatchObject({ status: 'PENDING_KYC', kyc_status: 'NOT_SUBMITTED' });
  });

  test('customers cannot reach any staff endpoint, even by sending role claims in the request', async ({ api, setup }) => {
    const c = await setup.customer({ balance: 100 });
    const t = c.token.accessToken;
    const staff: [string, () => Promise<{ status: number }>][] = [
      ['GET admin/dashboard', () => api.admin.dashboard(t)], ['GET admin/users', () => api.admin.users(t)], ['GET admin/audit-logs', () => api.admin.auditLogs(t)],
      ['GET admin/approvals', () => api.admin.approvals(t)], ['POST deposit', () => api.admin.deposit(c.account!.id, t, 100)],
      ['POST settle', () => api.admin.settle('TXN000000000000000', t)], ['PATCH account status', () => api.accounts.setStatus(c.account!.id, t, 'FROZEN')],
      ['POST reverse', () => api.transfers.reverse('TXN000000000000000', t)],
      ['POST approve customer', () => api.customers.approve(c.customerId, t)],
      ['PATCH roles', () => api.client.patch(`/admin/users/${c.token.userId}/roles`, { token: t, data: { roles: ['ADMIN'] }, headers: { 'X-Roles': 'ADMIN' } })],
    ];
    for (const [name, call] of staff) expect((await call()).status, name).toBe(403);
  });

  test('BOLA matrix: customer B gets 404 for every resource of customer A @regression', async ({ api, setup, adminSession }) => {
    const a = await setup.customer({ balance: rupees(300_000) }); const b = await setup.customer({});
    const ben = await setup.activeBeneficiary(a);
    const tx = (await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(10), mode: 'IMPS' }, uuid())).data;
    const fd = (await api.deposits.create(a.token.accessToken, a.account!.id, rupees(10_000), 12)).data;
    const loan = (await api.loans.apply(a.token.accessToken, { account_id: a.account!.id, loan_type: 'PERSONAL', amount: rupees(100_000), tenure_months: 12, monthly_income: rupees(200_000) })).data;
    await api.loans.decide(loan.id, adminSession.accessToken, 'APPROVE');
    const card = (await api.cards.issue(a.token.accessToken, { account_id: a.account!.id, card_type: 'DEBIT' })).data;
    const t = b.token.accessToken;
    const attempts: [string, Promise<{ status: number }>][] = [
      ['account', api.accounts.get(a.account!.id, t)], ['statement', api.accounts.statement(a.account!.id, t)], ['beneficiary', api.client.get(`/beneficiaries/${ben.id}`, { token: t })],
      ['transfer', api.transfers.get(tx.reference, t)], ['transaction', api.transactions.get(tx.id, t)], ['fd withdraw', api.deposits.withdraw(fd.id, t)],
      ['loan', api.loans.get(loan.id, t)], ['loan repay', api.loans.repay(loan.id, t)], ['card block', api.cards.block(card.id, t)],
      ['card history', api.cards.history(card.id, t)], ['card limit', api.cards.setLimit(card.id, t, 100)], ['customer profile', api.customers.get(a.customerId, t)],
      ['kyc list', api.client.get(`/customers/${a.customerId}/kyc-documents`, { token: t })],
    ];
    for (const [name, p] of attempts) { const r = await p; expect([403, 404], name).toContain(r.status); }
    expect((await api.accounts.get(a.account!.id, a.token.accessToken)).data.balance).toBe(rupees(300_000) - rupees(10) - rupees(10_000) + rupees(100_000));
  });

  test('idempotency keys are scoped per customer: B cannot replay or collide with A\'s key', async ({ api, setup }) => {
    const a = await setup.customer({ balance: rupees(100) }); const b = await setup.customer({ balance: rupees(100) });
    const benA = await setup.activeBeneficiary(a); const benB = await setup.activeBeneficiary(b);
    const key = uuid();
    const ra = await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: benA.id, amount: rupees(10), mode: 'IMPS' }, key);
    const rb = await api.transfers.create(b.token.accessToken, { source_account_id: b.account!.id, beneficiary_id: benB.id, amount: rupees(10), mode: 'IMPS' }, key);
    expect(rb.status).toBe(201);
    expect(rb.headers['idempotent-replay']).toBeUndefined();
    expect(rb.body.reference).not.toBe(ra.body.reference);
  });

  test('stored-XSS vectors in free text are rejected at the boundary; JSON responses are non-sniffable', async ({ api, setup }) => {
    const a = await setup.customer({ balance: rupees(100) });
    const ben = await setup.activeBeneficiary(a);
    for (const remarks of ['<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', '<svg/onload=alert(1)>']) {
      expectError(await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(1), mode: 'IMPS', remarks }, uuid()), 422, 'VALIDATION_ERROR');
    }
    const ok = await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(1), mode: 'IMPS', remarks: "Rent & 'deposit' 100%" }, uuid());
    expect(ok.status).toBe(201);
    expect(ok.headers['content-type']).toContain('application/json');
    expect(ok.headers['x-content-type-options']).toBe('nosniff');
  });

  test('no secrets in any customer-facing profile or auth response', async ({ api, setup }) => {
    const c = await setup.customer({ approved: true });
    const bodies = [(await api.auth.me(c.token.accessToken)).raw, (await api.customers.me(c.token.accessToken)).raw, (await api.customers.get(c.customerId, c.token.accessToken)).raw];
    for (const raw of bodies) expect(raw).not.toMatch(/password|argon2|national_id|failed_attempts|locked_until|otp_hash|token_hash/i);
    expect(bodies.join()).not.toContain(c.profile.nationalId);
  });

  test('oversized request bodies are refused with 413 before processing', async ({ api }) => {
    const r = await api.client.post('/auth/login', { data: { username: 'x'.repeat(4 * 1024 * 1024), password: 'y' } });
    expectError(r, 413, 'PAYLOAD_TOO_LARGE');
  });

  test('HTTP method tampering is refused', async ({ api, setup }) => {
    const c = await setup.customer({ balance: 100 });
    for (const [m, path] of [['DELETE', '/transfers'], ['PUT', '/accounts'], ['PATCH', '/transactions'], ['DELETE', `/accounts/${c.account!.id}`]] as const) {
      const r = await api.client.request(m, path, { token: c.token.accessToken });
      expect([404, 405], `${m} ${path}`).toContain(r.status);
    }
  });

  test('the SPA fallback cannot be used for path traversal', async ({ request }) => {
    for (const p of ['/..%2f..%2fetc%2fpasswd', '/%2e%2e/%2e%2e/etc/passwd', '/assets/../../../../etc/passwd']) {
      const r = await request.get(`${config.baseUrl}${p}`);
      expect(await r.text()).not.toContain('root:');
    }
  });
});

test.describe('Production safety: test-support is switchable off', { tag: ['@security', '@regression'] }, () => {
  let proc: ChildProcess | undefined;
  const port = 8011;
  test.beforeAll(async () => {
    const python = process.env['BACKEND_PYTHON'] ?? (process.platform === 'win32' ? 'python' : 'python3');
    proc = spawn(python, ['-m', 'uvicorn', 'app.main:app', '--port', String(port)], {
      cwd: '../apps/banking-backend', env: { ...process.env, ENABLE_TEST_SUPPORT: 'false', MONGO_URL: 'mock://' }, stdio: 'ignore' });
    for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://localhost:${port}/api/v1/health`)).ok) return; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 200)); }
    throw new Error('hardened server did not start');
  });
  test.afterAll(() => { proc?.kill(); });

  test('/_test endpoints do not exist and health reports test_support=false', async () => {
    const base = `http://localhost:${port}/api/v1`;
    expect(((await (await fetch(`${base}/health`)).json()) as { test_support: boolean }).test_support).toBe(false);
    for (const p of ['/_test/otp?username=admin@edb.test', '/_test/clock/advance', '/_test/db/query', '/_test/cleanup']) {
      for (const method of ['GET', 'POST']) expect((await fetch(`${base}${p}`, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'POST' ? '{}' : undefined })).status, `${method} ${p}`).toBe(404);
    }
  });

  test('plaintext OTPs are not stored when test-support is off (no way to read them)', async () => {
    const base = `http://localhost:${port}/api/v1`;
    const r = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin@edb.test', password: 'Admin#Secure2026' }) });
    expect(r.status).toBe(200);
    expect(JSON.stringify(await r.json())).not.toMatch(/"otp"\s*:/);
  });
});
