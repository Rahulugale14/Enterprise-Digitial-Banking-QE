import type { AppConfig } from '../schema';
export const ci: Partial<AppConfig> = {
  baseUrl: 'http://localhost:8000', apiUrl: 'http://localhost:8000/api/v1',
  timeouts: { test: 90_000, expect: 10_000, action: 15_000, poll: 20_000 }, testSupportEnabled: true, logLevel: 'warn',
};
