// Stress: keep adding load past expected capacity to find the knee and verify graceful degradation (errors stay bounded, no data corruption).
import { sleep } from 'k6';
import { setupFixture, browse, doTransfer } from './lib/common.js';

const PEAK = Number(__ENV.PEAK || 100);
export const options = {
  scenarios: { stress: { executor: 'ramping-arrival-rate', startRate: 5, timeUnit: '1s', preAllocatedVUs: PEAK, maxVUs: PEAK * 2,
    stages: [{ target: 20, duration: '1m' }, { target: 50, duration: '2m' }, { target: PEAK, duration: '2m' }, { target: 0, duration: '1m' }] } },
  thresholds: { http_req_failed: ['rate<0.05'], http_req_duration: ['p(95)<3000'] },   // looser: we are looking for the breaking point
};
export const setup = () => setupFixture(Number(__ENV.ACCOUNTS || 30));
export default function (data) {
  const c = data.customers[Math.floor(Math.random() * data.customers.length)];
  browse(c);
  doTransfer(c, 100);
  sleep(0.2);
}
