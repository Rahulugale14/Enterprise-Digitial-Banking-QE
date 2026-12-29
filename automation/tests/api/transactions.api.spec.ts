import { test, expect } from '../../fixtures/api.fixtures';
import { expectError } from '../../assertions/api.assertions';
import { rupees } from '../../utils/money';
import { uuid } from '../../utils/ids';

test.describe('Transaction history API', { tag: ['@api', '@history'] }, () => {
  test('pagination is stable and complete; filters by status, amount, reference and date', async ({ api, setup }) => {
    const c = await setup.customer({ balance: rupees(10_000) });
    const ben = await setup.activeBeneficiary(c);
    const refs: string[] = [];
    for (const amt of [10, 20, 30, 40, 50, 60, 70]) {
      refs.push((await api.transfers.create(c.token.accessToken, { source_account_id: c.account!.id, beneficiary_id: ben.id, amount: rupees(amt), mode: 'IMPS' }, uuid())).data.reference);
    }
    const t = c.token.accessToken;
    const p1 = (await api.transactions.list(t, { page: 1, page_size: 3 })).data;
    expect(p1.total).toBe(8); // 7 transfers + 1 deposit
    expect(p1.total_pages).toBe(3);
    const seen = new Set<string>();
    for (let p = 1; p <= 3; p++) for (const i of (await api.transactions.list(t, { page: p, page_size: 3 })).data.items) seen.add(i.reference);
    expect(seen.size).toBe(8);
    expect((await api.transactions.list(t, { q: refs[2]! })).data.total).toBe(1);
    expect((await api.transactions.list(t, { min_amount: rupees(30), max_amount: rupees(50), type: 'TRANSFER' })).data.total).toBe(3);
    expect((await api.transactions.list(t, { status: 'FAILED' })).data.total).toBe(0);
    const today = new Date().toISOString().slice(0, 10);
    expect((await api.transactions.list(t, { date_from: today, date_to: today })).data.total).toBe(8);
    expect((await api.transactions.list(t, { date_from: '2001-01-01', date_to: '2001-01-02' })).data.total).toBe(0);
    const first = (await api.transactions.list(t, { page_size: 100 })).data.items;
    expect(first.map((i) => i.created_at)).toEqual([...first.map((i) => i.created_at)].sort().reverse());
  });

  test('direction reflects the viewer and the other party sees the credit', async ({ api, setup }) => {
    const a = await setup.customer({ balance: rupees(100) }); const b = await setup.customer({});
    const ben = await setup.internalPayee(a, b);
    const tx = (await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(40), mode: 'INTERNAL' }, uuid())).data;
    const aSees = (await api.transactions.list(a.token.accessToken, { q: tx.reference })).data.items[0]!;
    const bSees = (await api.transactions.list(b.token.accessToken, { q: tx.reference })).data.items[0]!;
    expect(aSees.direction).toBe('DEBIT'); expect(bSees.direction).toBe('CREDIT');
  });

  test('invalid query parameters are rejected, not ignored', async ({ api, setup }) => {
    const c = await setup.customer({});
    const t = c.token.accessToken;
    expectError(await api.transactions.list(t, { page: 0 }), 422, 'VALIDATION_ERROR');
    expectError(await api.transactions.list(t, { page_size: 101 }), 422, 'VALIDATION_ERROR');
    expectError(await api.transactions.list(t, { status: 'BOGUS' }), 422, 'VALIDATION_ERROR');
    expectError(await api.transactions.list(t, { date_from: 'yesterday' }), 422, 'INVALID_DATE');
  });

  test('a customer cannot read or filter by another customer\'s account or transaction @security', async ({ api, setup }) => {
    const a = await setup.customer({ balance: rupees(10) }); const b = await setup.customer({});
    const dep = (await api.transactions.list(a.token.accessToken)).data.items[0]!;
    expectError(await api.transactions.get(dep.id, b.token.accessToken), 404, 'TRANSACTION_NOT_FOUND');
    expectError(await api.transactions.list(b.token.accessToken, { account_id: a.account!.id }), 404, 'ACCOUNT_NOT_FOUND');
  });

  test('regex metacharacters in admin search are treated literally (no regex injection)', async ({ api, adminSession }) => {
    const res = await api.admin.customers(adminSession.accessToken, { q: '.*' });
    expect(res.status).toBe(200);
    expect(res.data.items.every((i) => /\.\*/.test(JSON.stringify(i)))).toBe(true);
    expect((await api.admin.customers(adminSession.accessToken, { q: '(' })).status).toBe(200);
  });
});
