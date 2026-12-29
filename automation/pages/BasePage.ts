import { expect, type Locator, type Page } from '@playwright/test';
import { Toast } from '../components';

export abstract class BasePage {
  readonly toast: Toast;
  protected abstract readonly path: string;
  constructor(protected readonly page: Page) { this.toast = new Toast(page); }
  protected tid(id: string): Locator { return this.page.getByTestId(id); }
  async open(): Promise<this> { await this.page.goto(this.path); await this.waitUntilReady(); return this; }
  /** Ready = no loading spinner. Auto-waiting assertion, no sleeps. */
  async waitUntilReady() { await expect(this.page.getByTestId('loader')).toHaveCount(0); }
  async expectOnPage() { await expect(this.page).toHaveURL(new RegExp(`${this.path.replace('/', '\\/')}$`)); }
  async logout() { await this.tid('logout-button').click(); await expect(this.page).toHaveURL(/\/login/); }
  navigate = async (item: 'dashboard' | 'accounts' | 'beneficiaries' | 'transfer' | 'transactions' | 'deposits' | 'loans' | 'cards' | 'admin' | 'help') => {
    await this.tid(`nav-${item}`).click();
  };
}
