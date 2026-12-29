import { test, expect } from '../../fixtures/ui.fixtures';
import { aCustomer } from '../../data/factories/CustomerFactory';
import { rupees } from '../../utils/money';

// Baselines are generated on first run:  npx playwright test --project=visual --update-snapshots
// Always generate baselines inside the pinned CI container image so fonts/rendering match.
test.describe('Visual regression', { tag: ['@visual'] }, () => {
  test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });

  test('login page', async ({ page }) => {
    await page.goto('/login');
    await expect(page).toHaveScreenshot('login.png', { fullPage: true, animations: 'disabled' });
  });

  test('registration page', async ({ page }) => {
    await page.goto('/register');
    await expect(page).toHaveScreenshot('register.png', { fullPage: true, animations: 'disabled' });
  });

  test('dashboard with a known balance (dynamic fields masked)', async ({ pages, ui, setup, page }) => {
    const c = await setup.customer({
      balance: rupees(12_345.67),
      profile: aCustomer().with({ email: 'visual-dashboard@qe.test' }).build(),
    });
    await ui.customer(c);
    await pages.dashboard.open();
    await expect(page).toHaveScreenshot('dashboard.png', { fullPage: true, animations: 'disabled',
      mask: [page.getByTestId('account-number'), page.getByTestId('user-name'), page.getByTestId('dashboard-heading')] });
  });

  test('transfer form', async ({ pages, ui, setup, page }) => {
    const c = await setup.customer({
      balance: rupees(500),
      profile: aCustomer().with({ email: 'visual-transfer@qe.test' }).build(),
    });
    await ui.customer(c);
    await pages.transfer.open();
    await expect(page).toHaveScreenshot('transfer-empty.png', { animations: 'disabled', mask: [page.getByTestId('user-name'), page.getByTestId('transfer-source')] });
  });

  test('mobile layout of the login page', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/login');
    await expect(page).toHaveScreenshot('login-mobile.png', { fullPage: true, animations: 'disabled' });
  });
});
