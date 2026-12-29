import { expect } from '@playwright/test';
import { BasePage } from './BasePage';

export class LoginPage extends BasePage {
  protected readonly path = '/login';
  async submitCredentials(username: string, password: string) {
    await this.page.getByLabel('Username').fill(username);
    await this.page.getByLabel('Password').fill(password);
    await this.tid('login-submit').click();
  }
  async submitOtp(otp: string) { await this.page.getByLabel('One-time password').fill(otp); await this.tid('mfa-submit').click(); }
  async resendOtp() { await this.tid('mfa-resend').click(); }
  async expectLoginError(text: string | RegExp) { await expect(this.tid('login-error')).toHaveText(text); }
  async expectMfaError(text: string | RegExp) { await expect(this.tid('mfa-error')).toHaveText(text); }
  async expectMfaStep() { await expect(this.tid('mfa-form')).toBeVisible(); }
  async expectSessionExpiredBanner() { await expect(this.tid('session-expired')).toBeVisible(); }
  async openRegister() { await this.tid('register-link').click(); }
  async openForgot() { await this.tid('forgot-link').click(); }
}

export class ForgotPasswordPage extends BasePage {
  protected readonly path = '/forgot-password';
  async request(email: string) { await this.page.getByLabel('Email').fill(email); await this.tid('forgot-submit').click(); }
  async expectConfirmation() { await expect(this.tid('forgot-confirmation')).toBeVisible(); }
}

export class ResetPasswordPage extends BasePage {
  protected readonly path = '/reset-password';
  async reset(token: string, password: string) { await this.tid('reset-token').fill(token); await this.tid('reset-password').fill(password); await this.tid('reset-submit').click(); }
  async expectMessage(text: string | RegExp) { await expect(this.tid('reset-message')).toContainText(text); }
}
