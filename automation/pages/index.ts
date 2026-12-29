import type { Page } from '@playwright/test';
import { LoginPage, ForgotPasswordPage, ResetPasswordPage } from './LoginPage';
import { RegisterPage } from './RegisterPage';
import { DashboardPage } from './DashboardPage';
import { AccountsPage } from './AccountsPage';
import { BeneficiariesPage } from './BeneficiariesPage';
import { TransferPage } from './TransferPage';
import { TransactionsPage } from './TransactionsPage';
import { DepositsPage, LoansPage, CardsPage } from './ProductPages';
import { AdminPage, HelpPage } from './AdminPage';

/** Lazily-constructed page objects for one Playwright Page. Tests receive this via the `pages` fixture. */
export class Pages {
  readonly login: LoginPage; readonly forgot: ForgotPasswordPage; readonly reset: ResetPasswordPage; readonly register: RegisterPage;
  readonly dashboard: DashboardPage; readonly accounts: AccountsPage; readonly beneficiaries: BeneficiariesPage; readonly transfer: TransferPage;
  readonly transactions: TransactionsPage; readonly deposits: DepositsPage; readonly loans: LoansPage; readonly cards: CardsPage;
  readonly admin: AdminPage; readonly help: HelpPage;
  constructor(readonly page: Page) {
    this.login = new LoginPage(page); this.forgot = new ForgotPasswordPage(page); this.reset = new ResetPasswordPage(page);
    this.register = new RegisterPage(page); this.dashboard = new DashboardPage(page); this.accounts = new AccountsPage(page);
    this.beneficiaries = new BeneficiariesPage(page); this.transfer = new TransferPage(page); this.transactions = new TransactionsPage(page);
    this.deposits = new DepositsPage(page); this.loans = new LoansPage(page); this.cards = new CardsPage(page);
    this.admin = new AdminPage(page); this.help = new HelpPage(page);
  }
}
