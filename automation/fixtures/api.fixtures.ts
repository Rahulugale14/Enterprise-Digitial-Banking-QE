import { test as base, request as pwRequest } from '@playwright/test';
import { BaseApiClient } from '../api/clients/BaseApiClient';
import { ApiServices } from '../api/services/services';
import { SessionManager } from '../api/services/SessionManager';
import { SetupWorkflow } from '../workflows/SetupWorkflow';
import { config } from '../config';
import { createDriver } from '../database/DbFactory';
import { Repositories } from '../database/repositories/repositories';
import type { TokenPair } from '../types/domain';

interface TestFixtures { api: ApiServices; sessions: SessionManager; setup: SetupWorkflow; db: Repositories }
interface WorkerFixtures { adminSession: TokenPair; workerApi: ApiServices }

export const test = base.extend<TestFixtures, WorkerFixtures>({
  // Worker-scoped: one admin login per worker (read-mostly identity, no shared mutable data)
  workerApi: [async ({}, use) => {
    const ctx = await pwRequest.newContext();
    await use(new ApiServices(new BaseApiClient(ctx)));
    await ctx.dispose();
  }, { scope: 'worker' }],
  adminSession: [async ({ workerApi }, use) => { await use(await new SessionManager(workerApi).staff('admin')); }, { scope: 'worker' }],

  api: async ({ request }, use) => { await use(new ApiServices(new BaseApiClient(request))); },
  sessions: async ({ api }, use) => { await use(new SessionManager(api)); },
  db: async ({ api }, use) => { const d = createDriver(api.testSupport); await use(new Repositories(d)); await d.close(); },
  setup: async ({ api, sessions, adminSession }, use) => {
    const wf = new SetupWorkflow(api, sessions, adminSession);
    await use(wf);
    if (config.testSupportEnabled && process.env['KEEP_DATA'] !== 'true') await wf.cleanup();
  },
});
export { expect } from '@playwright/test';
