import { test, expect } from '../../fixtures/ui.fixtures';
import { config } from '../../config';

test.describe('Login & session (UI)', { tag: ['@ui', '@auth'] }, () => {
  test('customer logs in with password + OTP and lands on the dashboard @smoke @cross-browser', async ({ pages, authFlow, setup }) => {
    const c = await setup.customer({ approved: false });
    await authFlow.login(c.email, c.password, /\/$/);
    await pages.dashboard.expectWelcome(c.profile.firstName);
    await expect(pages.page.getByTestId('user-name')).toHaveText(c.email);
  });

  test('wrong password shows a generic error and does not reveal the account state', async ({ pages, setup }) => {
    const c = await setup.customer({ approved: false });
    await pages.login.open();
    await pages.login.submitCredentials(c.email, 'Wrong#Pass12345');
    await pages.login.expectLoginError('Invalid username or password');
    await expect(pages.page).toHaveURL(/\/login/);
  });

  test('account locks after 5 failures and the UI says so', async ({ pages, setup }) => {
    const c = await setup.customer({ approved: false });
    await pages.login.open();
    for (let i = 0; i < 5; i++) await pages.login.submitCredentials(c.email, 'Wrong#Pass12345');
    await pages.login.expectLoginError(/locked/i);
  });

  test('wrong OTP is rejected; resend works; correct OTP signs in', async ({ pages, api, setup }) => {
    const c = await setup.customer({ approved: false });
    await pages.login.open();
    await pages.login.submitCredentials(c.email, c.password);
    await pages.login.submitOtp('000000');
    await pages.login.expectMfaError('Invalid OTP');
    await pages.login.resendOtp();
    await expect(pages.page.getByTestId('mfa-info')).toHaveText('A new OTP has been sent');
    await pages.login.submitOtp((await api.testSupport.otp(c.email)).data.otp);
    await expect(pages.page).toHaveURL(/\/$/);
  });

  test('protected routes redirect to login when signed out; deep link is not exposed', async ({ page }) => {
    for (const path of ['/accounts', '/transfer', '/admin']) { await page.goto(path); await expect(page).toHaveURL(/\/login$/); }
  });

  test('logout clears the session so Back does not reveal protected content', async ({ pages, ui, setup, page }) => {
    const c = await setup.customer({ approved: false });
    await ui.customer(c);
    await pages.dashboard.open();
    await pages.dashboard.logout();
    await page.goBack();
    await expect(page).toHaveURL(/\/login$/);
    expect(await page.evaluate(() => localStorage.getItem('edb.auth'))).toBeNull();
  });

  test('expired access + refresh token sends the user to login with a session-expired notice (mocked network)', async ({ pages, ui, setup, page }) => {
    const c = await setup.customer({ approved: false });
    await ui.customer(c);
    await page.route('**/api/v1/customers/me', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'TOKEN_EXPIRED', message: 'Token has expired', details: null }, correlation_id: 'x' }) }));
    await page.route('**/api/v1/auth/refresh', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'REFRESH_TOKEN_EXPIRED', message: 'expired', details: null }, correlation_id: 'x' }) }));
    await page.goto('/');
    await expect(page).toHaveURL(/\/login\?reason=session-expired/);
    await pages.login.expectSessionExpiredBanner();
  });

  test('forgot password: neutral confirmation, then reset with the emailed token', async ({ pages, api, setup }) => {
    test.skip(!config.testSupportEnabled, 'needs test-support to read the reset token');
    const c = await setup.customer({ approved: false });
    await pages.forgot.open();
    await pages.forgot.request(c.email);
    await pages.forgot.expectConfirmation();
    const token = (await api.testSupport.resetToken(c.email)).data.token;
    await pages.reset.open();
    await pages.reset.reset(token, 'Brand#NewPass99');
    await pages.reset.expectMessage('Password updated');
  });

  test('password field is masked and not autofilled with plaintext', async ({ pages }) => {
    await pages.login.open();
    await expect(pages.page.getByLabel('Password')).toHaveAttribute('type', 'password');
  });
});
