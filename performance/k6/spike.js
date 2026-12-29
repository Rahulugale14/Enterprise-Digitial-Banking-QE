// Spike: sudden 10x surge then recovery. Verifies the system recovers (latency returns to baseline) without manual action.
import { sleep } from 'k6';
import { setupFixture, browse, doTransfer } from './lib/common.js';

const BASE_VUS = Number(__ENV.BASE_VUS || 5), SPIKE_VUS = BASE_VUS * 10;
export const options = {
  scenarios: { spike: { executor: 'ramping-vus', startVUs: BASE_VUS, stages: [
    { duration: '30s', target: BASE_VUS }, { duration: '10s', target: SPIKE_VUS }, { duration: '1m', target: SPIKE_VUS },
    { duration: '10s', target: BASE_VUS }, { duration: '1m', target: BASE_VUS }] } },
  thresholds: { http_req_failed: ['rate<0.05'], 'http_req_duration{name:accounts_list}': ['p(95)<2000'] },
};
export const setup = () => setupFixture(Number(__ENV.ACCOUNTS || 20));
export default function (data) {
  const c = data.customers[(__VU - 1) % data.customers.length];
  browse(c);
  if (Math.random() < 0.3) doTransfer(c, 100);
  sleep(0.5);
}
