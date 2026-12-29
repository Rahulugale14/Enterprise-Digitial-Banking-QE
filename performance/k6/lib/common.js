// Shared helpers for all k6 scenarios. Targets the same API the functional suite uses.
import http from 'k6/http';
import { check, fail } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

export const BASE = __ENV.API_URL || 'http://localhost:8000/api/v1';
export const ADMIN_USER = __ENV.ADMIN_USERNAME || 'admin@edb.test';
export const ADMIN_PASS = __ENV.ADMIN_PASSWORD || 'Admin#Secure2026';
const JSON_H = { 'Content-Type': 'application/json' };

export const transfersCreated = new Counter('business_transfers_created');
export const transferFailures = new Rate('business_transfer_failure_rate');
export const transferDuration = new Trend('business_transfer_duration', true);

export const rid = () => Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
export const auth = (token, extra = {}) => ({ headers: { ...JSON_H, Authorization: `Bearer ${token}`, ...extra } });

export function login(username, password) {
  const r1 = http.post(`${BASE}/auth/login`, JSON.stringify({ username, password }), { headers: JSON_H, tags: { name: 'auth_login' } });
  if (r1.status !== 200) fail(`login step 1 failed: ${r1.status} ${r1.body}`);
  const otp = http.get(`${BASE}/_test/otp?username=${encodeURIComponent(username)}`, { tags: { name: 'test_otp' } }).json('otp');
  const r2 = http.post(`${BASE}/auth/mfa/verify`, JSON.stringify({ mfa_token: r1.json('mfa_token'), otp }), { headers: JSON_H, tags: { name: 'auth_mfa' } });
  if (r2.status !== 200) fail(`mfa failed: ${r2.status} ${r2.body}`);
  return { access: r2.json('access_token'), refresh: r2.json('refresh_token'), userId: r2.json('user.id') };
}

const kyc = http.file('%PDF-1.4 synthetic kyc', 'kyc.pdf', 'application/pdf');

/** Creates one fully-provisioned customer (approved, funded, with an ACTIVE external payee). Returns everything a VU needs. */
export function provisionCustomer(admin, index, balanceMinor = 100000000) {
  const suffix = `${Date.now().toString(36)}${index}${Math.floor(Math.random() * 1e6).toString(36)}`;
  const email = `qe-perf-${suffix}@qe.test`;
  const letters = () => String.fromCharCode(65 + Math.floor(Math.random() * 26));
  const pan = `${letters()}${letters()}${letters()}${letters()}${letters()}${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}${letters()}`;
  const password = 'Valid#Passw0rd1';
  const reg = http.post(`${BASE}/customers`, JSON.stringify({ first_name: 'Perf', last_name: 'User', email, phone: '9876543210', date_of_birth: '1990-01-01', national_id: pan,
    password, address: { line1: '1 Perf Street', city: 'Pune', state: 'MH', postal_code: '411001' } }), { headers: JSON_H });
  if (reg.status !== 201) fail(`register failed ${reg.status} ${reg.body}`);
  const customerId = reg.json('id');
  const tok = login(email, password);
  const up = http.post(`${BASE}/customers/${customerId}/kyc-documents`, { document_type: 'PAN', file: kyc }, { headers: { Authorization: `Bearer ${tok.access}` } });
  if (up.status !== 201) fail(`kyc failed ${up.status} ${up.body}`);
  const ap = http.post(`${BASE}/customers/${customerId}/approve`, null, auth(admin.access));
  if (ap.status !== 200) fail(`approve failed ${ap.status} ${ap.body}`);
  const accountId = ap.json('default_account.id');
  http.post(`${BASE}/admin/accounts/${accountId}/deposit`, JSON.stringify({ amount: balanceMinor }), auth(admin.access));
  const ben = http.post(`${BASE}/beneficiaries`, JSON.stringify({ name: 'Perf Payee', account_number: `EXT${Math.floor(Math.random() * 1e10)}`, ifsc: 'HDFC0001234' }), auth(tok.access));
  const benId = ben.json('id');
  http.post(`${BASE}/beneficiaries/${benId}/verify`, null, auth(tok.access));
  http.post(`${BASE}/beneficiaries/${benId}/approve`, null, auth(admin.access));
  return { email, password, customerId, accountId, benId, token: tok.access };
}

export function doTransfer(c, amountMinor = 100) {
  const res = http.post(`${BASE}/transfers`, JSON.stringify({ source_account_id: c.accountId, beneficiary_id: c.benId, amount: amountMinor, mode: 'IMPS' }),
    auth(c.token, { 'Idempotency-Key': rid() }));
  transferDuration.add(res.timings.duration);
  const ok = check(res, { 'transfer 201': (r) => r.status === 201, 'transfer SUCCESS': (r) => r.status === 201 && r.json('status') === 'SUCCESS' });
  transferFailures.add(!ok);
  if (ok) transfersCreated.add(1);
  return res;
}

export function browse(c) {
  const a = http.get(`${BASE}/accounts`, { ...auth(c.token), tags: { name: 'accounts_list' } });
  check(a, { 'accounts 200': (r) => r.status === 200 });
  const t = http.get(`${BASE}/transactions?page=1&page_size=10`, { ...auth(c.token), tags: { name: 'transactions_list' } });
  check(t, { 'transactions 200': (r) => r.status === 200 });
}

export function setupFixture(users) {
  const admin = login(ADMIN_USER, ADMIN_PASS);
  const customers = [];
  for (let i = 0; i < users; i++) customers.push(provisionCustomer(admin, i));
  return { customers };
}

export const defaultThresholds = {
  http_req_failed: ['rate<0.01'],
  'http_req_duration{name:accounts_list}': ['p(95)<400'],
  'http_req_duration{name:transactions_list}': ['p(95)<500'],
  business_transfer_duration: ['p(95)<800', 'p(99)<1500'],
  business_transfer_failure_rate: ['rate<0.01'],
  checks: ['rate>0.99'],
};
