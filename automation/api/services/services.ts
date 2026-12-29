import { BaseApiClient, type ApiResult } from '../clients/BaseApiClient';
import type { CustomerProfile, TransferMode } from '../../types/domain';
import type { Account, Beneficiary, Card, Customer, FixedDeposit, Loan, Token, Transaction } from '../schemas';

type Page<T> = { items: T[]; total: number; page: number; page_size: number; total_pages: number };
type R<T> = Promise<ApiResult<T>>;

abstract class Service { constructor(protected readonly c: BaseApiClient) {} }

export class AuthService extends Service {
  login = (username: string, password: string) => this.c.post<{ mfa_token: string; otp_expires_in: number }>('/auth/login', { data: { username, password } });
  verifyMfa = (mfaToken: string, otp: string) => this.c.post<Token>('/auth/mfa/verify', { data: { mfa_token: mfaToken, otp } });
  resendMfa = (mfaToken: string) => this.c.post('/auth/mfa/resend', { data: { mfa_token: mfaToken } });
  refresh = (refreshToken: string) => this.c.post<Token>('/auth/refresh', { data: { refresh_token: refreshToken } });
  logout = (token: string) => this.c.post('/auth/logout', { token });
  me = (token: string) => this.c.get<{ id: string; username: string; roles: string[] }>('/auth/me', { token });
  requestReset = (email: string) => this.c.post('/auth/password-reset/request', { data: { email } });
  confirmReset = (token: string, newPassword: string) => this.c.post('/auth/password-reset/confirm', { data: { token, new_password: newPassword } });
}

export class CustomerService extends Service {
  register = (p: CustomerProfile) => this.c.post<Customer & { user_id: string }>('/customers', { data: {
    first_name: p.firstName, last_name: p.lastName, email: p.email, phone: p.phone, date_of_birth: p.dateOfBirth, national_id: p.nationalId,
    monthly_income: p.monthlyIncome, password: p.password,
    address: { line1: p.address.line1, city: p.address.city, state: p.address.state, postal_code: p.address.postalCode, country: 'IN' } } });
  raw = (body: unknown) => this.c.post('/customers', { data: body });
  me = (token: string) => this.c.get<Customer>('/customers/me', { token });
  get = (id: string, token: string) => this.c.get<Customer>(`/customers/${id}`, { token });
  uploadKyc = (id: string, token: string, file: { name: string; mimeType: string; buffer: Buffer }, documentType = 'PAN') =>
    this.c.post(`/customers/${id}/kyc-documents`, { token, form: { document_type: documentType, file } });
  approve = (id: string, token: string) => this.c.post<{ customer: Customer; default_account: Account }>(`/customers/${id}/approve`, { token });
  reject = (id: string, token: string, reason: string) => this.c.post<Customer>(`/customers/${id}/reject`, { token, data: { reason } });
}

export class AccountService extends Service {
  list = (token: string) => this.c.get<{ items: Account[] }>('/accounts', { token });
  get = (id: string, token: string) => this.c.get<Account>(`/accounts/${id}`, { token });
  open = (token: string, accountType: 'SAVINGS' | 'CURRENT') => this.c.post<Account>('/accounts', { token, data: { account_type: accountType } });
  setStatus = (id: string, token: string, status: string) => this.c.patch<Account>(`/accounts/${id}/status`, { token, data: { status } });
  statement = (id: string, token: string, format: 'json' | 'csv' = 'json') => this.c.get<unknown>(`/accounts/${id}/statement`, { token, params: { format } });
}

export class BeneficiaryService extends Service {
  add = (token: string, b: { name: string; account_number: string; ifsc: string; bank_name?: string }) => this.c.post<Beneficiary>('/beneficiaries', { token, data: b });
  list = (token: string) => this.c.get<{ items: Beneficiary[] }>('/beneficiaries', { token });
  verify = (id: string, token: string) => this.c.post<Beneficiary>(`/beneficiaries/${id}/verify`, { token });
  approve = (id: string, token: string) => this.c.post<Beneficiary>(`/beneficiaries/${id}/approve`, { token });
  remove = (id: string, token: string) => this.c.del(`/beneficiaries/${id}`, { token });
}

