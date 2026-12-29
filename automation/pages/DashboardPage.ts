import { expect } from '@playwright/test';
import { BasePage } from './BasePage';
import { formatInr } from '../utils/money';
import type { Minor } from '../types/domain';

export class DashboardPage extends BasePage {
  protected readonly path = '/';
  async expectWelcome(firstName: string) { await expect(this.tid('dashboard-heading')).toHaveText(`Welcome, ${firstName}`); }
  async expectKycStatus(status: string) { await expect(this.tid('kyc-status')).toHaveText(status); }
  async expectCustomerStatus(status: string) { await expect(this.tid('customer-status')).toHaveText(status); }
  async expectNoAccounts() { await expect(this.tid('no-accounts')).toBeVisible(); }
  async expectBalance(minor: Minor) { await expect(this.tid('account-balance').first()).toHaveText(formatInr(minor)); }
  async uploadKyc(file: { name: string; mimeType: string; buffer: Buffer }, docType = 'PAN') {
    await this.tid('kyc-doc-type').selectOption(docType);
    await this.tid('kyc-file').setInputFiles(file);
    await this.tid('kyc-upload').click();
  }
  async expectKycError(text: string | RegExp) { await expect(this.tid('kyc-error')).toContainText(text); }
}
