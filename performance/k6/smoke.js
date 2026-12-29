// Smoke: 1 VU, proves the scripts, the environment and the core journey work before heavier tests.
import { sleep } from 'k6';
import { setupFixture, browse, doTransfer, defaultThresholds } from './lib/common.js';

export const options = { vus: 1, duration: __ENV.DURATION || '15s', thresholds: defaultThresholds };
export const setup = () => setupFixture(1);
export default function (data) {
  const c = data.customers[0];
  browse(c);
  doTransfer(c, 100);
  sleep(0.5);
}