export interface TransferRequest { source_account_id: string; beneficiary_id: string; amount: number; mode: TransferMode; remarks?: string }
export class TransferService extends Service {
  create = (token: string, body: TransferRequest, idempotencyKey?: string) =>
    this.c.post<Transaction>('/transfers', { token, data: body, headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {} });
  get = (reference: string, token: string) => this.c.get<Transaction>(`/transfers/${reference}`, { token });
  reverse = (reference: string, token: string) => this.c.post<{ original: Transaction; reversal: Transaction }>(`/transfers/${reference}/reverse`, { token });
}

export class TransactionService extends Service {
  list = (token: string, params: Record<string, string | number | undefined> = {}) => this.c.get<Page<Transaction> & { items: (Transaction & { direction: string })[] }>('/transactions', { token, params });
  get = (id: string, token: string) => this.c.get<Transaction>(`/transactions/${id}`, { token });
}

export class DepositService extends Service {
  calculate = (token: string, principal: number, tenure: number) => this.c.get<{ maturity_amount: number; interest_rate_bps: number; interest_earned: number }>('/fixed-deposits/calculator', { token, params: { principal, tenure_months: tenure } });
  create = (token: string, accountId: string, principal: number, tenure: number) => this.c.post<FixedDeposit>('/fixed-deposits', { token, data: { account_id: accountId, principal, tenure_months: tenure } });
  list = (token: string) => this.c.get<{ items: FixedDeposit[] }>('/fixed-deposits', { token });
  withdraw = (id: string, token: string) => this.c.post<FixedDeposit>(`/fixed-deposits/${id}/withdraw`, { token });
  mature = (id: string, token: string) => this.c.post<FixedDeposit>(`/fixed-deposits/${id}/mature`, { token });
}

export class LoanService extends Service {
  apply = (token: string, b: { account_id: string; loan_type: 'PERSONAL' | 'AUTO' | 'HOME'; amount: number; tenure_months: number; monthly_income: number }) => this.c.post<Loan>('/loans', { token, data: b });
  decide = (id: string, token: string, decision: 'APPROVE' | 'REJECT', reason?: string) => this.c.post<Loan>(`/loans/${id}/decision`, { token, data: { decision, reason } });
  repay = (id: string, token: string, amount?: number) => this.c.post<{ amount: number; interest_component: number; principal_component: number; outstanding_after: number }>(`/loans/${id}/repayments`, { token, data: amount === undefined ? {} : { amount } });
  get = (id: string, token: string) => this.c.get<Loan>(`/loans/${id}`, { token });
}

export class CardService extends Service {
  issue = (token: string, b: { account_id: string; card_type: 'DEBIT' | 'CREDIT'; daily_limit?: number; credit_limit?: number }) => this.c.post<Card>('/cards', { token, data: b });
  list = (token: string) => this.c.get<{ items: Card[] }>('/cards', { token });
  block = (id: string, token: string) => this.c.post<Card>(`/cards/${id}/block`, { token });
  unblock = (id: string, token: string) => this.c.post<Card>(`/cards/${id}/unblock`, { token });
  setLimit = (id: string, token: string, dailyLimit: number) => this.c.patch<Card>(`/cards/${id}/limits`, { token, data: { daily_limit: dailyLimit } });
  purchase = (id: string, token: string, amount: number, merchant: string) => this.c.post<{ status: string; decline_reason: string | null }>(`/cards/${id}/transactions`, { token, data: { amount, merchant } });
  history = (id: string, token: string) => this.c.get<{ items: { status: string; amount: number }[] }>(`/cards/${id}/transactions`, { token });
}

