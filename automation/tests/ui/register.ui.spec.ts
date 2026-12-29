import { test, expect } from '../../fixtures/ui.fixtures';
import { aCustomer } from '../../data/factories/CustomerFactory';

test.describe('Registration (UI)', { tag: ['@ui', '@onboarding'] }, () => {
  test('valid registration shows confirmation @smoke', async ({ pages, setup }) => {
    const p = aCustomer().build(); setup.created.push(p.email);
    await pages.register.open();
    await pages.register.register(p);
    await pages.register.expectSuccess();
  });

  test('server-side validation errors are shown next to the right fields', async ({ pages, setup }) => {
    const p = aCustomer().with({ nationalId: 'BAD', phone: '123' }).build(); setup.created.push(p.email);
    await pages.register.open();
    await pages.register.register(p);
    await expect(pages.register.fieldError('national_id')).toBeVisible();
    await expect(pages.register.fieldError('phone')).toBeVisible();
    await pages.register.expectFormError('validation failed');
  });

  test('underage applicant is refused with a clear message', async ({ pages, setup }) => {
    const p = aCustomer().underage().build(); setup.created.push(p.email);
    await pages.register.open();
    await pages.register.register(p);
    await pages.register.expectFormError('at least 18');
  });

  test('duplicate registration is refused', async ({ pages, setup }) => {
    const existing = await setup.customer({ approved: false });
    await pages.register.open();
    await pages.register.register(aCustomer().with({ email: existing.email }).build());
    await pages.register.expectFormError('already exists');
  });

  test('weak password is refused', async ({ pages, setup }) => {
    const p = aCustomer().with({ password: 'weakpassword' }).build(); setup.created.push(p.email);
    await pages.register.open();
    await pages.register.register(p);
    await pages.register.expectFormError(/Password must be/);
  });

  test('HTML in a text field is rejected, not rendered', async ({ pages, setup }) => {
    const p = aCustomer().withAddress({ line1: '<img src=x onerror=alert(1)>' }).build(); setup.created.push(p.email);
    let dialogSeen = false;
    pages.page.on('dialog', () => { dialogSeen = true; });
    await pages.register.open();
    await pages.register.register(p);
    await expect(pages.register.fieldError('address.line1')).toBeVisible();
    expect(dialogSeen).toBe(false);
  });
});
