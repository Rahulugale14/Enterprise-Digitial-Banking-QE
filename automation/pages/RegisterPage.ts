import { expect } from '@playwright/test';
import { BasePage } from './BasePage';
import type { CustomerProfile } from '../types/domain';

export class RegisterPage extends BasePage {
  protected readonly path = '/register';
  async fill(p: CustomerProfile) {
    await this.tid('reg-first-name').fill(p.firstName); await this.tid('reg-last-name').fill(p.lastName);
    await this.tid('reg-email').fill(p.email); await this.tid('reg-phone').fill(p.phone);
    await this.tid('reg-dob').fill(p.dateOfBirth); await this.tid('reg-national-id').fill(p.nationalId);
    await this.tid('reg-income').fill(String(p.monthlyIncome / 100));
    await this.tid('reg-line1').fill(p.address.line1); await this.tid('reg-city').fill(p.address.city);
    await this.tid('reg-state').fill(p.address.state); await this.tid('reg-postal').fill(p.address.postalCode);
    await this.tid('reg-password').fill(p.password);
  }
  async submit() { await this.tid('register-submit').click(); }
  async register(p: CustomerProfile) { await this.fill(p); await this.submit(); }
  async expectSuccess() { await expect(this.tid('register-success')).toBeVisible(); }
  async expectFormError(text: string | RegExp) { await expect(this.tid('register-error')).toContainText(text); }
  fieldError = (field: string) => this.tid(`error-${field}`);
}