export class AdminService extends Service {
  dashboard = (token: string) => this.c.get<Record<string, number>>('/admin/dashboard', { token });
  customers = (token: string, params: Record<string, string | number> = {}) => this.c.get<Page<Customer>>('/admin/customers', { token, params });
  approvals = (token: string) => this.c.get<{ customers: Customer[]; beneficiaries: Beneficiary[]; loans: Loan[]; transactions: Transaction[] }>('/admin/approvals', { token });
  auditLogs = (token: string, params: Record<string, string | number> = {}) => this.c.get<Page<{ id: string; action: string; outcome: string; actor_username: string | null; details: Record<string, unknown>; entity_id: string | null }>>('/admin/audit-logs', { token, params });
  users = (token: string) => this.c.get<Page<{ id: string; username: string; roles: string[]; status: string }>>('/admin/users', { token, params: { page_size: 100 } });
  unlock = (userId: string, token: string) => this.c.post(`/admin/users/${userId}/unlock`, { token });
  setRoles = (userId: string, token: string, roles: string[]) => this.c.patch(`/admin/users/${userId}/roles`, { token, data: { roles } });
  deposit = (accountId: string, token: string, amount: number, narration = 'Cash deposit') => this.c.post<Transaction>(`/admin/accounts/${accountId}/deposit`, { token, data: { amount, narration } });
  settle = (reference: string, token: string) => this.c.post<Transaction>(`/admin/transactions/${reference}/settle`, { token });
  failSettlement = (reference: string, token: string, reason = 'SETTLEMENT_REJECTED') => this.c.post<Transaction>(`/admin/transactions/${reference}/fail`, { token, data: { reason } });
  transactions = (token: string, params: Record<string, string | number> = {}) => this.c.get<Page<Transaction>>('/admin/transactions', { token, params });
}

export class TestSupportService extends Service {
  otp = (username: string) => this.c.get<{ otp: string }>('/_test/otp', { params: { username } });
  resetToken = (email: string) => this.c.get<{ token: string }>('/_test/password-reset-token', { params: { email } });
  advanceClock = (seconds: number) => this.c.post<{ offset_seconds: number }>('/_test/clock/advance', { data: { seconds } });
  resetClock = () => this.c.post('/_test/clock/reset');
  resetRateLimit = () => this.c.post('/_test/rate-limit/reset');
  ledger = (reference: string) => this.c.get<{ balanced: boolean; entry_count: number; total_debits: number; total_credits: number; entries: { account_id: string; direction: string; amount: number; balance_after: number }[] }>(`/_test/ledger/${reference}`);
  consistency = (accountId: string) => this.c.get<{ stored_balance: number; ledger_balance: number; consistent: boolean }>(`/_test/accounts/${accountId}/consistency`);
  cleanup = (emailPrefix: string) => this.c.post<{ deleted_customers: number }>('/_test/cleanup', { data: { email_prefix: emailPrefix } });
  dbQuery = (collection: string, filter: Record<string, unknown>, limit = 100) => this.c.post<{ items: Record<string, unknown>[] }>('/_test/db/query', { data: { collection, filter, limit } });
  health = () => this.c.get<{ status: string; test_support: boolean }>('/health');
}

export class ApiServices {
  readonly auth: AuthService; readonly customers: CustomerService; readonly accounts: AccountService; readonly beneficiaries: BeneficiaryService;
  readonly transfers: TransferService; readonly transactions: TransactionService; readonly deposits: DepositService; readonly loans: LoanService;
  readonly cards: CardService; readonly admin: AdminService; readonly testSupport: TestSupportService;
  constructor(readonly client: BaseApiClient) {
    this.auth = new AuthService(client); this.customers = new CustomerService(client); this.accounts = new AccountService(client);
    this.beneficiaries = new BeneficiaryService(client); this.transfers = new TransferService(client); this.transactions = new TransactionService(client);
    this.deposits = new DepositService(client); this.loans = new LoanService(client); this.cards = new CardService(client);
    this.admin = new AdminService(client); this.testSupport = new TestSupportService(client);
  }
}
export type { R };
