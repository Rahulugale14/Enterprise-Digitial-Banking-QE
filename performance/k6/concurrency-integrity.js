// Integrity under concurrency: many VUs hammer ONE account with unique keys; exactly floor(balance/amount) may succeed.
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { setupFixture, auth, rid, BASE } from './lib/common.js';

const ok = new Counter('ok_transfers'), declined = new Counter('declined_transfers');
export const options = { scenarios: { race: { executor: 'shared-iterations', vus: 20, iterations: 200, maxDuration: '1m' } },
  thresholds: { ok_transfers: ['count==10'], http_req_failed: ['rate<1'] } };
export const setup = () => ({ c: setupFixture(1).customers[0] });   // funded with exactly 100,000,000 minor units
export default function (data) {
  const c = data.c;
  const r = http.post(`${BASE}/transfers`, JSON.stringify({ source_account_id: c.accountId, beneficiary_id: c.benId, amount: 10000000, mode: 'IMPS' }), auth(c.token, { 'Idempotency-Key': rid() }));
  if (r.status === 201) ok.add(1); else if (r.status === 422) declined.add(1);
  check(r, { 'no 5xx': (x) => x.status < 500 });
}
