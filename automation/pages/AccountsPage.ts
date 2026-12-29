import { expect, type Download } from '@playwright/test';
import { BasePage } from './BasePage';
import { DataTable } from '../components';
import { formatInr } from '../utils/money';

export class AccountsPage extends BasePage {
  protected readonly path = '/accounts';
  table = () => new DataTable(this.tid('accounts-table'), 'account-row');
  async openAccount(type: 'SAVINGS' | 'CURRENT') { await this.tid('open-account-type').selectOption(type); await this.tid('open-account-submit').click(); }
  async expectBalanceFor(accountNumber: string, minor: number) { await expect(this.table().rowContaining(accountNumber).getByTestId('row-balance')).toHaveText(formatInr(minor)); }
  async downloadStatement(accountNumber: string): Promise<Download> {
    const [download] = await Promise.all([this.page.waitForEvent('download'), this.table().rowContaining(accountNumber).getByTestId('download-statement').click()]);
    return download;
  }
}
