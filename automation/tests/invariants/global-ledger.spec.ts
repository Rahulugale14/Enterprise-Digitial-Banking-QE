import { test, expect } from '../../fixtures/api.fixtures';

// Runs LAST and alone (no concurrent writers), so whole-system invariants can be asserted exactly.
test.describe('Global ledger invariants', { tag: ['@api', '@invariants', '@regression'] }, () => {
  test('every account (customer and system) matches its ledger; all balances net to zero; every transaction balances', async ({ api }) => {
    const accounts = (await api.testSupport.dbQuery('accounts', {}, 1000)).data.items as { id: string; balance: number; is_system: boolean }[];
    const ledger = (await api.testSupport.dbQuery('ledger', {}, 1000)).data.items as { transaction_id: string; account_id: string; direction: string; amount: number }[];
    expect(accounts.length).toBeGreaterThan(0);
    const derived = new Map<string, number>();
    const byTx = new Map<string, number>();
    for (const e of ledger) {
      const signed = e.direction === 'CREDIT' ? e.amount : -e.amount;
      derived.set(e.account_id, (derived.get(e.account_id) ?? 0) + signed);
      byTx.set(e.transaction_id, (byTx.get(e.transaction_id) ?? 0) + signed);
    }
    const drift = accounts.filter((a) => (derived.get(a.id) ?? 0) !== a.balance).map((a) => `${a.id}: stored ${a.balance} vs ledger ${derived.get(a.id) ?? 0}`);
    expect(drift, 'accounts whose stored balance differs from the ledger').toEqual([]);
    expect(accounts.reduce((s, a) => s + a.balance, 0), 'double-entry: all balances must net to zero').toBe(0);
    expect([...byTx.entries()].filter(([, net]) => net !== 0).map(([id]) => id), 'unbalanced transactions').toEqual([]);
    expect(accounts.filter((a) => !a.is_system && a.balance < 0).map((a) => a.id), 'negative customer balances').toEqual([]);
  });
});
