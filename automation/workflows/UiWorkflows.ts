import { expect } from '@playwright/test';
import type { Pages } from '../pages';
import type { ApiServices } from '../api/services/services';
import type { CustomerProfile, TransferMode } from '../types/domain';
import type { BeneficiaryInput } from '../data/factories/BeneficiaryFactory';
import { pdfFile } from '../data/static/files';

/** Real browser login: credentials form + simulated SMS OTP (read through the test-support API). */
export class AuthWorkflow {
  constructor(private readonly pages: Pages, private readonly api: ApiServices) {}
  async login(username: string, password: string, expectedUrl: RegExp = /\/$|\/admin$/) {
    await this.pages.login.open();
    await this.pages.login.submitCredentials(username, password);
    await this.pages.login.expectMfaStep();
    const otp = (await this.api.testSupport.otp(username)).data.otp;
    await this.pages.login.submitOtp(otp);
    await expect(this.pages.page).toHaveURL(expectedUrl);
  }
}

export class OnboardingWorkflow {
  constructor(private readonly pages: Pages, private readonly auth: AuthWorkflow) {}
  /** Customer self-registers and submits KYC; leaves the browser logged in as that customer. */
  async registerAndSubmitKyc(p: CustomerProfile) {
    await this.pages.register.open();
    await this.pages.register.register(p);
    await this.pages.register.expectSuccess();
    await this.auth.login(p.email, p.password, /\/$/);
    await this.pages.dashboard.uploadKyc(pdfFile());
    await this.pages.dashboard.toast.expectSuccess('KYC document uploaded');
  }
  async approveAsAdmin(customerEmail: string, admin: { username: string; password: string }) {
    await this.pages.dashboard.logout();
    await this.auth.login(admin.username, admin.password, /\/admin$/);
    await this.pages.admin.openTab('approvals');
    await this.pages.admin.approveKycFor(customerEmail);
    await this.pages.admin.toast.expectSuccess('Customer approved');
  }
}

export class TransferWorkflow {
  constructor(private readonly pages: Pages) {}
  async transfer(o: { beneficiary: BeneficiaryInput; mode: TransferMode; amount: string; amountMinor: number; remarks?: string }) {
    await this.pages.transfer.open();
    await this.pages.transfer.fill({ beneficiary: o.beneficiary, mode: o.mode, amount: o.amount, remarks: o.remarks });
    await this.pages.transfer.review();
    await this.pages.transfer.expectConfirmation({ amountMinor: o.amountMinor, mode: o.mode });
    await this.pages.transfer.confirm();
    await this.pages.transfer.expectSuccess();
    return this.pages.transfer.reference();
  }
}
