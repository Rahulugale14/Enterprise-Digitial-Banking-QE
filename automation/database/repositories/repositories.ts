import type { DbDriver, Row } from '../drivers/DbDriver';

abstract class Repo<T extends Row> {
  protected abstract readonly collection: string;
  constructor(protected readonly db: DbDriver) {}
  async where(filter: Row = {}, limit = 1000): Promise<T[]> { return (await this.db.find(this.collection, filter, limit)) as T[]; }
  async one(filter: Row): Promise<T | undefined> { return (await this.where(filter, 2))[0]; }
  async byId(id: string): Promise<T | undefined> { return this.one({ id }); }
  count(filter: Row = {}) { return this.db.count(this.collection, filter); }
}

export interface UserRow extends Row { id: string; username: string; roles: string[]; status: string; password_hash_scheme: string; customer_id: string | null }
export interface CustomerRow extends Row { id: string; email: string; status: string; kyc_status: string; national_id_stored: boolean; user_id: string }
export interface AccountRow extends Row { id: string; account_number: string; customer_id: string | null; balance: number; status: string; is_system: boolean }
export interface TxRow extends Row { id: string; reference: string; type: string; status: string; amount: number; source_account_id: string | null; destination_account_id: string | null; idempotency_key: string | null; failure_reason: string | null }
export interface LedgerRow extends Row { id: string; transaction_id: string; account_id: string; direction: 'DEBIT' | 'CREDIT'; amount: number; balance_after: number }
export interface AuditRow extends Row { id: string; action: string; actor_id: string | null; outcome: string; details: Record<string, unknown>; created_at: string; entity_id: string | null }
export interface IdemRow extends Row { id: string; customer_id: string; key: string; state: 'IN_PROGRESS' | 'DONE' }

export class UserRepository extends Repo<UserRow> { protected readonly collection = 'users'; byUsername(u: string) { return this.one({ username: u }); } }
export class CustomerRepository extends Repo<CustomerRow> { protected readonly collection = 'customers'; byEmail(e: string) { return this.one({ email: e }); } }
export class AccountRepository extends Repo<AccountRow> {
  protected readonly collection = 'accounts';
  forCustomer(customerId: string) { return this.where({ customer_id: customerId }); }
}
export class TransactionRepository extends Repo<TxRow> {
  protected readonly collection = 'transactions';
  byReference(ref: string) { return this.one({ reference: ref }); }
  forAccount(accountId: string) { return this.where({ source_account_id: accountId }); }
}
export class LedgerRepository extends Repo<LedgerRow> {
  protected readonly collection = 'ledger';
  forTransaction(txId: string) { return this.where({ transaction_id: txId }); }
  async balanceOf(accountId: string): Promise<number> {
    return (await this.where({ account_id: accountId })).reduce((s, e) => s + (e.direction === 'CREDIT' ? e.amount : -e.amount), 0);
  }
}
export class AuditRepository extends Repo<AuditRow> { protected readonly collection = 'audit_logs'; forEntity(id: string) { return this.where({ entity_id: id }); } byAction(a: string) { return this.where({ action: a }); } }
export class IdempotencyRepository extends Repo<IdemRow> { protected readonly collection = 'idempotency'; }
export class SimpleRepository extends Repo<Row> { constructor(db: DbDriver, protected readonly collection: string) { super(db); } }

export class Repositories {
  readonly users: UserRepository; readonly customers: CustomerRepository; readonly accounts: AccountRepository; readonly transactions: TransactionRepository;
  readonly ledger: LedgerRepository; readonly audit: AuditRepository; readonly idempotency: IdempotencyRepository;
  readonly beneficiaries: SimpleRepository; readonly kycDocuments: SimpleRepository; readonly cards: SimpleRepository; readonly sessions: SimpleRepository;
  readonly loans: SimpleRepository; readonly loanRepayments: SimpleRepository; readonly fixedDeposits: SimpleRepository; readonly cardTransactions: SimpleRepository;
  constructor(readonly driver: DbDriver) {
    this.users = new UserRepository(driver); this.customers = new CustomerRepository(driver); this.accounts = new AccountRepository(driver);
    this.transactions = new TransactionRepository(driver); this.ledger = new LedgerRepository(driver); this.audit = new AuditRepository(driver);
    this.idempotency = new IdempotencyRepository(driver); this.beneficiaries = new SimpleRepository(driver, 'beneficiaries');
    this.kycDocuments = new SimpleRepository(driver, 'kyc_documents'); this.cards = new SimpleRepository(driver, 'cards'); this.sessions = new SimpleRepository(driver, 'sessions');
    this.loans = new SimpleRepository(driver, 'loans'); this.loanRepayments = new SimpleRepository(driver, 'loan_repayments');
    this.fixedDeposits = new SimpleRepository(driver, 'fixed_deposits'); this.cardTransactions = new SimpleRepository(driver, 'card_transactions');
  }
}
