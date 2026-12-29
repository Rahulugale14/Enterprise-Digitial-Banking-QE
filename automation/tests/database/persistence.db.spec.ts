import { test, expect } from '../../fixtures/api.fixtures';
import { aCustomer } from '../../data/factories/CustomerFactory';
import { rupees } from '../../utils/money';
import { uuid } from '../../utils/ids';
import { eventually } from '../../utils/wait';

test.describe('Database integrity', { tag: ['@database', '@regression'] }, () => {
  test('registration persists a PENDING customer, hashed credentials and no plaintext secrets @smoke', async ({ api, db, setup }) => {
    const p = aCustomer().build();
    await api.customers.register(p); setup.created.push(p.email);
    const customer = await db.customers.byEmail(p.email);
    expect(customer).toMatchObject({ status: 'PENDING_KYC', kyc_status: 'NOT_SUBMITTED', national_id_stored: true });
    const user = await db.users.byUsername(p.email);
    expect(user?.password_hash_scheme).toBe('argon2id');
    expect(user?.roles).toEqual(['CUSTOMER']);
    expect(user?.customer_id).toBe(customer?.id);
    expect(JSON.stringify([customer, user])).not.toContain(p.password);
  });

  test('duplicate registration leaves exactly one customer and one user row', async ({ api, db, setup }) => {
    const p = aCustomer().build();
    await api.customers.register(p); setup.created.push(p.email);
    await Promise.all([api.customers.register(p), api.customers.register(p), api.customers.register(p)]);
    expect(await db.customers.count({ email: p.email })).toBe(1);
    expect(await db.users.count({ username: p.email })).toBe(1);
  });

  test('KYC uploads store metadata and a SHA-256 only, never file content', async ({ db, setup }) => {
    const c = await setup.customer({ approved: false, kyc: true });
    const docs = await db.kycDocuments.where({ customer_id: c.customerId });
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ document_type: 'PAN', content_type: 'application/pdf', status: 'SUBMITTED' });
    expect(String(docs[0]!['sha256'])).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.keys(docs[0]!)).not.toEqual(expect.arrayContaining(['content', 'data', 'bytes', 'file']));
  });

  test('approval flips customer and document state atomically and creates exactly one default account', async ({ db, setup }) => {
    const c = await setup.customer({ approved: true });
    expect(await db.customers.byId(c.customerId)).toMatchObject({ status: 'ACTIVE', kyc_status: 'VERIFIED' });
    expect((await db.kycDocuments.where({ customer_id: c.customerId })).every((d) => d['status'] === 'VERIFIED')).toBe(true);
    expect(await db.accounts.forCustomer(c.customerId)).toHaveLength(1);
  });

  test('a transfer writes one transaction, a balanced ledger pair, matching balances and an audit record @smoke', async ({ api, db, setup }) => {
    const a = await setup.customer({ balance: rupees(1_000) });
    const ben = await setup.activeBeneficiary(a);
    const tx = (await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(250), mode: 'IMPS', remarks: 'db check' }, uuid())).data;
    const row = await db.transactions.byReference(tx.reference);
    expect(row).toMatchObject({ status: 'SUCCESS', amount: rupees(250), type: 'TRANSFER', source_account_id: a.account!.id });
    const entries = await db.ledger.forTransaction(row!.id);
    expect(entries).toHaveLength(2);
    const [debit, credit] = [entries.find((e) => e.direction === 'DEBIT')!, entries.find((e) => e.direction === 'CREDIT')!];
    expect(debit.amount).toBe(credit.amount);
    expect(debit.account_id).toBe(a.account!.id);
    expect(debit.balance_after).toBe(rupees(750));
    expect((await db.accounts.byId(a.account!.id))!.balance).toBe(await db.ledger.balanceOf(a.account!.id));
    const audit = (await db.audit.forEntity(row!.id)).map((x) => x.action);
    expect(audit).toContain('TRANSFER_COMPLETED');
  });

  test('a failed transfer persists a FAILED transaction with a reason and zero ledger rows', async ({ api, db, setup }) => {
    const a = await setup.customer({ balance: rupees(10) });
    const ben = await setup.activeBeneficiary(a);
    const res = await api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(11), mode: 'IMPS' }, uuid());
    const ref = (res.body as unknown as { error: { details: { reference: string } } }).error.details.reference;
    const row = await db.transactions.byReference(ref);
    expect(row).toMatchObject({ status: 'FAILED', failure_reason: 'INSUFFICIENT_FUNDS' });
    expect(await db.ledger.forTransaction(row!.id)).toHaveLength(0);
    expect((await db.accounts.byId(a.account!.id))!.balance).toBe(rupees(10));
  });

  test('idempotency: concurrent duplicates leave one transaction row carrying the key and one DONE idempotency record', async ({ api, db, setup }) => {
    const a = await setup.customer({ balance: rupees(500) });
    const ben = await setup.activeBeneficiary(a);
    const key = uuid();
    await Promise.all(Array.from({ length: 6 }, () => api.transfers.create(a.token.accessToken, { source_account_id: a.account!.id, beneficiary_id: ben.id, amount: rupees(50), mode: 'IMPS' }, key)));
    const rec = await eventually(async () => { const r = await db.idempotency.where({ customer_id: a.customerId, key }); return r.length === 1 && r[0]!.state === 'DONE' ? r : null; }, { message: 'idempotency record DONE' });
    expect(rec).toHaveLength(1);
    expect(await db.transactions.count({ idempotency_key: key })).toBe(1);
    expect((await db.accounts.byId(a.account!.id))!.balance).toBe(rupees(450));
  });

  test('beneficiary uniqueness is enforced at the data layer (concurrent duplicate adds)', async ({ api, db, setup }) => {
    const c = await setup.customer({});
    const b = { name: 'Dup Payee', account_number: 'EXT9876543210', ifsc: 'HDFC0001234' };
    const rs = await Promise.all(Array.from({ length: 5 }, () => api.beneficiaries.add(c.token.accessToken, b)));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await db.beneficiaries.count({ customer_id: c.customerId })).toBe(1);
  });

  test('cards never persist a full PAN, CVV or expiry-plus-number combination @security', async ({ api, db, setup }) => {
    const c = await setup.customer({});
    const card = (await api.cards.issue(c.token.accessToken, { account_id: c.account!.id, card_type: 'DEBIT' })).data;
    const row = await db.cards.byId(card.id);
    expect(row?.['last4']).toBe(card.last4);
    expect(JSON.stringify(row)).not.toMatch(/\b\d{13,19}\b/);
    expect(Object.keys(row!).map((k) => k.toLowerCase())).not.toEqual(expect.arrayContaining(['cvv']));
  });

  test('logout persists session revocation', async ({ api, db, setup }) => {
    const c = await setup.customer({ approved: false });
    const before = (await db.sessions.where({ user_id: c.token.userId })).filter((s) => s['revoked'] === false);
    expect(before).toHaveLength(1);
    await api.auth.logout(c.token.accessToken);
    expect((await db.sessions.where({ user_id: c.token.userId })).every((s) => s['revoked'] === true)).toBe(true);
  });

  test('FD and loan rows carry consistent money fields', async ({ api, db, setup, adminSession }) => {
    const c = await setup.customer({ balance: rupees(300_000) });
    const fd = (await api.deposits.create(c.token.accessToken, c.account!.id, rupees(50_000), 12)).data;
    expect(await db.fixedDeposits.byId(fd.id)).toMatchObject({ principal: rupees(50_000), maturity_amount: fd.maturity_amount, status: 'ACTIVE' });
    const loan = (await api.loans.apply(c.token.accessToken, { account_id: c.account!.id, loan_type: 'PERSONAL', amount: rupees(100_000), tenure_months: 12, monthly_income: rupees(200_000) })).data;
    await api.loans.decide(loan.id, adminSession.accessToken, 'APPROVE');
    await api.loans.repay(loan.id, c.token.accessToken);
    const rep = (await db.loanRepayments.where({ loan_id: loan.id }))[0]!;
    const row = (await db.loans.byId(loan.id))!;
    expect(rep['interest_component'] as number + (rep['principal_component'] as number)).toBe(rep['amount']);
    expect(row['outstanding_principal']).toBe(rupees(100_000) - (rep['principal_component'] as number));
  });

  test('audit log is append-only: earlier rows are never altered or removed by later activity', async ({ api, db, setup }) => {
    const c = await setup.customer({ approved: false });
    const snapshot = await db.audit.where({ actor_id: c.token.userId });
    expect(snapshot.length).toBeGreaterThan(0);
    await api.auth.login(c.email, 'Wrong#Pass12345'); await api.auth.logout(c.token.accessToken);
    const after = await db.audit.where({ actor_id: c.token.userId });
    expect(after.length).toBeGreaterThan(snapshot.length);
    for (const row of snapshot) expect(after.find((r) => r.id === row.id)).toEqual(row);
  });

  test('audit rows never contain passwords, OTPs or tokens', async ({ api, db, setup }) => {
    const c = await setup.customer({ approved: false });
    await api.auth.login(c.email, 'Wrong#Pass12345');
    const rows = JSON.stringify(await db.audit.where({ actor_id: c.token.userId }));
    for (const secret of ['Wrong#Pass12345', c.password, c.token.accessToken, c.token.refreshToken]) expect(rows).not.toContain(secret);
  });

  test('test cleanup removes every dependent row for a customer (and only that customer)', async ({ api, db, setup }) => {
    const keep = await setup.customer({ balance: rupees(100) });
    const gone = await setup.customer({ balance: rupees(100) });
    const ben = await setup.activeBeneficiary(gone);
    await api.transfers.create(gone.token.accessToken, { source_account_id: gone.account!.id, beneficiary_id: ben.id, amount: rupees(10), mode: 'IMPS' }, uuid());
    await api.cards.issue(gone.token.accessToken, { account_id: gone.account!.id, card_type: 'DEBIT' });
    expect((await api.testSupport.cleanup(gone.email)).data.deleted_customers).toBe(1);
    expect(await db.customers.count({ id: gone.customerId })).toBe(0);
    for (const repo of [db.accounts, db.beneficiaries, db.cards, db.kycDocuments]) expect(await repo.count({ customer_id: gone.customerId })).toBe(0);
    expect(await db.users.count({ username: gone.email })).toBe(0);
    expect(await db.customers.count({ id: keep.customerId })).toBe(1);
    expect(await db.accounts.count({ customer_id: keep.customerId })).toBe(1);
  });
});
