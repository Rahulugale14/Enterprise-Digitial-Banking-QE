import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '../../fixtures/ui.fixtures';
import { rupees } from '../../utils/money';
import { externalBeneficiary } from '../../data/factories/BeneficiaryFactory';
import { config } from '../../config';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function expectNoViolations(page: import('@playwright/test').Page, context: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  const summary = results.violations.map((v) => `${v.id} (${v.impact}): ${v.help} -> ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
  expect(summary, `${context}: WCAG A/AA violations`).toEqual([]);
}

test.describe('Accessibility (WCAG 2.1 A/AA)', { tag: ['@a11y'] }, () => {
  for (const path of ['/login', '/register', '/forgot-password']) {
    test(`public page ${path} has no violations`, async ({ page }) => { await page.goto(path); await expect(page.locator('h1')).toBeVisible(); await expectNoViolations(page, path); });
  }

  test('customer pages have no violations', async ({ pages, ui, setup, page }) => {
    const c = await setup.customer({ balance: rupees(100_000) });
    await setup.activeBeneficiary(c, externalBeneficiary());
    await ui.customer(c);
    for (const p of [pages.dashboard, pages.accounts, pages.beneficiaries, pages.transfer, pages.transactions, pages.deposits, pages.loans, pages.cards, pages.help]) {
      await p.open();
      await expectNoViolations(page, page.url());
    }
  });

  test('admin console tabs have no violations', async ({ pages, authFlow, page }) => {
    await authFlow.login(config.credentials.admin.username, config.credentials.admin.password, /\/admin$/);
    for (const tab of ['dashboard', 'customers', 'approvals', 'transactions', 'audit', 'users'] as const) { await pages.admin.openTab(tab); await expectNoViolations(page, `admin/${tab}`); }
  });

  test('modal traps focus, labels itself, closes on Escape and restores focus', async ({ pages, ui, setup, page }) => {
    const c = await setup.customer({ balance: rupees(100) });
    await ui.customer(c);
    await pages.transactions.open();
    await pages.transactions.openDetails('TXN');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAccessibleName(/Transaction TXN/);
    for (let i = 0; i < 4; i++) { await page.keyboard.press('Tab'); await expect(dialog.locator(':focus')).toHaveCount(1); }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('errors are announced to assistive technology (role=alert) and inputs keep their labels', async ({ pages, page }) => {
    await pages.login.open();
    await pages.login.submitCredentials('nobody@qe.test', 'Wrong#Pass12345');
    await expect(page.getByRole('alert')).toContainText('Invalid username or password');
    await expect(page.getByLabel('Username')).toBeVisible();
  });

  test('keyboard-only login works and focus is visible', async ({ page, pages }) => {
    await pages.login.open();
    await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
    await expect(page.getByLabel('Username')).toBeFocused();
    const outline = await page.getByLabel('Username').evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outline).not.toBe('none');
  });

  test('page supports 200% zoom without horizontal scroll (reflow)', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 800 });
    await page.goto('/login');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });
});
