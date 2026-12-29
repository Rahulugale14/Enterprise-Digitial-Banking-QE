import { expect, type Locator, type Page } from '@playwright/test';

/** Toast notifications (aria-live region). */
export class Toast {
  constructor(private readonly page: Page) {}
  success = () => this.page.getByTestId('toast-success');
  error = () => this.page.getByTestId('toast-error');
  async expectSuccess(text: string | RegExp) { await expect(this.success().filter({ hasText: text })).toBeVisible(); }
  async expectError(text: string | RegExp) { await expect(this.error().filter({ hasText: text })).toBeVisible(); }
}

/** Generic data table: rows are located by the test id passed in, cells by column header. */
export class DataTable {
  constructor(private readonly root: Locator, private readonly rowTestId: string) {}
  rows = () => this.root.getByTestId(this.rowTestId);
  rowContaining = (text: string | RegExp) => this.rows().filter({ hasText: text });
  async expectRowCount(n: number) { await expect(this.rows()).toHaveCount(n); }
  async expectRowWithText(text: string | RegExp) { await expect(this.rowContaining(text).first()).toBeVisible(); }
  async texts(): Promise<string[]> { return this.rows().allInnerTexts(); }
}

export class PaginationControl {
  constructor(private readonly page: Page) {}
  next = () => this.page.getByTestId('page-next');
  prev = () => this.page.getByTestId('page-prev');
  indicator = () => this.page.getByTestId('page-indicator');
  async expectPage(n: number, of: number) { await expect(this.indicator()).toHaveText(`Page ${n} of ${of}`); }
  async goNext() { await this.next().click(); }
}

export class Modal {
  constructor(private readonly page: Page, private readonly testId: string) {}
  root = () => this.page.getByTestId(this.testId);
  close = () => this.page.getByTestId(`${this.testId}-close`);
  async expectOpen() { await expect(this.root()).toBeVisible(); await expect(this.root()).toHaveAttribute('role', 'dialog'); }
  async dismissWithEscape() { await this.page.keyboard.press('Escape'); await expect(this.root()).toBeHidden(); }
}
