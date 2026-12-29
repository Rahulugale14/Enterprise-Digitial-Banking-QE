import { ok } from '../api/clients/BaseApiClient';
import { ApiServices } from '../api/services/services';
import { SessionManager } from '../api/services/SessionManager';
import { aCustomer, DEFAULT_PASSWORD } from '../data/factories/CustomerFactory';
import { externalBeneficiary, internalBeneficiary, type BeneficiaryInput } from '../data/factories/BeneficiaryFactory';
import { pdfFile } from '../data/static/files';
import type { CustomerProfile, TokenPair } from '../types/domain';
import type { Account } from '../api/schemas';

export interface ProvisionedCustomer {
  profile: CustomerProfile; customerId: string; email: string; password: string; token: TokenPair; account: Account | null;
}
export interface ProvisionOptions { approved?: boolean; balance?: number; profile?: CustomerProfile; kyc?: boolean }

/**
 * API-driven test preconditions. UI tests use this to arrive at a business state quickly and deterministically,
 * so UI time is spent only on the behaviour under test.
 */
export class SetupWorkflow {
  readonly created: string[] = [];
  constructor(private readonly api: ApiServices, private readonly sessions: SessionManager, private readonly admin: TokenPair) {}

  async customer(opts: ProvisionOptions = {}): Promise<ProvisionedCustomer> {
    const { approved = true, balance = 0, kyc = approved } = opts;
    const profile = opts.profile ?? aCustomer().build();
    const reg = await this.api.customers.register(profile);
    const customerId = reg.data.id;
    this.created.push(profile.email);
    const token = await this.sessions.login(profile.email, profile.password);
    let account: Account | null = null;
    if (kyc) ok(await this.api.customers.uploadKyc(customerId, token.accessToken, pdfFile()));
    if (approved) {
      const admin = this.admin;
      account = (await this.api.customers.approve(customerId, admin.accessToken)).data.default_account;
      if (balance > 0) ok(await this.api.admin.deposit(account.id, admin.accessToken, balance));
      account = (await this.api.accounts.get(account.id, token.accessToken)).data;
    }
    return { profile, customerId, email: profile.email, password: profile.password ?? DEFAULT_PASSWORD, token, account };
  }

  /** Adds an ACTIVE beneficiary (verify + staff approval skips the cooling period). */
  async activeBeneficiary(c: ProvisionedCustomer, input: BeneficiaryInput = externalBeneficiary()) {
    const admin = this.admin;
    const b = (await this.api.beneficiaries.add(c.token.accessToken, input)).data;
    ok(await this.api.beneficiaries.verify(b.id, c.token.accessToken));
    return (await this.api.beneficiaries.approve(b.id, admin.accessToken)).data;
  }

  async internalPayee(from: ProvisionedCustomer, to: ProvisionedCustomer) {
    if (!to.account) throw new Error('Destination customer has no account');
    return this.activeBeneficiary(from, internalBeneficiary(to.account.account_number, 'Internal Payee'));
  }

  async cleanup() {
    for (const email of this.created.splice(0)) await this.api.testSupport.cleanup(email);
  }
}
