import type { AppConfig } from '../schema';
// Staging has no test-support surface: tests that need it must skip via the `testSupport` fixture.
export const staging: Partial<AppConfig> = {
  timeouts: { test: 120_000, expect: 15_000, action: 20_000, poll: 30_000 }, testSupportEnabled: false, logLevel: 'warn',
};
