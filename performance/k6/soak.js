// Soak: moderate load for hours to expose leaks, connection exhaustion, growing latency. Run server with ACCESS_TTL_SECONDS >= test length.
import { sleep } from 'k6';
import { setupFixture, browse, doTransfer, defaultThresholds } from './lib/common.js';

const VUS = Number(__ENV.VUS || 10);
export const options = { vus: VUS, duration: __ENV.DURATION || '2h', thresholds: { ...defaultThresholds, http_req_duration: ['p(95)<800'] } };
export const setup = () => setupFixture(VUS);
export default function (data) {
  const c = data.customers[(__VU - 1) % data.customers.length];
  browse(c);
  if (Math.random() < 0.2) doTransfer(c, 100);
  sleep(2 + Math.random() * 2);
}
