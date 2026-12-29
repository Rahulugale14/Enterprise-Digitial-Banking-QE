import { expect } from '@playwright/test';
import { BasePage } from './BasePage';
import { DataTable, Modal, PaginationControl } from '../components';

export class TransactionsPage extends BasePage {
  protected readonly path = '/transactions';
  readonly pagination = new PaginationControl(this.page);
  table = () => new DataTable(this.tid('txn-table'), 'txn-row');
  details = () => new Modal(this.page, 'txn-modal');
  async filter(f: { reference?: string; status?: string; min?: string; max?: string; from?: string; to?: string }) {
    if (f.reference !== undefined) await this.tid('filter-reference').fill(f.reference);
    if (f.status !== undefined) await this.tid('filter-status').selectOption(f.status);
    if (f.min !== undefined) await this.tid('filter-min').fill(f.min);
    if (f.max !== undefined) await this.tid('filter-max').fill(f.max);
    if (f.from !== undefined) await this.tid('filter-date-from').fill(f.from);
    if (f.to !== undefined) await this.tid('filter-date-to').fill(f.to);
    await this.tid('filter-apply').click();
  }
  async expectTotal(n: number) { await expect(this.tid('txn-total')).toHaveText(`${n} transactions`); }
  async openDetails(reference: string) { await this.table().rowContaining(reference).getByTestId('txn-details').click(); }
  async expectEmpty() { await expect(this.tid('txn-empty')).toBeVisible(); }
}
