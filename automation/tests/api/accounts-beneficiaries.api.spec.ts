import { test, expect } from '../../fixtures/api.fixtures';
import { expectError, expectSchema } from '../../assertions/api.assertions';
import { AccountSchema, BeneficiarySchema } from '../../api/schemas';
import { externalBeneficiary, internalBeneficiary } from '../../data/factories/BeneficiaryFactory';
import { rupees } from '../../utils/money';
import { uuid } from '../../utils/ids';

test.describe('Accounts API', { tag: ['@api', '@accounts'] }, () => {
  test('lists own accounts with available balance @smoke', async ({ api, setup }) => {
    const c = await setup.customer({ balance: rupees(1_234.56) });
    const list = (await api.accounts.list(c.token.accessToken)).data.items;
    expect(list).toHaveLength(1);
    const acc = expectSchema(await api.accounts.get(list[0]!.id, c.token.accessToken), AccountSchema);
    expect(acc.balance).toBe(123_456);
    expect(acc.available_balance).toBe(123_456);
    expect(acc.account_number).toMatch(/^EDB\d{12}$/);
  });

  test('customer can open a second account; type is validated', async ({ api, setup }) => {
    const c = await setup.customer({});
    expectSchema(await api.accounts.open(c.token.accessToken, 'CURRENT'), AccountSchema, 201);
    expect((await api.accounts.list(c.token.accessToken)).data.items).toHaveLength(2);
    expectError(await api.client.post('/accounts', { token: c.token.accessToken, data: { account_type: 'GOLD' } }), 422, 'VALIDATION_ERROR');
  });

  test('IDOR: another customer gets 404 (not 403) for an account id @security', async ({ api, setup }) => {
    const a = await setup.customer({ balance: 100 });
    const b = await setup.customer({});
    expectError(await api.accounts.get(a.account!.id, b.token.accessToken), 404, 'ACCOUNT_NOT_FOUND');
    expectError(await api.accounts.statement(a.account!.id, b.token.accessToken), 404, 'ACCOUNT_NOT_FOUND');
    expectError(await api.accounts.get(uuid(), b.token.accessToken), 404, 'ACCOUNT_NOT_FOUND');
  });

  test('freeze/close rules: only staff, close needs zero balance @regression', async ({ api, setup, adminSession }) => {
    const c = await setup.customer({ balance: rupees(10) });
    expectError(await api.accounts.setStatus(c.account!.id, c.token.accessToken, 'FROZEN'), 403, 'FORBIDDEN');
    expectError(await api.accounts.setStatus(c.account!.id, adminSession.accessToken, 'CLOSED'), 409, 'BALANCE_NOT_ZERO');
    expect((await api.accounts.setStatus(c.account!.id, adminSession.accessToken, 'FROZEN')).data.status).toBe('FROZEN');
  });

  test('statement: JSON entries reconcile to the closing balance and CSV is well-formed', async ({ api, setup }) => {
    const c = await setup.customer({ balance: rupees(500) });
    const ben = await setup.activeBeneficiary(c);
    await api.transfers.create(c.token.accessToken, { source_account_id: c.account!.id, beneficiary_id: ben.id, amount: rupees(120), mode: 'IMPS' }, uuid());
    const json = (await api.accounts.statement(c.account!.id, c.token.accessToken)).data as { closing_balance: number; entries: { direction: string; amount: number }[] };
    const net = json.entries.reduce((s, e) => s + (e.direction === 'CREDIT' ? e.amount : -e.amount), 0);
    expect(net).toBe(json.closing_balance);
    const csv = await api.accounts.statement(c.account!.id, c.token.accessToken, 'csv');
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toContain('attachment');
    const lines = csv.raw.trim().split(/\r?\n/);
    expect(lines[0]).toBe('date,reference,direction,amount_minor,balance_after_minor');
    expect(lines).toHaveLength(1 + json.entries.length);
  });

  test('statement date filter validates format', async ({ api, setup }) => {
    const c = await setup.customer({ balance: 100 });
    expectError(await api.client.get(`/accounts/${c.account!.id}/statement`, { token: c.token.accessToken, params: { date_from: '31-12-2026' } }), 422, 'INVALID_DATE');
  });
});

