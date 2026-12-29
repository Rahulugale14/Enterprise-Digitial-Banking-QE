// Load: realistic steady traffic. 70% browse / 30% transfer per iteration, ramp up, hold, ramp down.
import { sleep } from 'k6';
import { setupFixture, browse, doTransfer, defaultThresholds } from './lib/common.js';

const VUS = Number(__ENV.VUS || 20);
export const options = {
  scenarios: { steady: { executor: 'ramping-vus', startVUs: 0, gracefulRampDown: '10s',
    stages: [{ duration: __ENV.RAMP || '30s', target: VUS }, { duration: __ENV.HOLD || '2m', target: VUS }, { duration: '20s', target: 0 }] } },
  thresholds: defaultThresholds,
};
export const setup = () => setupFixture(VUS);
export default function (data) {
  const c = data.customers[(__VU - 1) % data.customers.length];   // one customer per VU: no cross-VU contention on a single account
  browse(c);
  if (Math.random() < 0.3) doTransfer(c, 100 + Math.floor(Math.random() * 400));
  sleep(1 + Math.random());
}
