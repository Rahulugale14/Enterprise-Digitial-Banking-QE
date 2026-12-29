import { test, expect } from '../../fixtures/ui.fixtures';
import { TransferWorkflow } from '../../workflows/UiWorkflows';
import { externalBeneficiary } from '../../data/factories/BeneficiaryFactory';
import { rupees, formatInr } from '../../utils/money';
import { config } from '../../config';

test.describe('Fund transfer (UI)', { tag: ['@ui', '@transfers'] }, () => {
  test('IMPS transfer end-to-end with confirmation step, then DB/ledger proof @smoke @regression @cross-browser', async ({ pages, ui, setup, api, db }) => {
    const c = await setup.customer({ balance: rupees(5_000) });
    const input = externalBeneficiary();
    const ben = await setup.activeBeneficiary(c, input);
    await ui.customer(c);
    const ref = await new TransferWorkflow(pages).transfer({ beneficiary: input, mode: 'IMPS', amount: '1250.75', amountMinor: rupees(1250.75), remarks: 'ui transfer' });
    expect(ref).toMatch(/^TXN\d{15}$/);
    await pages.dashboard.open();
    await pages.dashboard.expectBalance(rupees(3_749.25));
    const row = await db.transactions.byReference(ref);
    expect(row).toMatchObject({ status: 'SUCCESS', amount: rupees(1250.75) });
    expect((await db.ledger.forTransaction(row!.id))).toHaveLength(2);
    expect((await api.accounts.get(c.account!.id, c.token.accessToken)).data.balance).toBe(rupees(3_749.25));
    void ben;
  });

  test('insufficient funds shows the error with a reference and leaves the balance untouched', async ({ pages, ui, setup }) => {
    const c = await setup.customer({ balance: rupees(100) });
    const input = externalBeneficiary();
    await setup.activeBeneficiary(c, input);
    await ui.customer(c);
    await pages.transfer.open();
    await pages.transfer.fill({ beneficiary: input, mode: 'IMPS', amount: '100.01' });
    await pages.transfer.review(); await pages.transfer.confirm();
    await pages.transfer.expectError(/Insufficient balance \(reference TXN\d+\)/);
    await pages.dashboard.open();
    await pages.dashboard.expectBalance(rupees(100));
  });

  test('client-side amount validation blocks review (no request is sent)', async ({ pages, ui, setup, page }) => {
    const c = await setup.customer({ balance: rupees(100) });
    await setup.activeBeneficiary(c);
    await ui.customer(c);
    let posted = false;
    await page.route('**/api/v1/transfers', (r) => { posted = true; void r.continue(); });
    await pages.transfer.open();
    for (const bad of ['', 'abc', '-5', '10.999', '1e3', '0']) {
      await pages.transfer.fill({ mode: 'IMPS', amount: bad });
      await pages.transfer.review();
      await pages.transfer.expectError(/valid amount/);
    }
    expect(posted).toBe(false);
  });

  test('double-clicking Confirm cannot double-debit (idempotency key per review)', async ({ pages, ui, setup, api }) => {
    const c = await setup.customer({ balance: rupees(1_000) });
    const input = externalBeneficiary();
    await setup.activeBeneficiary(c, input);
    await ui.customer(c);
    await pages.transfer.open();
    await pages.transfer.fill({ beneficiary: input, mode: 'IMPS', amount: '300' });
    await pages.transfer.review();
    await pages.page.getByTestId('transfer-confirm').dblclick();
    await pages.transfer.expectSuccess();
    expect((await api.accounts.get(c.account!.id, c.token.accessToken)).data.balance).toBe(rupees(700));
  });

  test('a server error is surfaced without losing the form context (mocked 500)', async ({ pages, ui, setup, page }) => {
    const c = await setup.customer({ balance: rupees(100) });
    const input = externalBeneficiary();
    await setup.activeBeneficiary(c, input);
    await ui.customer(c);
    await page.route('**/api/v1/transfers', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'INTERNAL', message: 'Something went wrong', details: null }, correlation_id: 'x' }) }));
    await pages.transfer.open();
    await pages.transfer.fill({ beneficiary: input, mode: 'IMPS', amount: '10' });
    await pages.transfer.review(); await pages.transfer.confirm();
    await pages.transfer.expectError('Something went wrong');
    await expect(page.getByTestId('transfer-amount-input')).toHaveValue('10');
  });

  test('NEFT shows PENDING and the admin settlement queue completes it', async ({ pages, ui, setup, authFlow, api, adminSession }) => {
    const c = await setup.customer({ balance: rupees(2_000) });
    const input = externalBeneficiary();
    await setup.activeBeneficiary(c, input);
    await ui.customer(c);
    await pages.transfer.open();
    await pages.transfer.fill({ beneficiary: input, mode: 'NEFT', amount: '500' });
    await pages.transfer.review(); await pages.transfer.confirm();
    await expect(pages.page.getByTestId('transfer-status')).toHaveText('PENDING');
    const ref = await pages.transfer.reference();
    await pages.page.getByTestId('logout-button').click();
    await authFlow.login(config.credentials.admin.username, config.credentials.admin.password, /\/admin$/);
    await pages.admin.openTab('approvals');
    await pages.admin.settleFirst();
    await pages.admin.toast.expectSuccess('Settled');
    expect((await api.transfers.get(ref, adminSession.accessToken)).data.status).toBe('SUCCESS');
  });

  test('the form is fully operable by keyboard and has accessible names', async ({ pages, ui, setup, page }) => {
    const c = await setup.customer({ balance: rupees(100) });
    await setup.activeBeneficiary(c);
    await ui.customer(c);
    await pages.transfer.open();
    for (const label of ['From account', 'Beneficiary', 'Transfer mode', 'Amount (INR)', 'Remarks']) await expect(page.getByLabel(label)).toBeVisible();
    await page.getByLabel('Amount (INR)').focus();
    await page.keyboard.type('12');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('transfer-confirmation')).toBeVisible();
    await expect(page.getByTestId('confirm-amount')).toHaveText(formatInr(rupees(12)));
  });
});
