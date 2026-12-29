import { expect } from '@playwright/test';
import { BasePage } from './BasePage';
import { DataTable, PaginationControl } from '../components';

type Tab = 'dashboard' | 'customers' | 'approvals' | 'transactions' | 'audit' | 'users';

export class AdminPage extends BasePage {
  protected readonly path = '/admin';
  readonly pagination = new PaginationControl(this.page);
  async openTab(tab: Tab) { await this.tid(`admin-tab-${tab}`).click(); await expect(this.tid(`admin-tab-${tab}`)).toHaveAttribute('aria-selected', 'true'); }
  async expectTabVisible(tab: Tab, visible: boolean) { await expect(this.tid(`admin-tab-${tab}`)).toHaveCount(visible ? 1 : 0); }
  stat = (name: string) => this.tid(`stat-${name}`);
  async searchCustomers(q: string) { await this.tid('customer-search').fill(q); await this.tid('customer-search-submit').click(); }
  customers = () => new DataTable(this.tid('customer-table'), 'customer-row');
  async approveKycFor(email: string) { await this.page.getByTestId('kyc-item').filter({ hasText: email }).getByTestId('kyc-approve').click(); }
  async rejectKycFor(email: string) { await this.page.getByTestId('kyc-item').filter({ hasText: email }).getByTestId('kyc-reject').click(); }
  async approveBeneficiary(name: string) { await this.page.getByTestId('ben-queue-item').filter({ hasText: name }).getByTestId('ben-approve').click(); }
  async approveLoan() { await this.page.getByTestId('loan-queue-item').first().getByTestId('loan-approve').click(); }
  async settleFirst() { await this.page.getByTestId('settlement-item').first().getByTestId('settle').click(); }
  async filterAudit(action: string) { await this.tid('audit-action').fill(action); await this.tid('audit-search').click(); }
  auditRows = () => new DataTable(this.tid('audit-table'), 'audit-row');
  async unlockUser(username: string) { await this.page.getByTestId('user-row').filter({ hasText: username }).getByTestId('user-unlock').click(); }
}

export class HelpPage extends BasePage {
  protected readonly path = '/help';
  frame = () => this.page.frameLocator('[data-testid="help-frame"]');
  termsLink = () => this.tid('terms-link');
}
