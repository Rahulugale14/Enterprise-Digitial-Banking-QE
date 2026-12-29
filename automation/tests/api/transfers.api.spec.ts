import { test, expect } from '../../fixtures/api.fixtures';
import { expectError, expectLedgerIntegrity, expectSchema } from '../../assertions/api.assertions';
import { TransactionSchema } from '../../api/schemas';
import { rupees } from '../../utils/money';
import { uuid } from '../../utils/ids';
import { externalBeneficiary } from '../../data/factories/BeneficiaryFactory';

test.describe('Fund transfers API', { tag: ['@api', '@transfers'] }, () => {
  test('INTERNAL transfer moves money between two customers and posts a balanced ledger @smoke @regression', async ({ api, setup }) => {
    const a = await setup.customer({ balance: rupees(10_000) });
    const b = await setup.customer({ balance: rupees(500) });
    const ben = await setup.internalPayee(a, b);
    const res = await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(2_500.5), mode: 'INTERNAL', remarks: 'rent' }, uuid());
    const tx = expectSchema(res, TransactionSchema, 201);
    expect(tx.status).toBe('SUCCESS');
    expect((await api.accounts.get(a.account!.id, a.token.accessToken)).data.balance).toBe(rupees(7_499.5));
    expect((await api.accounts.get(b.account!.id, b.token.accessToken)).data.balance).toBe(rupees(3_000.5));
    await expectLedgerIntegrity(api, tx.reference, 2);
  });

  test('IMPS to an external payee debits the sender and credits the external clearing account', async ({ api, setup }) => {
    const a = await setup.customer({ balance: rupees(1_000) });
    const ben = await setup.activeBeneficiary(a);
    const tx = expectSchema(await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(100), mode: 'IMPS' }, uuid()), TransactionSchema, 201);
    expect(tx.status).toBe('SUCCESS');
    await expectLedgerIntegrity(api, tx.reference, 2);
  });

  test('NEFT is PENDING until settled; settlement completes it with a second ledger pair @regression', async ({ api, setup, adminSession }) => {
    const a = await setup.customer({ balance: rupees(5_000) });
    const ben = await setup.activeBeneficiary(a);
    const tx = (await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(1_000), mode: 'NEFT' }, uuid())).data;
    expect(tx.status).toBe('PENDING');
    expect((await api.accounts.get(a.account!.id, a.token.accessToken)).data.balance).toBe(rupees(4_000));
    expect((await api.admin.settle(tx.reference, adminSession.accessToken)).data.status).toBe('SUCCESS');
    await expectLedgerIntegrity(api, tx.reference, 4);
    expectError(await api.admin.settle(tx.reference, adminSession.accessToken), 409, 'NOT_PENDING');
  });

  test('failed NEFT settlement refunds the customer in full', async ({ api, setup, adminSession }) => {
    const a = await setup.customer({ balance: rupees(2_000) });
    const ben = await setup.activeBeneficiary(a);
    const tx = (await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(700), mode: 'NEFT' }, uuid())).data;
    const failed = (await api.admin.failSettlement(tx.reference, adminSession.accessToken, 'BENEFICIARY_BANK_DOWN')).data;
    expect(failed.status).toBe('FAILED');
    expect(failed.failure_reason).toBe('BENEFICIARY_BANK_DOWN');
    expect((await api.accounts.get(a.account!.id, a.token.accessToken)).data.balance).toBe(rupees(2_000));
    await expectLedgerIntegrity(api, tx.reference, 4);
  });

  test.describe('amount boundaries per mode', () => {
    const cases = [
      { mode: 'IMPS', amount: rupees(0.99), code: 'AMOUNT_BELOW_MINIMUM' }, { mode: 'IMPS', amount: rupees(500_000.01), code: 'AMOUNT_ABOVE_MAXIMUM' },
      { mode: 'RTGS', amount: rupees(199_999.99), code: 'AMOUNT_BELOW_MINIMUM' }, { mode: 'NEFT', amount: rupees(2_500_000.01), code: 'AMOUNT_ABOVE_MAXIMUM' },
    ] as const;
    for (const c of cases) {
      test(`${c.mode} ${c.amount} minor units -> ${c.code}`, async ({ api, setup }) => {
        const a = await setup.customer({ balance: rupees(100_000) });
        const ben = await setup.activeBeneficiary(a);
        expectError(await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: c.amount, mode: c.mode }, uuid()), 422, c.code);
        expect((await api.accounts.get(a.account!.id, a.token.accessToken)).data.balance).toBe(rupees(100_000));
      });
    }
    test('exact boundary values are accepted (IMPS min and max, RTGS min)', async ({ api, setup, adminSession }) => {
      const a = await setup.customer({ balance: rupees(1_000_000) });
      const ben = await setup.activeBeneficiary(a);
      for (const [mode, amount] of [['IMPS', rupees(1)], ['IMPS', rupees(500_000)], ['RTGS', rupees(200_000)]] as const) {
        const r = await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount, mode }, uuid());
        expect(r.status, `${mode} ${amount}`).toBe(201);
        if (mode === 'RTGS') await api.admin.settle(r.data.reference, adminSession.accessToken);
      }
    });
  });

  test('insufficient funds: FAILED transaction is recorded, no ledger entries, balance unchanged @regression', async ({ api, setup, adminSession }) => {
    const a = await setup.customer({ balance: rupees(100) });
    const ben = await setup.activeBeneficiary(a);
    const res = await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(100.01), mode: 'IMPS' }, uuid());
    const body = expectError(res, 422, 'INSUFFICIENT_FUNDS');
    const ref = (body.error.details as { reference: string }).reference;
    const led = (await api.testSupport.ledger(ref)).data;
    expect(led.entry_count).toBe(0);
    expect((await api.accounts.get(a.account!.id, a.token.accessToken)).data.balance).toBe(rupees(100));
    const logs = (await api.admin.auditLogs(adminSession.accessToken, { action: 'TRANSFER_FAILED', page_size: 50 })).data.items;
    expect(logs.some((l) => (l.details as { reference?: string }).reference === ref)).toBe(true);
  });

  test('transferring the exact available balance succeeds and leaves zero (not negative)', async ({ api, setup }) => {
    const a = await setup.customer({ balance: rupees(250.75) });
    const ben = await setup.activeBeneficiary(a);
    expect((await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(250.75), mode: 'IMPS' }, uuid())).status).toBe(201);
    expect((await api.accounts.get(a.account!.id, a.token.accessToken)).data.balance).toBe(0);
  });

  test.describe('idempotency', () => {
    test('replay returns the original response and does not double-debit @regression', async ({ api, setup }) => {
      const a = await setup.customer({ balance: rupees(1_000) });
      const ben = await setup.activeBeneficiary(a);
      const key = uuid();
      const body = { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(300), mode: 'IMPS' as const };
      const first = await api.transfers.create(a.token.accessToken, body, key);
      const second = await api.transfers.create(a.token.accessToken, body, key);
      expect(second.status).toBe(201);
      expect(second.headers['idempotent-replay']).toBe('true');
      expect(second.body.reference).toBe(first.body.reference);
      expect((await api.accounts.get(a.account!.id, a.token.accessToken)).data.balance).toBe(rupees(700));
    });

    test('same key with a different payload is rejected', async ({ api, setup }) => {
      const a = await setup.customer({ balance: rupees(1_000) });
      const ben = await setup.activeBeneficiary(a);
      const key = uuid();
      await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(10), mode: 'IMPS' }, key);
      expectError(await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(11), mode: 'IMPS' }, key), 422, 'IDEMPOTENCY_KEY_REUSED');
    });

    test('missing or malformed key is rejected before any processing', async ({ api, setup }) => {
      const a = await setup.customer({ balance: rupees(100) });
      const ben = await setup.activeBeneficiary(a);
      const body = { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(10), mode: 'IMPS' as const };
      expectError(await api.transfers.create(a.token.accessToken, body), 400, 'MISSING_IDEMPOTENCY_KEY');
      expectError(await api.transfers.create(a.token.accessToken, body, 'short'), 400, 'MISSING_IDEMPOTENCY_KEY');
    });

    test('a validation failure releases the key so the corrected request can reuse it', async ({ api, setup }) => {
      const a = await setup.customer({ balance: rupees(1_000) });
      const ben = await setup.activeBeneficiary(a);
      const key = uuid();
      expect((await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(0.5), mode: 'IMPS' }, key)).status).toBe(422);
      expect((await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(5), mode: 'IMPS' }, key)).status).toBe(201);
    });

    test('five concurrent submissions with one key create exactly one transaction', async ({ api, setup }) => {
      const a = await setup.customer({ balance: rupees(1_000) });
      const ben = await setup.activeBeneficiary(a);
      const key = uuid();
      const body = { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(100), mode: 'IMPS' as const };
      const results = await Promise.all(Array.from({ length: 5 }, () => api.transfers.create(a.token.accessToken, body, key)));
      const created = results.filter((r) => r.status === 201 && r.headers['idempotent-replay'] !== 'true');
      expect(created).toHaveLength(1);
      for (const r of results) expect([201, 409]).toContain(r.status);
      expect((await api.accounts.get(a.account!.id, a.token.accessToken)).data.balance).toBe(rupees(900));
      const txs = (await api.transactions.list(a.token.accessToken, { type: 'TRANSFER' })).data;
      expect(txs.total).toBe(1);
    });
  });

  test('concurrent transfers with distinct keys can never overdraw the account @regression', async ({ api, setup }) => {
    const a = await setup.customer({ balance: rupees(1_000) });
    const ben = await setup.activeBeneficiary(a);
    const attempts = await Promise.all(Array.from({ length: 8 }, () =>
      api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(300), mode: 'IMPS' }, uuid())));
    const ok = attempts.filter((r) => r.status === 201).length;
    expect(ok).toBe(3);
    expect(attempts.filter((r) => r.status === 422 && r.errorCode === 'INSUFFICIENT_FUNDS')).toHaveLength(5);
    const acc = (await api.accounts.get(a.account!.id, a.token.accessToken)).data;
    expect(acc.balance).toBe(rupees(100));
    expect((await api.testSupport.consistency(a.account!.id)).data.consistent).toBe(true);
  });

  test('daily transfer limit is enforced at the boundary', async ({ api, setup }) => {
    const a = await setup.customer({ balance: rupees(1_500_000) });
    const ben = await setup.activeBeneficiary(a);
    for (let i = 0; i < 2; i++) expect((await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(500_000), mode: 'IMPS' }, uuid())).status).toBe(201);
    expectError(await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(1), mode: 'IMPS' }, uuid()), 422, 'DAILY_LIMIT_EXCEEDED');
  });

  test('rules: inactive beneficiary, frozen source account, INTERNAL to external payee', async ({ api, setup, adminSession }) => {
    const a = await setup.customer({ balance: rupees(1_000) });
    const fresh = (await api.beneficiaries.add(a.token.accessToken, externalBeneficiary())).data;
    const base = { source_account_id: a.account!.id, beneficiary_id: fresh.id, amount: rupees(10), mode: 'IMPS' as const };
    expectError(await api.transfers.create(a.token.accessToken, base, uuid()), 409, 'BENEFICIARY_NOT_ACTIVE');
    const active = await setup.activeBeneficiary(a);
    expectError(await api.transfers.create(a.token.accessToken, { ...base, beneficiary_id: active.id, mode: 'INTERNAL' }, uuid()), 422, 'INTERNAL_REQUIRES_BANK_ACCOUNT');
    await api.accounts.setStatus(a.account!.id, adminSession.accessToken, 'FROZEN');
    expectError(await api.transfers.create(a.token.accessToken, { ...base, beneficiary_id: active.id }, uuid()), 409, 'ACCOUNT_NOT_ACTIVE');
  });

  test('ownership: cannot use another customer\'s account or beneficiary (BOLA) @security', async ({ api, setup }) => {
    const a = await setup.customer({ balance: rupees(1_000) });
    const b = await setup.customer({ balance: rupees(1_000) });
    const benA = await setup.activeBeneficiary(a);
    const benB = await setup.activeBeneficiary(b);
    expectError(await api.transfers.create(b.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: benB.id, amount: rupees(10), mode: 'IMPS' }, uuid()), 404, 'ACCOUNT_NOT_FOUND');
    expectError(await api.transfers.create(b.token.accessToken, { source_account_id: b.account!.id, beneficiary_id: benA.id, amount: rupees(10), mode: 'IMPS' }, uuid()), 404, 'BENEFICIARY_NOT_FOUND');
    expect((await api.accounts.get(a.account!.id, a.token.accessToken)).data.balance).toBe(rupees(1_000));
  });

  test.describe('input validation', () => {
    for (const [label, amount] of [['zero', 0], ['negative', -100], ['fractional minor units', 10.5], ['string', '100'], ['null', null], ['overflow', 1e15]] as const) {
      test(`amount ${label} is rejected`, async ({ api, setup }) => {
        const a = await setup.customer({ balance: rupees(100) });
        const ben = await setup.activeBeneficiary(a);
        const res = await api.client.post('/transfers', { token: a.token.accessToken, headers: { 'Idempotency-Key': uuid() },
          data: { source_account_id: a.account!.id, beneficiary_id: ben.id, amount, mode: 'IMPS' } });
        expectError(res, 422, 'VALIDATION_ERROR');
      });
    }
    test('unknown mode and over-long remarks are rejected', async ({ api, setup }) => {
      const a = await setup.customer({ balance: rupees(100) });
      const ben = await setup.activeBeneficiary(a);
      const base = { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: 1000 };
      expectError(await api.client.post('/transfers', { token: a.token.accessToken, headers: { 'Idempotency-Key': uuid() }, data: { ...base, mode: 'UPI' } }), 422, 'VALIDATION_ERROR');
      expectError(await api.client.post('/transfers', { token: a.token.accessToken, headers: { 'Idempotency-Key': uuid() }, data: { ...base, mode: 'IMPS', remarks: 'x'.repeat(141) } }), 422, 'VALIDATION_ERROR');
    });
  });

  test('admin reversal restores both balances, marks original REVERSED, and cannot be repeated @regression', async ({ api, setup, adminSession }) => {
    const a = await setup.customer({ balance: rupees(1_000) });
    const b = await setup.customer({ balance: rupees(0) });
    const ben = await setup.internalPayee(a, b);
    const tx = (await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(400), mode: 'INTERNAL' }, uuid())).data;
    expectError(await api.transfers.reverse(tx.reference, a.token.accessToken), 403, 'FORBIDDEN');
    const rev = (await api.transfers.reverse(tx.reference, adminSession.accessToken)).data;
    expect(rev.reversal.status).toBe('SUCCESS');
    expect(rev.original.status).toBe('REVERSED');
    expect((await api.accounts.get(a.account!.id, a.token.accessToken)).data.balance).toBe(rupees(1_000));
    expect((await api.accounts.get(b.account!.id, b.token.accessToken)).data.balance).toBe(0);
    await expectLedgerIntegrity(api, rev.reversal.reference, 2);
    expectError(await api.transfers.reverse(tx.reference, adminSession.accessToken), 409, 'NOT_REVERSIBLE');
  });

  test('reversal is refused when the receiver has already spent the money', async ({ api, setup, adminSession }) => {
    const a = await setup.customer({ balance: rupees(1_000) });
    const b = await setup.customer({ balance: 0 });
    const ben = await setup.internalPayee(a, b);
    const tx = (await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(400), mode: 'INTERNAL' }, uuid())).data;
    const away = await setup.activeBeneficiary(b);
    await api.transfers.create(b.token.accessToken, { source_account_id: b.account!.id, beneficiary_id: away.id, amount: rupees(399), mode: 'IMPS' }, uuid());
    expectError(await api.transfers.reverse(tx.reference, adminSession.accessToken), 409, 'REVERSAL_NOT_POSSIBLE');
  });

  test('transfer lookup is limited to the owner and staff', async ({ api, setup, adminSession }) => {
    const a = await setup.customer({ balance: rupees(100) });
    const other = await setup.customer({});
    const ben = await setup.activeBeneficiary(a);
    const tx = (await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(5), mode: 'IMPS' }, uuid())).data;
    expect((await api.transfers.get(tx.reference, a.token.accessToken)).status).toBe(200);
    expect((await api.transfers.get(tx.reference, adminSession.accessToken)).status).toBe(200);
    expectError(await api.transfers.get(tx.reference, other.token.accessToken), 404, 'TRANSACTION_NOT_FOUND');
  });
});
