import { expect, type Page } from '@playwright/test';
import { test as apiTest } from './api.fixtures';
import { Pages } from '../pages';
import { AuthWorkflow } from '../workflows/UiWorkflows';
import type { ProvisionedCustomer } from '../workflows/SetupWorkflow';
import type { TokenPair } from '../types/domain';

/** Fast, deterministic sign-in: injects a REAL token pair (obtained through the API) before the app boots. */
export class UiSession {
  constructor(private readonly page: Page) {}
  async signInAs(who: { token: TokenPair; email: string }) {
    const auth = { access_token: who.token.accessToken, refresh_token: who.token.refreshToken,
      user: { id: who.token.userId, username: who.email, roles: who.token.roles, customer_id: who.token.customerId } };
    await this.page.addInitScript((v) => { try { localStorage.setItem('edb.auth', v); } catch { /* storage blocked */ } }, JSON.stringify(auth));
  }
  customer = (c: ProvisionedCustomer) => this.signInAs({ token: c.token, email: c.email });
}

interface UiFixtures { pages: Pages; ui: UiSession; authFlow: AuthWorkflow }

export const test = apiTest.extend<UiFixtures>({
  pages: async ({ page }, use) => { await use(new Pages(page)); },
  ui: async ({ page }, use) => { await use(new UiSession(page)); },
  authFlow: async ({ pages, api }, use) => { await use(new AuthWorkflow(pages, api)); },
});
export { expect };
