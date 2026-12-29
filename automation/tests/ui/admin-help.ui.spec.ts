import { test, expect } from '../../fixtures/ui.fixtures';
import { config } from '../../config';
import { externalBeneficiary } from '../../data/factories/BeneficiaryFactory';

test.describe('Administration (UI)', { tag: ['@ui', '@admin'] }, () => {
  test('RBAC in the UI: admin sees Users and Audit, auditor sees Audit only, RM sees neither @regression @security', async ({ pages, authFlow }) => {
    await authFlow.login(config.credentials.admin.username, config.credentials.admin.password, /\/admin$/);
    await pages.admin.expectTabVisible('users', true); await pages.admin.expectTabVisible('audit', true);
    await pages.admin.logout();
    await authFlow.login(config.credentials.auditor.username, config.credentials.auditor.password, /\/admin$/);
    await pages.admin.expectTabVisible('audit', true); await pages.admin.expectTabVisible('users', false);
    await pages.admin.logout();
    await authFlow.login(config.credentials.rm.username, config.credentials.rm.password, /\/admin$/);
    await pages.admin.expectTabVisible('audit', false); await pages.admin.expectTabVisible('users', false);
  });

  test('customers cannot open /admin even by URL', async ({ pages, ui, setup, page }) => {
    const c = await setup.customer({ approved: false });
    await ui.customer(c);
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/$/);
    await expect(pages.page.getByTestId('nav-admin')).toHaveCount(0);
  });

  test('KYC queue: approve one customer, reject another; dashboard KPI present', async ({ pages, authFlow, setup }) => {
    const a = await setup.customer({ approved: false, kyc: true }); const b = await setup.customer({ approved: false, kyc: true });
    await authFlow.login(config.credentials.admin.username, config.credentials.admin.password, /\/admin$/);
    await expect(pages.admin.stat('customers_pending_kyc')).toBeVisible();
    await pages.admin.openTab('approvals');
    await pages.admin.approveKycFor(a.email);
    await pages.admin.toast.expectSuccess('Customer approved');
    await pages.admin.rejectKycFor(b.email);
    await pages.admin.toast.expectSuccess('Customer rejected');
    await pages.admin.openTab('customers');
    await pages.admin.searchCustomers(a.email);
    await expect(pages.admin.customers().rows()).toHaveCount(1);
    await expect(pages.admin.customers().rows().first()).toContainText('ACTIVE');
  });

  test('beneficiary approval from the queue activates the payee', async ({ pages, authFlow, setup, api }) => {
    const c = await setup.customer({});
    const b = (await api.beneficiaries.add(c.token.accessToken, externalBeneficiary())).data;
    await api.beneficiaries.verify(b.id, c.token.accessToken);
    await authFlow.login(config.credentials.admin.username, config.credentials.admin.password, /\/admin$/);
    await pages.admin.openTab('approvals');
    await pages.admin.approveBeneficiary(b.name);
    await pages.admin.toast.expectSuccess('Beneficiary approved');
    expect((await api.beneficiaries.list(c.token.accessToken)).data.items[0]?.status).toBe('ACTIVE');
  });

  test('audit log filter and locked-user unlock', async ({ pages, authFlow, setup, api }) => {
    const c = await setup.customer({ approved: false });
    for (let i = 0; i < 5; i++) await api.auth.login(c.email, 'Wrong#Pass12345');
    await authFlow.login(config.credentials.admin.username, config.credentials.admin.password, /\/admin$/);
    await pages.admin.openTab('audit');
    await pages.admin.filterAudit('ACCOUNT_LOCKED');
    await expect(pages.admin.auditRows().rows().first().getByTestId('audit-action-cell')).toHaveText('ACCOUNT_LOCKED');
    await pages.admin.openTab('users');
    await pages.admin.unlockUser(c.email);
    await pages.admin.toast.expectSuccess('User unlocked');
    expect((await api.auth.login(c.email, c.password)).status).toBe(200);
  });
});

test.describe('Help page: frames and new tabs (UI)', { tag: ['@ui', '@help'] }, () => {
  test('interacts with content inside an iframe', async ({ pages, ui, setup }) => {
    const c = await setup.customer({ approved: false });
    await ui.customer(c);
    await pages.help.open();
    await expect(pages.help.frame().getByRole('heading', { name: 'Help Centre' })).toBeVisible();
    await pages.help.frame().getByRole('button', { name: 'Contact support' }).click();
    await expect(pages.help.frame().getByRole('status')).toHaveText('Support will contact you shortly');
  });

  test('the terms link opens in a new tab with safe rel attributes', async ({ pages, ui, setup, context }) => {
    const c = await setup.customer({ approved: false });
    await ui.customer(c);
    await pages.help.open();
    await expect(pages.help.termsLink()).toHaveAttribute('rel', /noopener/);
    const [popup] = await Promise.all([context.waitForEvent('page'), pages.help.termsLink().click()]);
    await popup.waitForLoadState();
    await expect(popup).toHaveURL(/terms\.html$/);
    await expect(popup.getByRole('heading', { name: 'Terms and Conditions' })).toBeVisible();
  });
});

test.describe('Responsive & cross-browser smoke (UI)', { tag: ['@ui'] }, () => {
  test('mobile viewport keeps navigation usable and avoids horizontal scrolling @mobile', async ({ pages, ui, setup, page }) => {
    const c = await setup.customer({ balance: 1000 });
    await ui.customer(c);
    await pages.dashboard.open();
    await pages.dashboard.navigate('transfer');
    await expect(page).toHaveURL(/\/transfer$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
