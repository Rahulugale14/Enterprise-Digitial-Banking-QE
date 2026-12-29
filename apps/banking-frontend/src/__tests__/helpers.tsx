import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../App';

export const API = 'http://localhost:8012/api/v1';
const j = { 'Content-Type': 'application/json' };
let n = 0;
export const uniq = () => `${Date.now().toString(36)}${n++}${Math.floor(Math.random() * 1e6).toString(36)}`;

export const renderApp = (route = '/') => render(<MemoryRouter initialEntries={[route]}><App /></MemoryRouter>);

export async function otpLogin(username: string, password: string) {
  const s1 = await (await fetch(`${API}/auth/login`, { method: 'POST', headers: j, body: JSON.stringify({ username, password }) })).json() as { mfa_token: string };
  const otp = (await (await fetch(`${API}/_test/otp?username=${encodeURIComponent(username)}`)).json() as { otp: string }).otp;
  return (await (await fetch(`${API}/auth/mfa/verify`, { method: 'POST', headers: j, body: JSON.stringify({ mfa_token: s1.mfa_token, otp }) })).json()) as { access_token: string; refresh_token: string; user: { id: string; username: string; roles: string[]; customer_id: string | null } };
}

/** Registers, KYC-approves and funds a customer through the real API; returns credentials and ids. */
export async function provision(balance = 0) {
  const id = uniq(); const email = `qe-ct-${id}@qe.test`; const password = 'Valid#Passw0rd1';
  const L = () => String.fromCharCode(65 + Math.floor(Math.random() * 26));
  const reg = await fetch(`${API}/customers`, { method: 'POST', headers: j, body: JSON.stringify({ first_name: 'Test', last_name: 'Person', email, phone: '9876543210', date_of_birth: '1990-01-01',
    national_id: `${L()}${L()}${L()}${L()}${L()}${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}${L()}`, password, address: { line1: '1 Test St', city: 'Pune', state: 'MH', postal_code: '411001' } }) });
  const customerId = ((await reg.json()) as { id: string }).id;
  const cust = await otpLogin(email, password);
  // hand-built multipart: jsdom's FormData/Blob are not understood by Node's fetch
  const boundary = `----qe${uniq()}`;
  const multipart = `--${boundary}\r\nContent-Disposition: form-data; name="document_type"\r\n\r\nPAN\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="k.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4 x\r\n--${boundary}--\r\n`;
  await fetch(`${API}/customers/${customerId}/kyc-documents`, { method: 'POST', headers: { Authorization: `Bearer ${cust.access_token}`, 'Content-Type': `multipart/form-data; boundary=${boundary}` }, body: multipart });
  const admin = await otpLogin('admin@edb.test', 'Admin#Secure2026');
  const ah = { ...j, Authorization: `Bearer ${admin.access_token}` };
  const approved = await (await fetch(`${API}/customers/${customerId}/approve`, { method: 'POST', headers: ah })).json() as { default_account: { id: string; account_number: string } };
  if (balance) await fetch(`${API}/admin/accounts/${approved.default_account.id}/deposit`, { method: 'POST', headers: ah, body: JSON.stringify({ amount: balance }) });
  return { email, password, customerId, accountId: approved.default_account.id, accountNumber: approved.default_account.account_number, token: cust, admin, ah };
}

export async function activePayee(c: Awaited<ReturnType<typeof provision>>, name = 'Asha Rao') {
  const h = { ...j, Authorization: `Bearer ${c.token.access_token}` };
  const b = await (await fetch(`${API}/beneficiaries`, { method: 'POST', headers: h, body: JSON.stringify({ name, account_number: `EXT${Math.floor(Math.random() * 1e10)}`, ifsc: 'HDFC0001234' }) })).json() as { id: string; account_number: string };
  await fetch(`${API}/beneficiaries/${b.id}/verify`, { method: 'POST', headers: h });
  await fetch(`${API}/beneficiaries/${b.id}/approve`, { method: 'POST', headers: c.ah });
  return { id: b.id, name, account_number: b.account_number };
}

export function signIn(c: { token: { access_token: string; refresh_token: string }; email: string }, extra?: { roles?: string[]; customer_id?: string | null; id?: string }) {
  localStorage.setItem('edb.auth', JSON.stringify({ access_token: c.token.access_token, refresh_token: c.token.refresh_token, user: { id: extra?.id ?? 'u', username: c.email, roles: extra?.roles ?? ['CUSTOMER'], customer_id: extra?.customer_id ?? 'c' } }));
}
export const balanceOf = async (c: Awaited<ReturnType<typeof provision>>) =>
  ((await (await fetch(`${API}/accounts/${c.accountId}`, { headers: { Authorization: `Bearer ${c.token.access_token}` } })).json()) as { balance: number }).balance;
