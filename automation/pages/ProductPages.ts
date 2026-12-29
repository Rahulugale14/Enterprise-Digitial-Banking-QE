import { expect } from '@playwright/test';
import { BasePage } from './BasePage';
import { DataTable } from '../components';
import { formatInr } from '../utils/money';

export class DepositsPage extends BasePage {
  protected readonly path = '/deposits';
  table = () => new DataTable(this.tid('fd-table'), 'fd-row');
  async fillForm(principal: string, tenure: string) { await this.tid('fd-principal').fill(principal); await this.tid('fd-tenure').fill(tenure); }
  async calculate() { await this.tid('fd-calculate').click(); }
  async create() { await this.tid('fd-create').click(); }
  async expectCalculatedMaturity(minor: number) { await expect(this.tid('fd-calc-maturity')).toHaveText(formatInr(minor)); }
  async expectError(text: string | RegExp) { await expect(this.tid('fd-error')).toContainText(text); }
  /** The rate card is a Shadow DOM web component: Playwright pierces open shadow roots with plain CSS locators. */
  rates = () => this.tid('rate-card').locator('td.rate');
  async withdrawFirst() { await this.table().rows().first().getByTestId('fd-withdraw').click(); }
}

export class LoansPage extends BasePage {
  protected readonly path = '/loans';
  table = () => new DataTable(this.tid('loan-table'), 'loan-row');
  async apply(o: { type?: string; amount: string; tenure: string; income: string }) {
    if (o.type) await this.tid('loan-type').selectOption(o.type);
    await this.tid('loan-amount').fill(o.amount); await this.tid('loan-tenure').fill(o.tenure); await this.tid('loan-income').fill(o.income);
    await this.tid('loan-apply').click();
  }
  async expectStatusOfFirst(status: string) { await expect(this.table().rows().first()).toContainText(status); }
  async payEmi() { await this.table().rows().first().getByTestId('loan-repay').click(); }
}

export class CardsPage extends BasePage {
  protected readonly path = '/cards';
  items = () => this.tid('card-item');
  async issue(type: 'DEBIT' | 'CREDIT', creditLimit?: string) {
    await this.tid('card-type').selectOption(type);
    if (type === 'CREDIT' && creditLimit) await this.tid('card-credit-limit').fill(creditLimit);
    await this.tid('card-issue').click();
  }
  async blockFirst() { await this.items().first().getByTestId('card-block').click(); }
  async unblockFirst() { await this.items().first().getByTestId('card-unblock').click(); }
  async expectFirstStatus(s: string) { await expect(this.items().first().getByTestId('card-status')).toHaveText(s); }
  async setLimitOfFirst(rupees: string) { await this.items().first().getByTestId('card-limit-input').fill(rupees); await this.items().first().getByTestId('card-limit-save').click(); }
  async expectMaskedNumber() { await expect(this.items().first().getByTestId('card-number')).toHaveText(/^\*{4} \*{4} \*{4} \d{4}$/); }
}
