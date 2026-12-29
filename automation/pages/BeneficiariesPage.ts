import { expect } from '@playwright/test';
import { BasePage } from './BasePage';
import { DataTable } from '../components';
import type { BeneficiaryInput } from '../data/factories/BeneficiaryFactory';

export class BeneficiariesPage extends BasePage {
  protected readonly path = '/beneficiaries';
  table = () => new DataTable(this.tid('beneficiary-table'), 'beneficiary-row');
  async add(b: BeneficiaryInput) {
    await this.tid('ben-name').fill(b.name); await this.tid('ben-account').fill(b.account_number); await this.tid('ben-ifsc').fill(b.ifsc);
    if (b.bank_name) await this.tid('ben-bank').fill(b.bank_name);
    await this.tid('ben-add').click();
  }
  row = (name: string) => this.table().rowContaining(name);
  async verify(name: string) { await this.row(name).getByTestId('ben-verify').click(); }
  async expectStatus(name: string, status: string) { await expect(this.row(name).getByTestId('ben-row-status')).toHaveText(status); }
  /** Confirms the native window.confirm() dialog, then deletes. */
  async deleteAcceptingDialog(name: string) {
    this.page.once('dialog', (d) => { void d.accept(); });
    await this.row(name).getByTestId('ben-delete').click();
  }
  async deleteDismissingDialog(name: string) {
    this.page.once('dialog', (d) => { void d.dismiss(); });
    await this.row(name).getByTestId('ben-delete').click();
  }
  async expectError(text: string | RegExp) { await expect(this.tid('beneficiary-error')).toContainText(text); }
}
