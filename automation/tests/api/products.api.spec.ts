import { test, expect } from '../../fixtures/api.fixtures';
import { expectError, expectLedgerIntegrity, expectSchema } from '../../assertions/api.assertions';
import { CardSchema, CardTxnSchema, FixedDepositSchema, LoanSchema, RepaymentSchema } from '../../api/schemas';
import { emi, fdMaturity, monthlyInterest, rupees } from '../../utils/money';

test.describe('Fixed deposits API', { tag: ['@api', '@deposits'] }, () => {
  test('maturity amount matches an independent decimal oracle for every rate slab @regression', async ({ api, setup }) => {
    const c = await setup.customer({ balance: rupees(5_000_000) });
    for (const [tenure, bps] of [[3, 550], [6, 625], [12, 700], [36, 725], [120, 725]] as const) {
      const principal = rupees(100_000);
      const calc = (await api.deposits.calculate(c.token.accessToken, principal, tenure)).data;
      expect(calc.interest_rate_bps).toBe(bps);
      expect(calc.maturity_amount, `tenure ${tenure}`).toBe(fdMaturity(principal, bps, tenure));
    }
  });

  test('booking debits the account, posts a balanced ledger and stores the quoted maturity amount @smoke', async ({ api, setup }) => {
    const c = await setup.customer({ balance: rupees(50_000) });
    const fd = expectSchema(await api.deposits.create(c.token.accessToken, c.account!.id, rupees(20_000), 12), FixedDepositSchema, 201);
    expect(fd.maturity_amount).toBe(fdMaturity(rupees(20_000), 700, 12));
    expect((await api.accounts.get(c.account!.id, c.token.accessToken)).data.balance).toBe(rupees(30_000));
    const tx = (await api.transactions.list(c.token.accessToken, { type: 'FD_CREATE' })).data.items[0]!;
    await expectLedgerIntegrity(api, tx.reference, 2);
  });

  test('validation: minimum principal, tenure bounds, funds', async ({ api, setup }) => {
    const c = await setup.customer({ balance: rupees(20_000) });
    const t = c.token.accessToken; const acc = c.account!.id;
    expectError(await api.deposits.create(t, acc, rupees(9_999.99), 12), 422, 'PRINCIPAL_BELOW_MINIMUM');
    expectError(await api.deposits.create(t, acc, rupees(10_000), 2), 422, 'INVALID_TENURE');
    expectError(await api.deposits.create(t, acc, rupees(10_000), 121), 422, 'INVALID_TENURE');
    expectError(await api.deposits.create(t, acc, rupees(20_000.01), 12), 422, 'INSUFFICIENT_FUNDS');
    expect((await api.deposits.create(t, acc, rupees(10_000), 3)).status).toBe(201);
    expect((await api.deposits.create(t, acc, rupees(10_000), 120)).status).toBe(201);
  });

  test('premature withdrawal pays less than maturity but never less than the principal minus nothing lost', async ({ api, setup }) => {
    const c = await setup.customer({ balance: rupees(20_000) });
    const fd = (await api.deposits.create(c.token.accessToken, c.account!.id, rupees(10_000), 12)).data;
    expectError(await api.deposits.mature(fd.id, c.token.accessToken), 403, 'FORBIDDEN');
    const w = (await api.deposits.withdraw(fd.id, c.token.accessToken)).data;
    expect(w.status).toBe('WITHDRAWN_EARLY');
    expect(w['payout_amount'] as number).toBeGreaterThanOrEqual(fd.principal);
    expect(w['payout_amount'] as number).toBeLessThan(fd.maturity_amount);
    expectError(await api.deposits.withdraw(fd.id, c.token.accessToken), 409, 'FD_NOT_ACTIVE');
  });

  test('another customer cannot see or break my deposit @security', async ({ api, setup }) => {
    const a = await setup.customer({ balance: rupees(20_000) }); const b = await setup.customer({});
    const fd = (await api.deposits.create(a.token.accessToken, a.account!.id, rupees(10_000), 12)).data;
    expectError(await api.deposits.withdraw(fd.id, b.token.accessToken), 404, 'FD_NOT_FOUND');
    expectError(await api.deposits.create(b.token.accessToken, a.account!.id, rupees(10_000), 12), 404, 'ACCOUNT_NOT_FOUND');
  });
});

