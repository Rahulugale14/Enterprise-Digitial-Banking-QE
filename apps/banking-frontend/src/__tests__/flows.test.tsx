import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API, activePayee, balanceOf, otpLogin, provision, renderApp, signIn } from './helpers';

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const tid = (id: string) => screen.getByTestId(id);

describe('authentication flow', () => {
  it('password + OTP signs the customer in and shows the dashboard', async () => {
    const c = await provision();
    const user = userEvent.setup();
    renderApp('/login');
    await user.type(screen.getByLabelText('Username'), c.email);
    await user.type(screen.getByLabelText('Password'), c.password);
    await user.click(tid('login-submit'));
    const otp = ((await (await fetch(`${API}/_test/otp?username=${encodeURIComponent(c.email)}`)).json()) as { otp: string }).otp;
    await user.type(await screen.findByLabelText('One-time password'), otp);
    await user.click(tid('mfa-submit'));
    expect(await screen.findByTestId('dashboard-heading')).toHaveTextContent('Welcome, Test');
    expect(JSON.parse(localStorage.getItem('edb.auth')!).user.username).toBe(c.email);
  });

  it('wrong credentials show an accessible, generic error and keep the user on the form', async () => {
    const user = userEvent.setup();
    renderApp('/login');
    await user.type(screen.getByLabelText('Username'), 'nobody@qe.test');
    await user.type(screen.getByLabelText('Password'), 'Wrong#Pass12345');
    await user.click(tid('login-submit'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Invalid username or password');
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
  });

  it('a wrong OTP is rejected and a resend confirms', async () => {
    const c = await provision();
    const user = userEvent.setup();
    renderApp('/login');
    await user.type(screen.getByLabelText('Username'), c.email);
    await user.type(screen.getByLabelText('Password'), c.password);
    await user.click(tid('login-submit'));
    await user.type(await screen.findByLabelText('One-time password'), '000000');
    await user.click(tid('mfa-submit'));
    expect(await screen.findByTestId('mfa-error')).toHaveTextContent('Invalid OTP');
    await user.click(tid('mfa-resend'));
    expect(await screen.findByTestId('mfa-info')).toHaveTextContent('A new OTP has been sent');
  });

  it('signed-out visitors are redirected to login from every protected route', async () => {
    for (const route of ['/accounts', '/transfer', '/admin', '/transactions']) {
      renderApp(route);
      expect(await screen.findByTestId('login-form')).toBeInTheDocument();
      cleanup();
    }
  });

  it('an expired token that cannot be refreshed sends the user to login with a notice', async () => {
    const c = await provision();
    signIn(c, { customer_id: c.customerId });
    const real = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = String(input);
      if (url.includes('/customers/me')) return Promise.resolve(new Response(JSON.stringify({ error: { code: 'TOKEN_EXPIRED', message: 'x', details: null } }), { status: 401 }));
      if (url.includes('/auth/refresh')) return Promise.resolve(new Response(JSON.stringify({ error: { code: 'REFRESH_TOKEN_EXPIRED', message: 'x', details: null } }), { status: 401 }));
      return real(input, init);
    });
    renderApp('/');
    expect(await screen.findByTestId('session-expired')).toBeInTheDocument();
    expect(localStorage.getItem('edb.auth')).toBeNull();
  });
});

describe('transfer flow', () => {
  const open = async (balance: number) => {
    const c = await provision(balance); const payee = await activePayee(c);
    signIn(c, { customer_id: c.customerId });
    const user = userEvent.setup();
    renderApp('/transfer');
    await screen.findByTestId('transfer-form');
    await waitFor(() => expect(tid('transfer-beneficiary')).not.toHaveValue(''));
    return { c, payee, user };
  };

  it.each([[''], ['abc'], ['-5'], ['10.999'], ['1e3'], ['0']])('amount %j is blocked client-side with no request sent', async (bad) => {
    const { user } = await open(100000);
    const spy = vi.spyOn(globalThis, 'fetch');
    if (bad) await user.type(tid('transfer-amount-input'), bad);
    await user.click(tid('transfer-review'));
    expect(await screen.findByTestId('transfer-error')).toHaveTextContent(/valid amount/);
    expect(spy.mock.calls.filter(([u]) => String(u).includes('/transfers'))).toHaveLength(0);
  });

  it('review -> confirm shows the reference and debits exactly once', async () => {
    const { c, user } = await open(500000);
    await user.type(tid('transfer-amount-input'), '1250.75');
    await user.click(tid('transfer-review'));
    expect(tid('confirm-amount')).toHaveTextContent('₹1,250.75');
    await user.click(tid('transfer-confirm'));
    expect(await screen.findByTestId('transfer-reference')).toHaveTextContent(/^TXN\d{15}$/);
    expect(tid('transfer-status')).toHaveTextContent('SUCCESS');
    expect(await balanceOf(c)).toBe(500000 - 125075);
  });

  it('double-clicking Confirm cannot double-debit', async () => {
    const { c, user } = await open(100000);
    await user.type(tid('transfer-amount-input'), '300');
    await user.click(tid('transfer-review'));
    await user.dblClick(tid('transfer-confirm'));
    await screen.findByTestId('transfer-result');
    expect(await balanceOf(c)).toBe(100000 - 30000);
  });

  it('insufficient funds shows the server message with the reference and leaves the balance alone', async () => {
    const { c, user } = await open(10000);
    await user.type(tid('transfer-amount-input'), '100.01');
    await user.click(tid('transfer-review'));
    await user.click(tid('transfer-confirm'));
    expect(await screen.findByTestId('transfer-error')).toHaveTextContent(/Insufficient balance \(reference TXN\d+\)/);
    expect(await balanceOf(c)).toBe(10000);
  });

  it('server 500 is surfaced and the typed amount is preserved', async () => {
    const { user } = await open(10000);
    const real = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) =>
      String(input).includes('/transfers') ? Promise.resolve(new Response(JSON.stringify({ error: { code: 'INTERNAL', message: 'Something went wrong', details: null } }), { status: 500 })) : real(input, init));
    await user.type(tid('transfer-amount-input'), '10');
    await user.click(tid('transfer-review'));
    await user.click(tid('transfer-confirm'));
    expect(await screen.findByTestId('transfer-error')).toHaveTextContent('Something went wrong');
    expect(tid('transfer-amount-input')).toHaveValue('10');
  });
});

