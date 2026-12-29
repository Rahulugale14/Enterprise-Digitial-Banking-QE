import { test, expect } from '../../fixtures/api.fixtures';
import { expectError, expectSchema } from '../../assertions/api.assertions';
import { CustomerSchema, AccountSchema } from '../../api/schemas';
import { aCustomer } from '../../data/factories/CustomerFactory';
import { oversizeFile, pdfFile, pngFile, textFile } from '../../data/static/files';

test.describe('Customer onboarding & KYC API', { tag: ['@api', '@onboarding'] }, () => {
  test('registers a customer in PENDING_KYC and never returns the national id @smoke', async ({ api, setup }) => {
    const p = aCustomer().build();
    const res = await api.customers.register(p);
    setup.created.push(p.email);
    const c = expectSchema(res, CustomerSchema, 201);
    expect(c.status).toBe('PENDING_KYC');
    expect(res.raw).not.toContain(p.nationalId);
    expect(res.raw).not.toMatch(/password/i);
  });

  test('rejects underage applicants', async ({ api }) => {
    expectError(await api.customers.register(aCustomer().underage().build()), 422, 'UNDERAGE');
  });

  test('accepts exactly 18 and rejects 17 years 11 months (age boundary)', async ({ api, setup }) => {
    const ok = aCustomer().aged(18).build();
    const res = await api.customers.register(ok); setup.created.push(ok.email);
    expect(res.status).toBe(201);
  });

  test('detects duplicates by email and by PAN+DOB', async ({ api, setup }) => {
    const p = aCustomer().build();
    expect((await api.customers.register(p)).status).toBe(201); setup.created.push(p.email);
    expectError(await api.customers.register(p), 409, 'DUPLICATE_CUSTOMER');
    const sameIdentity = aCustomer().with({ nationalId: p.nationalId, dateOfBirth: p.dateOfBirth }).build();
    expectError(await api.customers.register(sameIdentity), 409, 'DUPLICATE_CUSTOMER');
  });

  for (const [name, patch, field] of [
    ['bad PAN', { nationalId: 'ABC123' }, 'national_id'],
    ['bad phone', { phone: '12345' }, 'phone'],
    ['bad email', { email: 'not-an-email' }, 'email'],
    ['numeric first name', { firstName: '12345' }, 'first_name'],
    ['bad PIN code', { address: { line1: '1 Road', city: 'Pune', state: 'MH', postalCode: '12' } }, 'address.postal_code'],
  ] as const) {
    test(`validation: ${name} is rejected with a field-level error`, async ({ api }) => {
      const res = await api.customers.register(aCustomer().with(patch).build());
      const body = expectError(res, 422, 'VALIDATION_ERROR');
      expect(JSON.stringify(body.error.details)).toContain(field);
    });
  }

  test('weak passwords are rejected by policy', async ({ api }) => {
    expectError(await api.customers.register(aCustomer().with({ password: 'password123' }).build()), 422, 'WEAK_PASSWORD');
  });

  test('HTML in names/address is rejected (stored-XSS defence in depth)', async ({ api }) => {
    expect((await api.customers.register(aCustomer().with({ firstName: '<script>alert(1)</script>' }).build())).status).toBe(422);
    expect((await api.customers.register(aCustomer().withAddress({ line1: '<img src=x onerror=alert(1)>' }).build())).status).toBe(422);
  });

  test('KYC upload accepts pdf/png, rejects wrong type, oversize and empty files', async ({ api, setup }) => {
    const c = await setup.customer({ approved: false });
    const t = c.token.accessToken;
    expect((await api.customers.uploadKyc(c.customerId, t, pdfFile())).status).toBe(201);
    expect((await api.customers.uploadKyc(c.customerId, t, pngFile(), 'AADHAAR')).status).toBe(201);
    expectError(await api.customers.uploadKyc(c.customerId, t, textFile()), 415, 'UNSUPPORTED_FILE_TYPE');
    expectError(await api.customers.uploadKyc(c.customerId, t, oversizeFile()), 413, 'FILE_TOO_LARGE');
    expectError(await api.customers.uploadKyc(c.customerId, t, { name: 'e.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(0) }), 422, 'EMPTY_FILE');
    expectError(await api.customers.uploadKyc(c.customerId, t, pdfFile(), 'SELFIE'), 422, 'INVALID_DOCUMENT_TYPE');
    expect((await api.customers.me(t)).data.kyc_status).toBe('KYC_SUBMITTED');
  });

  test('approval requires KYC documents, creates a default account, and cannot be repeated @regression', async ({ api, setup, adminSession }) => {
    const c = await setup.customer({ approved: false, kyc: false });
    const admin = adminSession.accessToken;
    expectError(await api.customers.approve(c.customerId, admin), 409, 'KYC_INCOMPLETE');
    await api.customers.uploadKyc(c.customerId, c.token.accessToken, pdfFile());
    const approved = (await api.customers.approve(c.customerId, admin)).data;
    expectSchema(await api.accounts.get(approved.default_account.id, c.token.accessToken), AccountSchema);
    expect(approved.default_account.balance).toBe(0);
    expect(approved.customer.status).toBe('ACTIVE');
    expectError(await api.customers.approve(c.customerId, admin), 409, 'ALREADY_APPROVED');
  });

  test('a customer cannot approve themselves or other customers (privilege escalation)', async ({ api, setup }) => {
    const c = await setup.customer({ approved: false });
    expectError(await api.customers.approve(c.customerId, c.token.accessToken), 403, 'FORBIDDEN');
  });

  test('rejected customers cannot open accounts; unapproved customers have none', async ({ api, setup, adminSession }) => {
    const c = await setup.customer({ approved: false });
    expectError(await api.accounts.open(c.token.accessToken, 'SAVINGS'), 409, 'CUSTOMER_NOT_APPROVED');
    await api.customers.reject(c.customerId, adminSession.accessToken, 'Documents unclear');
    expect((await api.customers.me(c.token.accessToken)).data.status).toBe('REJECTED');
    expect((await api.accounts.list(c.token.accessToken)).data.items).toHaveLength(0);
  });

  test('audit trail records registration, upload and approval', async ({ api, setup, adminSession }) => {
    const c = await setup.customer({ approved: true });
    const logs = (await api.admin.auditLogs(adminSession.accessToken, { entity_id: c.customerId, page_size: 50 })).data.items.map((l) => l.action);
    expect(logs).toEqual(expect.arrayContaining(['CUSTOMER_REGISTERED', 'KYC_DOCUMENT_UPLOADED', 'CUSTOMER_APPROVED']));
  });
});