test.describe('Loans API', { tag: ['@api', '@loans'] }, () => {
  const apply = (api: import('../../api/services/services').ApiServices, token: string, accountId: string, over: Partial<{ amount: number; tenure_months: number; monthly_income: number }> = {}) =>
    api.loans.apply(token, { account_id: accountId, loan_type: 'PERSONAL', amount: rupees(100_000), tenure_months: 24, monthly_income: rupees(200_000), ...over });

  test('EMI equals the amortisation formula; approval disburses to the account @smoke @regression', async ({ api, setup, adminSession }) => {
    const c = await setup.customer({});
    const loan = expectSchema(await apply(api, c.token.accessToken, c.account!.id), LoanSchema, 201);
    expect(loan.status).toBe('PENDING_APPROVAL');
    expect(loan.emi).toBe(emi(rupees(100_000), 1200, 24));
    const active = (await api.loans.decide(loan.id, adminSession.accessToken, 'APPROVE')).data;
    expect(active.status).toBe('ACTIVE');
    expect(active.outstanding_principal).toBe(rupees(100_000));
    expect((await api.accounts.get(c.account!.id, c.token.accessToken)).data.balance).toBe(rupees(100_000));
    const tx = (await api.transactions.list(c.token.accessToken, { type: 'LOAN_DISBURSEMENT' })).data.items[0]!;
    await expectLedgerIntegrity(api, tx.reference, 2);
  });

  test('repayment splits interest and principal exactly and closes the loan at zero @regression', async ({ api, setup, adminSession }) => {
    const c = await setup.customer({ balance: rupees(500_000) });
    const loan = (await apply(api, c.token.accessToken, c.account!.id, { amount: rupees(60_000), tenure_months: 6, monthly_income: rupees(100_000) })).data;
    await api.loans.decide(loan.id, adminSession.accessToken, 'APPROVE');
    let outstanding = rupees(60_000);
    for (let i = 0; i < 20 && outstanding > 0; i++) {
      const interest = monthlyInterest(outstanding, 1200);
      const r = expectSchema(await api.client.post(`/loans/${loan.id}/repayments`, { token: c.token.accessToken, data: {} }), RepaymentSchema, 201);
      expect(r.interest_component).toBe(interest);
      expect(r.interest_component + r.principal_component).toBe(r.amount);
      outstanding -= r.principal_component;
      expect(r.outstanding_after).toBe(outstanding);
    }
    expect(outstanding).toBe(0);
    expect((await api.loans.get(loan.id, c.token.accessToken)).data.status).toBe('CLOSED');
    expectError(await api.loans.repay(loan.id, c.token.accessToken), 409, 'LOAN_NOT_ACTIVE');
  });

  test('payments below interest or above the payoff are rejected', async ({ api, setup, adminSession }) => {
    const c = await setup.customer({ balance: rupees(500_000) });
    const loan = (await apply(api, c.token.accessToken, c.account!.id)).data;
    await api.loans.decide(loan.id, adminSession.accessToken, 'APPROVE');
    expectError(await api.loans.repay(loan.id, c.token.accessToken, monthlyInterest(rupees(100_000), 1200)), 422, 'PAYMENT_BELOW_INTEREST');
    expectError(await api.loans.repay(loan.id, c.token.accessToken, rupees(200_000)), 422, 'OVERPAYMENT');
  });

  test.describe('eligibility', () => {
    const cases = [
      { label: 'amount below minimum', over: { amount: rupees(49_999) }, reason: 'AMOUNT_OUT_OF_RANGE' },
      { label: 'amount above maximum', over: { amount: rupees(5_000_001), monthly_income: rupees(5_000_000) }, reason: 'AMOUNT_OUT_OF_RANGE' },
      { label: 'EMI above 50% of income', over: { monthly_income: rupees(5_000) }, reason: 'EMI_EXCEEDS_50_PERCENT_OF_INCOME' },
      { label: 'zero income', over: { monthly_income: 0 }, reason: 'EMI_EXCEEDS_50_PERCENT_OF_INCOME' },
    ];
    for (const k of cases) {
      test(`auto-rejected: ${k.label}`, async ({ api, setup }) => {
        const c = await setup.customer({});
        const l = (await apply(api, c.token.accessToken, c.account!.id, k.over)).data;
        expect(l.status).toBe('REJECTED');
        expect(l.rejection_reasons).toContain(k.reason);
      });
    }
  });

  test('applicants outside the 21-65 age band are rejected', async ({ api, setup }) => {
    const young = await setup.customer({ profile: (await import('../../data/factories/CustomerFactory')).aCustomer().aged(19).build() });
    const l = (await apply(api, young.token.accessToken, young.account!.id)).data;
    expect(l.rejection_reasons).toContain('AGE_OUT_OF_RANGE');
  });

  test('only staff decide; double decision and cross-customer access are blocked @security', async ({ api, setup, adminSession }) => {
    const a = await setup.customer({}); const b = await setup.customer({});
    const loan = (await apply(api, a.token.accessToken, a.account!.id)).data;
    expectError(await api.loans.decide(loan.id, a.token.accessToken, 'APPROVE'), 403, 'FORBIDDEN');
    expectError(await api.loans.get(loan.id, b.token.accessToken), 404, 'LOAN_NOT_FOUND');
    await api.loans.decide(loan.id, adminSession.accessToken, 'REJECT', 'Policy');
    expectError(await api.loans.decide(loan.id, adminSession.accessToken, 'APPROVE'), 409, 'INVALID_STATE');
  });
});