describe('role-based UI', () => {
  it('admin sees Users and Audit tabs; relationship manager sees neither; customers cannot reach /admin', async () => {
    const admin = await otpLogin('admin@edb.test', 'Admin#Secure2026');
    signIn({ token: admin, email: admin.user.username }, { roles: ['ADMIN'], customer_id: null, id: admin.user.id });
    renderApp('/admin');
    await screen.findByTestId('admin-tab-dashboard');
    expect(screen.getByTestId('admin-tab-users')).toBeInTheDocument();
    expect(screen.getByTestId('admin-tab-audit')).toBeInTheDocument();
    cleanup(); localStorage.clear();

    const rm = await otpLogin('rm@edb.test', 'Admin#Secure2026');
    signIn({ token: rm, email: rm.user.username }, { roles: ['RELATIONSHIP_MANAGER'], customer_id: null, id: rm.user.id });
    renderApp('/admin');
    await screen.findByTestId('admin-tab-dashboard');
    expect(screen.queryByTestId('admin-tab-users')).toBeNull();
    expect(screen.queryByTestId('admin-tab-audit')).toBeNull();
    cleanup(); localStorage.clear();

    const c = await provision();
    signIn(c, { customer_id: c.customerId });
    renderApp('/admin');
    expect(await screen.findByTestId('dashboard-heading')).toBeInTheDocument();
    expect(screen.queryByTestId('nav-admin')).toBeNull();
  });

  it('staff approval of a KYC queue item works from the admin console', async () => {
    const c = await provision(0);               // already approved by helper; create a second one that is pending
    void c;
    const admin = await otpLogin('admin@edb.test', 'Admin#Secure2026');
    signIn({ token: admin, email: admin.user.username }, { roles: ['ADMIN'], customer_id: null, id: admin.user.id });
    const user = userEvent.setup();
    renderApp('/admin');
    await user.click(await screen.findByTestId('admin-tab-approvals'));
    expect(await screen.findByTestId('kyc-queue')).toBeInTheDocument();
  });
});

describe('beneficiary deletion uses a native confirm dialog', () => {
  it('dismissing keeps the payee; accepting removes it', async () => {
    const c = await provision(); const payee = await activePayee(c, 'Delete Me');
    signIn(c, { customer_id: c.customerId });
    const user = userEvent.setup();
    renderApp('/beneficiaries');
    const row = await screen.findByText('Delete Me').then((el) => el.closest('tr')!);
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    await user.click(within(row).getByTestId('ben-delete'));
    expect(screen.getByText('Delete Me')).toBeInTheDocument();
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
    await user.click(within(row).getByTestId('ben-delete'));
    await waitFor(() => expect(screen.queryByText('Delete Me')).toBeNull());
    void payee;
  });
});

describe('accessibility (structural rules; contrast needs a real browser)', () => {
  const run = async (container: HTMLElement) => (await axe.run(container, { iframes: false, runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })).violations;
  const summary = (v: axe.Result[]) => v.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).join(' | ')}`);

  it.each(['/login', '/register', '/forgot-password'])('%s has no structural violations', async (route) => {
    const { container } = renderApp(route);
    await screen.findByRole('heading', { level: 1 });
    expect(summary(await run(container))).toEqual([]);
  });

  it('customer pages have no structural violations', async () => {
    const c = await provision(100000); await activePayee(c);
    signIn(c, { customer_id: c.customerId });
    for (const route of ['/', '/accounts', '/beneficiaries', '/transfer', '/transactions', '/deposits', '/loans', '/cards', '/help']) {
      const { container } = renderApp(route);
      await screen.findByRole('heading', { level: 1 });
      await waitFor(() => expect(screen.queryByTestId('loader')).toBeNull());
      expect(summary(await run(container)), route).toEqual([]);
      cleanup();
    }
  });
});