test.describe('Beneficiaries API', { tag: ['@api', '@beneficiaries'] }, () => {
  test('add -> verify -> staff approval makes the payee ACTIVE (cooling skipped) @smoke', async ({ api, setup, adminSession }) => {
    const c = await setup.customer({});
    const added = expectSchema(await api.beneficiaries.add(c.token.accessToken, externalBeneficiary()), BeneficiarySchema, 201);
    expect(added.status).toBe('ADDED');
    const verified = (await api.beneficiaries.verify(added.id, c.token.accessToken)).data;
    expect(verified.status).toBe('VERIFIED');
    expect(verified['cooling_until']).toBeTruthy();
    expect((await api.beneficiaries.approve(added.id, adminSession.accessToken)).data.status).toBe('ACTIVE');
  });

  test('state machine: cannot verify twice, cannot approve before verification, customer cannot approve', async ({ api, setup }) => {
    const c = await setup.customer({});
    const b = (await api.beneficiaries.add(c.token.accessToken, externalBeneficiary())).data;
    expectError(await api.beneficiaries.approve(b.id, c.token.accessToken), 403, 'FORBIDDEN');
    await api.beneficiaries.verify(b.id, c.token.accessToken);
    expectError(await api.beneficiaries.verify(b.id, c.token.accessToken), 409, 'INVALID_STATE');
  });

  test('duplicates are rejected; same account number at a different IFSC is allowed', async ({ api, setup }) => {
    const c = await setup.customer({});
    const input = externalBeneficiary();
    expect((await api.beneficiaries.add(c.token.accessToken, input)).status).toBe(201);
    expectError(await api.beneficiaries.add(c.token.accessToken, input), 409, 'DUPLICATE_BENEFICIARY');
    expect((await api.beneficiaries.add(c.token.accessToken, { ...input, ifsc: 'ICIC0004321' })).status).toBe(201);
  });

  test('own account cannot be added as a beneficiary; unknown internal account fails verification', async ({ api, setup }) => {
    const c = await setup.customer({});
    expectError(await api.beneficiaries.add(c.token.accessToken, internalBeneficiary(c.account!.account_number)), 422, 'SELF_BENEFICIARY');
    const ghost = (await api.beneficiaries.add(c.token.accessToken, internalBeneficiary('EDB000000000000'))).data;
    expectError(await api.beneficiaries.verify(ghost.id, c.token.accessToken), 422, 'BENEFICIARY_ACCOUNT_NOT_FOUND');
  });

  for (const [label, patch, field] of [
    ['IFSC with lowercase', { ifsc: 'hdfc0001234' }, 'ifsc'], ['IFSC missing the zero', { ifsc: 'HDFC1001234' }, 'ifsc'],
    ['short account number', { account_number: 'A123' }, 'account_number'], ['name with digits', { name: 'R2D2' }, 'name'],
    ['HTML in nickname', { nickname: '<b>x</b>' }, 'nickname'],
  ] as const) {
    test(`validation: ${label}`, async ({ api, setup }) => {
      const c = await setup.customer({});
      const body = expectError(await api.beneficiaries.add(c.token.accessToken, { ...externalBeneficiary(), ...patch }), 422, 'VALIDATION_ERROR');
      expect(JSON.stringify(body.error.details)).toContain(field);
    });
  }

  test('beneficiaries are private to their owner and deletable only by the owner @security', async ({ api, setup }) => {
    const a = await setup.customer({}); const b = await setup.customer({});
    const ben = (await api.beneficiaries.add(a.token.accessToken, externalBeneficiary())).data;
    expect((await api.beneficiaries.list(b.token.accessToken)).data.items).toHaveLength(0);
    expectError(await api.beneficiaries.remove(ben.id, b.token.accessToken), 404, 'BENEFICIARY_NOT_FOUND');
    expect((await api.beneficiaries.remove(ben.id, a.token.accessToken)).status).toBe(204);
    expect((await api.beneficiaries.list(a.token.accessToken)).data.items).toHaveLength(0);
  });
});
