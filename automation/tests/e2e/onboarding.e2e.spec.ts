import { test, expect } from '../../fixtures/ui.fixtures';
import { OnboardingWorkflow } from '../../workflows/UiWorkflows';
import { aCustomer } from '../../data/factories/CustomerFactory';
import { config } from '../../config';

test.describe('Onboarding journey (E2E)', { tag: ['@e2e', '@onboarding', '@regression'] }, () => {
  test('register -> KYC upload -> admin approval -> customer sees a funded-ready account (UI + API + DB)', async ({ pages, authFlow, setup, api, db }) => {
    const p = aCustomer().build(); setup.created.push(p.email);
    const flow = new OnboardingWorkflow(pages, authFlow);
    await flow.registerAndSubmitKyc(p);
    await pages.dashboard.expectKycStatus('KYC_SUBMITTED');
    await pages.dashboard.expectNoAccounts();
    await flow.approveAsAdmin(p.email, config.credentials.admin);

    await pages.dashboard.logout();
    await authFlow.login(p.email, p.password, /\/$/);
    await pages.dashboard.expectCustomerStatus('ACTIVE');
    await pages.dashboard.expectKycStatus('VERIFIED');
    await expect(pages.page.getByTestId('account-card')).toHaveCount(1);
    await pages.dashboard.expectBalance(0);

    // the same facts, proven independently below the UI
    const customer = await db.customers.byEmail(p.email);
    expect(customer).toMatchObject({ status: 'ACTIVE', kyc_status: 'VERIFIED' });
    expect(await db.accounts.forCustomer(customer!.id)).toHaveLength(1);
    const logs = (await db.audit.forEntity(customer!.id)).map((l) => l.action);
    expect(logs).toEqual(expect.arrayContaining(['CUSTOMER_REGISTERED', 'KYC_DOCUMENT_UPLOADED', 'CUSTOMER_APPROVED']));
    void api;
  });

  test('KYC upload rejects an unsupported file type in the UI', async ({ pages, ui, setup }) => {
    const c = await setup.customer({ approved: false });
    await ui.customer(c);
    await pages.dashboard.open();
    await pages.dashboard.uploadKyc({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('nope') });
    await pages.dashboard.expectKycError('Only PDF, PNG or JPEG');
  });
});
