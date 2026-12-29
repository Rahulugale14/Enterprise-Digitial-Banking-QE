import { test, expect } from '../../fixtures/ui.fixtures';
import { externalBeneficiary } from '../../data/factories/BeneficiaryFactory';
import { rupees } from '../../utils/money';
import { uuid } from '../../utils/ids';
import { readFile } from 'node:fs/promises';

test.describe('Beneficiaries (UI)', { tag: ['@ui', '@beneficiaries'] }, () => {
  test('add and verify a payee; status moves ADDED -> VERIFIED @smoke', async ({ pages, ui, setup }) => {
    const c = await setup.customer({});
    const b = externalBeneficiary();
    await ui.customer(c);
    await pages.beneficiaries.open();
    await pages.beneficiaries.add(b);
    await pages.beneficiaries.toast.expectSuccess('Beneficiary added');
    await pages.beneficiaries.expectStatus(b.name, 'ADDED');
    await pages.beneficiaries.verify(b.name);
    await pages.beneficiaries.expectStatus(b.name, 'VERIFIED');
  });

  test('duplicate and invalid payees show server messages', async ({ pages, ui, setup }) => {
    const c = await setup.customer({});
    const b = externalBeneficiary();
    await ui.customer(c);
    await pages.beneficiaries.open();
    await pages.beneficiaries.add(b);
    await pages.beneficiaries.toast.expectSuccess('Beneficiary added');
    await expect(pages.page.getByTestId('ben-name')).toHaveValue('');
    await pages.beneficiaries.add(b);
    await pages.beneficiaries.expectError('already exists');
    await pages.beneficiaries.add({ ...externalBeneficiary(), ifsc: 'bad' });
    await pages.beneficiaries.expectError(/validation failed/i);
  });

  test('native confirm dialog: dismiss keeps the payee, accept deletes it', async ({ pages, ui, setup }) => {
    const c = await setup.customer({});
    const b = externalBeneficiary();
    await ui.customer(c);
    await pages.beneficiaries.open();
    await pages.beneficiaries.add(b);
    await pages.beneficiaries.deleteDismissingDialog(b.name);
    await pages.beneficiaries.table().expectRowWithText(b.name);
    await pages.beneficiaries.deleteAcceptingDialog(b.name);
    await expect(pages.page.getByTestId('no-beneficiaries')).toBeVisible();
  });

  test('payee list is scoped to the signed-in customer', async ({ pages, ui, setup }) => {
    const a = await setup.customer({}); const b = await setup.customer({});
    const mine = externalBeneficiary(); await setup.activeBeneficiary(a, mine);
    await ui.customer(b);
    await pages.beneficiaries.open();
    await expect(pages.page.getByTestId('no-beneficiaries')).toBeVisible();
  });
});

test.describe('Transaction history (UI)', { tag: ['@ui', '@history'] }, () => {
  test('filters, pagination and the details dialog behave @regression', async ({ pages, ui, setup, api }) => {
    const c = await setup.customer({ balance: rupees(10_000) });
    const ben = await setup.activeBeneficiary(c);
    const refs: string[] = [];
    for (const amt of [10, 20, 30, 40, 50, 60]) refs.push((await api.transfers.create(c.token.accessToken, { source_account_id: c.account!.id, beneficiary_id: ben.id, amount: rupees(amt), mode: 'IMPS' }, uuid())).data.reference);
    await ui.customer(c);
    await pages.transactions.open();
    await pages.transactions.expectTotal(7);
    await pages.transactions.table().expectRowCount(5);
    await pages.transactions.pagination.expectPage(1, 2);
    await pages.transactions.pagination.goNext();
    await pages.transactions.pagination.expectPage(2, 2);
    await pages.transactions.table().expectRowCount(2);

    await pages.transactions.filter({ reference: refs[3]! });
    await pages.transactions.expectTotal(1);
    await pages.transactions.filter({ reference: '', min: '25', max: '45' });
    await pages.transactions.expectTotal(2);
    await pages.transactions.filter({ min: '', max: '', status: 'FAILED' });
    await pages.transactions.expectEmpty();

    await pages.transactions.filter({ status: '', reference: refs[0]! });
    await pages.transactions.openDetails(refs[0]!);
    await pages.transactions.details().expectOpen();
    await expect(pages.page.getByTestId('detail-status')).toHaveText('SUCCESS');
    await pages.transactions.details().dismissWithEscape();
    await expect(pages.page.getByTestId('txn-details').first()).toBeFocused();
  });

  test('statement CSV downloads with the right file name and header', async ({ pages, ui, setup }) => {
    const c = await setup.customer({ balance: rupees(10) });
    await ui.customer(c);
    await pages.accounts.open();
    const download = await pages.accounts.downloadStatement(c.account!.account_number);
    expect(download.suggestedFilename()).toBe(`statement-${c.account!.account_number}.csv`);
    const path = await download.path();
    expect((await readFile(path, 'utf8')).split(/\r?\n/)[0]).toBe('date,reference,direction,amount_minor,balance_after_minor');
  });

  test('empty history is an explicit empty state, not a blank table', async ({ pages, ui, setup }) => {
    const c = await setup.customer({});
    await ui.customer(c);
    await pages.transactions.open();
    await pages.transactions.expectEmpty();
  });
});
