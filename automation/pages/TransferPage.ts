import { expect } from '@playwright/test';
import { BasePage } from './BasePage';
import { formatInr } from '../utils/money';
import type { TransferMode } from '../types/domain';

export class TransferPage extends BasePage {
  protected readonly path = '/transfer';
  async fill(o: { beneficiary?: { name: string; account_number: string }; mode: TransferMode; amount: string; remarks?: string }) {
    if (o.beneficiary) await this.tid('transfer-beneficiary').selectOption({ label: `${o.beneficiary.name} - ${o.beneficiary.account_number}` });
    await this.tid('transfer-mode').selectOption(o.mode);
    await this.tid('transfer-amount-input').fill(o.amount);
    if (o.remarks) await this.tid('transfer-remarks').fill(o.remarks);
  }
  async review() { await this.tid('transfer-review').click(); }
  async confirm() { await this.tid('transfer-confirm').click(); }
  async expectConfirmation(o: { amountMinor: number; mode: string }) {
    await expect(this.tid('transfer-confirmation')).toBeVisible();
    await expect(this.tid('confirm-amount')).toHaveText(formatInr(o.amountMinor));
    await expect(this.tid('confirm-mode')).toHaveText(o.mode);
  }
  async expectSuccess() { await expect(this.tid('transfer-result')).toBeVisible(); await expect(this.tid('transfer-status')).toHaveText(/SUCCESS|PENDING/); }
  async reference(): Promise<string> { return (await this.tid('transfer-reference').textContent())?.trim() ?? ''; }
  async expectError(text: string | RegExp) { await expect(this.tid('transfer-error')).toContainText(text); }
}