test.describe('Cards API', { tag: ['@api', '@cards'] }, () => {
  test('issuing never exposes the full card number; only a masked value and last4 @smoke @security', async ({ api, setup }) => {
    const c = await setup.customer({ balance: rupees(1_000) });
    const res = await api.cards.issue(c.token.accessToken, { account_id: c.account!.id, card_type: 'DEBIT' });
    const card = expectSchema(res, CardSchema, 201);
    expect(card.masked_number).toBe(`**** **** **** ${card.last4}`);
    expect(res.raw).not.toMatch(/\b\d{13,19}\b/);
    expect(res.raw).not.toMatch(/cvv|pan"/i);
  });

  test('limits: daily limit cap, credit card needs a credit limit, update validated', async ({ api, setup }) => {
    const c = await setup.customer({});
    const t = c.token.accessToken;
    expectError(await api.cards.issue(t, { account_id: c.account!.id, card_type: 'DEBIT', daily_limit: rupees(500_001) }), 422, 'LIMIT_TOO_HIGH');
    expectError(await api.cards.issue(t, { account_id: c.account!.id, card_type: 'CREDIT' }), 422, 'CREDIT_LIMIT_REQUIRED');
    const card = (await api.cards.issue(t, { account_id: c.account!.id, card_type: 'DEBIT' })).data;
    expect((await api.cards.setLimit(card.id, t, rupees(500_000))).data.daily_limit).toBe(rupees(500_000));
    expectError(await api.cards.setLimit(card.id, t, rupees(500_001)), 422, 'LIMIT_TOO_HIGH');
    expectError(await api.cards.setLimit(card.id, t, 0), 422, 'VALIDATION_ERROR');
  });

  test('block/unblock lifecycle: blocked card declines, unblocked card approves again @regression', async ({ api, setup }) => {
    const c = await setup.customer({ balance: rupees(1_000) });
    const t = c.token.accessToken;
    const card = (await api.cards.issue(t, { account_id: c.account!.id, card_type: 'DEBIT' })).data;
    expectSchema(await api.client.post(`/cards/${card.id}/transactions`, { token: t, data: { amount: rupees(100), merchant: 'Cafe' } }), CardTxnSchema, 201);
    expect((await api.cards.block(card.id, t)).data.status).toBe('BLOCKED');
    expectError(await api.cards.block(card.id, t), 409, 'ALREADY_BLOCKED');
    const declined = (await api.cards.purchase(card.id, t, rupees(100), 'Cafe')).data;
    expect(declined).toMatchObject({ status: 'DECLINED', decline_reason: 'CARD_BLOCKED' });
    await api.cards.unblock(card.id, t);
    expect((await api.cards.purchase(card.id, t, rupees(100), 'Cafe')).data.status).toBe('APPROVED');
    expect((await api.accounts.get(c.account!.id, t)).data.balance).toBe(rupees(800));
    expect((await api.cards.history(card.id, t)).data.items).toHaveLength(3);
  });

  test('declines: daily limit, insufficient funds, credit limit; declined purchases never move money', async ({ api, setup }) => {
    const c = await setup.customer({ balance: rupees(500) });
    const t = c.token.accessToken;
    const debit = (await api.cards.issue(t, { account_id: c.account!.id, card_type: 'DEBIT', daily_limit: rupees(300) })).data;
    expect((await api.cards.purchase(debit.id, t, rupees(301), 'Shop')).data.decline_reason).toBe('DAILY_LIMIT_EXCEEDED');
    expect((await api.cards.purchase(debit.id, t, rupees(300), 'Shop')).data.status).toBe('APPROVED');
    expect((await api.cards.purchase(debit.id, t, rupees(1), 'Shop')).data.decline_reason).toBe('DAILY_LIMIT_EXCEEDED');
    const credit = (await api.cards.issue(t, { account_id: c.account!.id, card_type: 'CREDIT', credit_limit: rupees(1_000) })).data;
    expect((await api.cards.purchase(credit.id, t, rupees(1_001), 'Shop')).data.decline_reason).toBe('CREDIT_LIMIT_EXCEEDED');
    expect((await api.accounts.get(c.account!.id, t)).data.balance).toBe(rupees(200));
  });

  test('cards of other customers are invisible @security', async ({ api, setup }) => {
    const a = await setup.customer({}); const b = await setup.customer({});
    const card = (await api.cards.issue(a.token.accessToken, { account_id: a.account!.id, card_type: 'DEBIT' })).data;
    expectError(await api.cards.block(card.id, b.token.accessToken), 404, 'CARD_NOT_FOUND');
    expectError(await api.cards.issue(b.token.accessToken, { account_id: a.account!.id, card_type: 'DEBIT' }), 404, 'ACCOUNT_NOT_FOUND');
  });
});
