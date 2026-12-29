import { test, expect } from '../../fixtures/ui.fixtures';
import { fdMaturity, rupees } from '../../utils/money';
import { config } from '../../config';

test.describe('Fixed deposits (UI)', { tag: ['@ui', '@deposits'] }, () => {
  test('calculator matches the independent decimal oracle and the booking appears in the table @smoke', async ({ pages, ui, setup }) => {
    const c = await setup.customer({ balance: rupees(100_000) });
    await ui.customer(c);
    await pages.deposits.open();
    await pages.deposits.fillForm('50000', '12');
    await pages.deposits.calculate();
    await pages.deposits.expectCalculatedMaturity(fdMaturity(rupees(50_000), 700, 12));
    await pages.deposits.create();
    await pages.deposits.toast.expectSuccess('Fixed deposit created');
    await pages.deposits.table().expectRowCount(1);
    await expect(pages.deposits.table().rows().first()).toContainText('7.00%');
  });

  test('Shadow DOM rate card is readable through open-shadow piercing', async ({ pages, ui, setup }) => {
    const c = await setup.customer({});
    await ui.customer(c);
    await pages.deposits.open();
    await expect(pages.deposits.rates()).toHaveText(['5.50%', '6.25%', '7.00%', '7.25%']);
  });

  test('minimum principal error is shown', async ({ pages, ui, setup }) => {
    const c = await setup.customer({ balance: rupees(100_000) });
    await ui.customer(c);
    await pages.deposits.open();
    await pages.deposits.fillForm('9999', '12');
    await pages.deposits.create();
    await pages.deposits.expectError('Minimum principal');
  });
});

test.describe('Loans (UI)', { tag: ['@ui', '@loans'] }, () => {
  test('ineligible application is rejected with reasons shown', async ({ pages, ui, setup }) => {
    const c = await setup.customer({});
    await ui.customer(c);
    await pages.loans.open();
    await pages.loans.apply({ amount: '100000', tenure: '24', income: '5000' });
    await pages.loans.expectStatusOfFirst('REJECTED');
    await expect(pages.page.getByTestId('loan-reasons')).toContainText('EMI_EXCEEDS_50_PERCENT_OF_INCOME');
  });

  test('apply -> staff approves in the admin UI -> EMI payment reduces the outstanding amount @regression', async ({ pages, setup, authFlow }) => {
    const c = await setup.customer({ balance: rupees(10_000) });
    await authFlow.login(c.email, c.password, /\/$/);
    await pages.loans.open();
    await pages.loans.apply({ amount: '100000', tenure: '24', income: '200000' });
    await pages.loans.expectStatusOfFirst('PENDING_APPROVAL');
    await pages.page.getByTestId('logout-button').click();
    await authFlow.login(config.credentials.admin.username, config.credentials.admin.password, /\/admin$/);
    await pages.admin.openTab('approvals');
    await pages.admin.approveLoan();
    await pages.admin.toast.expectSuccess('Loan approved');
    await pages.page.getByTestId('logout-button').click();
    await authFlow.login(c.email, c.password, /\/$/);
    await pages.loans.open();
    await pages.loans.expectStatusOfFirst('ACTIVE');
    const before = await pages.page.getByTestId('loan-outstanding').first().innerText();
    await pages.loans.payEmi();
    await pages.loans.toast.expectSuccess('EMI paid');
    await expect(pages.page.getByTestId('loan-outstanding').first()).not.toHaveText(before);
  });
});

test.describe('Cards (UI)', { tag: ['@ui', '@cards'] }, () => {
  test('issue, mask, block, unblock and change limit @smoke', async ({ pages, ui, setup }) => {
    const c = await setup.customer({ balance: rupees(100) });
    await ui.customer(c);
    await pages.cards.open();
    await pages.cards.issue('DEBIT');
    await pages.cards.toast.expectSuccess('Card issued');
    await pages.cards.expectMaskedNumber();
    await pages.cards.blockFirst();
    await pages.cards.expectFirstStatus('BLOCKED');
    await pages.cards.unblockFirst();
    await pages.cards.expectFirstStatus('ACTIVE');
    await pages.cards.setLimitOfFirst('25000');
    await expect(pages.page.getByTestId('card-limit').first()).toHaveText('₹25,000.00');
  });

  test('limit above the cap is refused with the server message', async ({ pages, ui, setup }) => {
    const c = await setup.customer({});
    await ui.customer(c);
    await pages.cards.open();
    await pages.cards.issue('DEBIT');
    await pages.cards.setLimitOfFirst('500001');
    await expect(pages.page.getByTestId('card-error')).toContainText('exceeds maximum');
  });

  test('the full card number never appears anywhere in the page', async ({ pages, ui, setup, page }) => {
    const c = await setup.customer({});
    await ui.customer(c);
    await pages.cards.open();
    await pages.cards.issue('DEBIT');
    await pages.cards.expectMaskedNumber();
    expect(await page.content()).not.toMatch(/\b\d{13,19}\b/);
  });
});
