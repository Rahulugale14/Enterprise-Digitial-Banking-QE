import { test, expect } from '../../fixtures/ui.fixtures';
import { Pages } from '../../pages';
import { UiSession } from '../../fixtures/ui.fixtures';
import { externalBeneficiary } from '../../data/factories/BeneficiaryFactory';
import { rupees } from '../../utils/money';
import { config } from '../../config';

test.describe('Advanced Playwright patterns', { tag: ['@ui', '@advanced'] }, () => {
  test('two browser contexts at once: customer waits for KYC, admin approves in a second context, customer sees it live', async ({ browser, setup, sessions, pages, ui }) => {
    const c = await setup.customer({ approved: false, kyc: true });
    await ui.customer(c);
    await pages.dashboard.open();
    await pages.dashboard.expectCustomerStatus('PENDING_KYC');

    const adminCtx = await browser.newContext({ baseURL: config.baseUrl });
    try {
      const adminPage = await adminCtx.newPage();
      const adminPages = new Pages(adminPage);
      await new UiSession(adminPage).signInAs({ token: await sessions.staff('admin'), email: config.credentials.admin.username });
      await adminPages.admin.open();
      await adminPages.admin.openTab('approvals');
      await adminPages.admin.approveKycFor(c.email);
      await adminPages.admin.toast.expectSuccess('Customer approved');
    } finally { await adminCtx.close(); }

    await pages.page.reload();
    await pages.dashboard.expectCustomerStatus('ACTIVE');
    await expect(pages.page.getByTestId('account-card')).toHaveCount(1);
  });

  test('slow network: the loader is shown, then content, and nothing is clicked before it is ready', async ({ pages, ui, setup, page }) => {
    const c = await setup.customer({ balance: rupees(100) });
    await ui.customer(c);
    await page.route('**/api/v1/accounts', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
    await page.goto('/accounts');
    await expect(page.getByTestId('loader')).toBeVisible();
    await expect(page.getByTestId('accounts-table')).toBeVisible();
    await expect(page.getByTestId('loader')).toHaveCount(0);
    void pages;
  });

  test('asynchronous back-end effect observed with expect.poll (eventual consistency, no sleeps)', async ({ pages, ui, setup, api, adminSession }) => {
    const c = await setup.customer({ balance: rupees(1_000) });
    const input = externalBeneficiary();
    const ben = await setup.activeBeneficiary(c, input);
    const tx = (await api.transfers.create(c.token.accessToken, { source_account_id: c.account!.id, beneficiary_id: ben.id, amount: rupees(100), mode: 'NEFT' }, crypto.randomUUID())).data;
    await ui.customer(c);
    await pages.transactions.open();
    await expect(pages.transactions.table().rowContaining(tx.reference)).toContainText('PENDING');
    await api.admin.settle(tx.reference, adminSession.accessToken);
    await expect.poll(async () => { await pages.page.reload(); return pages.transactions.table().rowContaining(tx.reference).innerText(); }, { timeout: 15_000 }).toContain('SUCCESS');
  });

  test('network failure during login is reported without crashing the page', async ({ pages, page }) => {
    await page.route('**/api/v1/auth/login', (route) => route.abort('connectionrefused'));
    await pages.login.open();
    let pageError: Error | undefined;
    page.on('pageerror', (e) => { pageError = e; });
    await pages.login.submitCredentials('someone@qe.test', 'Whatever#12345');
    await expect(page.getByTestId('login-error')).toBeVisible();
    expect(pageError).toBeUndefined();
  });

  test('console is clean on the happy path (no errors or unhandled rejections)', async ({ pages, ui, setup, page }) => {
    const c = await setup.customer({ balance: rupees(100) });
    const problems: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
    page.on('pageerror', (e) => problems.push(e.message));
    await ui.customer(c);
    for (const p of [pages.dashboard, pages.accounts, pages.transactions, pages.cards, pages.deposits]) await p.open();
    expect(problems).toEqual([]);
  });

  test('responses carry a correlation id the UI can quote to support (traceability)', async ({ pages, ui, setup, page }) => {
    const c = await setup.customer({});
    await ui.customer(c);
    const [resp] = await Promise.all([page.waitForResponse('**/api/v1/accounts'), pages.accounts.open()]);
    expect(resp.headers()['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('test.step groups make the trace and report read like the business flow', async ({ pages, ui, setup }) => {
    const c = await setup.customer({ balance: rupees(500) });
    const input = externalBeneficiary();
    await setup.activeBeneficiary(c, input);
    await ui.customer(c);
    await test.step('open transfer form', async () => { await pages.transfer.open(); });
    await test.step('fill and review', async () => { await pages.transfer.fill({ beneficiary: input, mode: 'IMPS', amount: '75' }); await pages.transfer.review(); });
    await test.step('confirm and verify result', async () => { await pages.transfer.confirm(); await pages.transfer.expectSuccess(); });
  });
});
