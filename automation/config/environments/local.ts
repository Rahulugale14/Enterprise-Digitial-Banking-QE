import type { AppConfig } from '../schema';
export const local: Partial<AppConfig> = {
  baseUrl: 'http://localhost:8000', apiUrl: 'http://localhost:8000/api/v1',
  timeouts: { test: 60_000, expect: 7_000, action: 10_000, poll: 15_000 }, testSupportEnabled: true,
};
