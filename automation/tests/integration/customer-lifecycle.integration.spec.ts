import { test, expect } from '../../fixtures/api.fixtures';
import { expectLedgerIntegrity } from '../../assertions/api.assertions';
import { emi, fdMaturity, rupees } from '../../utils/money';
import { uuid } from '../../utils/ids';

test.describe('Cross-layer customer lifecycle (API + DB)', { tag: ['@integration', '@regression'] }, () => {
  test('a customer\'s whole banking life leaves a consistent ledger, consistent balances and a complete audit trail @smoke', async ({ api, db, setup, adminSession }) => {
    const alice = await setup.customer({ balance: rupees(500_000) });
    const bob = await setup.customer({ balance: rupees(20_000) });
    const at = alice.token.accessToken; const bt = bob.token.accessToken;

    // 1. transfers both ways
    const toBob = await setup.internalPayee(alice, bob); const toAlice = await setup.internalPayee(bob, alice);
    const t1 = (await api.transfers.create(at, { source_account_id: alice.account!.id, beneficiary_id: toBob.id, amount: rupees(25_000), mode: 'INTERNAL' }, uuid())).data;
    const t2 = (await api.transfers.create(bt, { source_account_id: bob.account!.id, beneficiary_id: toAlice.id, amount: rupees(5_000), mode: 'INTERNAL' }, uuid())).data;
    // 2. products
    const fd = (await api.deposits.create(at, alice.account!.id, rupees(100_000), 24)).data;
    expect(fd.maturity_amount).toBe(fdMaturity(rupees(100_000), 700, 24));
    const loan = (await api.loans.apply(bt, { account_id: bob.account!.id, loan_type: 'PERSONAL', amount: rupees(60_000), tenure_months: 12, monthly_income: rupees(150_000) })).data;
    expect(loan.emi).toBe(emi(rupees(60_000), 1200, 12));
    await api.loans.decide(loan.id, adminSession.accessToken, 'APPROVE');
    const rep = (await api.loans.repay(loan.id, bt)).data;
    const card = (await api.cards.issue(at, { account_id: alice.account!.id, card_type: 'DEBIT' })).data;
    const purchase = (await api.cards.purchase(card.id, at, rupees(2_500), 'Grocer')).data;
    expect(purchase.status).toBe('APPROVED');

    // 3. expected balances computed independently of the system under test
    const aliceExpected = rupees(500_000) - rupees(25_000) + rupees(5_000) - rupees(100_000) - rupees(2_500);
    const bobExpected = rupees(20_000) + rupees(25_000) - rupees(5_000) + rupees(60_000) - rep.amount;
    expect((await api.accounts.get(alice.account!.id, at)).data.balance).toBe(aliceExpected);
    expect((await api.accounts.get(bob.account!.id, bt)).data.balance).toBe(bobExpected);

    // 4. every account agrees with its ledger; every transaction balances
    for (const acc of [alice.account!, bob.account!]) {
      expect((await api.testSupport.consistency(acc.id)).data.consistent).toBe(true);
      expect(await db.ledger.balanceOf(acc.id)).toBe((await db.accounts.byId(acc.id))!.balance);
    }
    for (const ref of [t1.reference, t2.reference]) await expectLedgerIntegrity(api, ref, 2);

    // 5. statements reconcile (opening deposit + all movements = closing balance)
    for (const [token, acc, expected] of [[at, alice.account!, aliceExpected], [bt, bob.account!, bobExpected]] as const) {
      const st = (await api.accounts.statement(acc.id, token)).data as { closing_balance: number; entries: { direction: string; amount: number }[] };
      expect(st.entries.reduce((s, e) => s + (e.direction === 'CREDIT' ? e.amount : -e.amount), 0)).toBe(expected);
    }

    // 6. history visibility is symmetric for the internal transfer
    const bobSeesT1 = (await api.transactions.list(bt, { q: t1.reference })).data.items[0]!;
    expect(bobSeesT1.direction).toBe('CREDIT');

    // 7. audit trail covers every state-changing step for this customer
    const actions = new Set((await db.audit.where({ actor_id: alice.token.userId })).map((a) => a.action));
    for (const a of ['CUSTOMER_REGISTERED', 'LOGIN_SUCCESS', 'TRANSFER_COMPLETED', 'FD_CREATED', 'CARD_ISSUED', 'CARD_TXN_APPROVED']) expect(actions, a).toContain(a);
  });

  test('money is conserved across reversal: reverse a transfer and every balance returns to the pre-transfer state', async ({ api, setup, adminSession }) => {
    const a = await setup.customer({ balance: rupees(1_000) }); const b = await setup.customer({ balance: rupees(250) });
    const ben = await setup.internalPayee(a, b);
    const tx = (await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(400), mode: 'INTERNAL' }, uuid())).data;
    await api.transfers.reverse(tx.reference, adminSession.accessToken);
    expect((await api.accounts.get(a.account!.id, a.token.accessToken)).data.balance).toBe(rupees(1_000));
    expect((await api.accounts.get(b.account!.id, b.token.accessToken)).data.balance).toBe(rupees(250));
    expect((await api.testSupport.consistency(a.account!.id)).data.consistent).toBe(true);
    expect((await api.testSupport.consistency(b.account!.id)).data.consistent).toBe(true);
  });

  test('parallel traffic from two customers never corrupts either ledger (50 mixed operations)', async ({ api, setup }) => {
    const a = await setup.customer({ balance: rupees(100_000) }); const b = await setup.customer({ balance: rupees(100_000) });
    const toB = await setup.internalPayee(a, b); const toA = await setup.internalPayee(b, a);
    const ops = Array.from({ length: 50 }, (_, i) => i % 2 === 0
      ? api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: toB.id, amount: rupees(100 + i), mode: 'INTERNAL' }, uuid())
      : api.transfers.create(b.token.accessToken, { source_account_id: b.account!.id, beneficiary_id: toA.id, amount: rupees(50 + i), mode: 'INTERNAL' }, uuid()));
    const results = await Promise.all(ops);
    expect(results.every((r) => r.status === 201)).toBe(true);
    const balA = (await api.accounts.get(a.account!.id, a.token.accessToken)).data.balance;
    const balB = (await api.accounts.get(b.account!.id, b.token.accessToken)).data.balance;
    expect(balA + balB).toBe(rupees(200_000));
    expect((await api.testSupport.consistency(a.account!.id)).data.consistent).toBe(true);
    expect((await api.testSupport.consistency(b.account!.id)).data.consistent).toBe(true);
  });
});
