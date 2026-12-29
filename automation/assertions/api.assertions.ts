import { expect } from '@playwright/test';
import type { z } from 'zod';
import type { ApiResult } from '../api/clients/BaseApiClient';
import { ApiErrorSchema, validate } from '../api/schemas';
import type { ApiServices } from '../api/services/services';

/** Asserts a standard error envelope: status, machine-readable code, correlation id, and (optionally) no leaked internals. */
export function expectError(res: ApiResult, status: number, code: string) {
  expect(res.status, `status (body: ${res.raw.slice(0, 300)})`).toBe(status);
  const body = validate(ApiErrorSchema, res.body, 'error envelope');
  expect(body.error.code).toBe(code);
  expect(res.raw, 'must not leak stack traces or internals').not.toMatch(/Traceback|\bat .+\.py|pymongo|mongomock|File "/);
  return body;
}

export function expectSchema<T extends z.ZodType>(res: ApiResult, schema: T, status = 200): z.infer<T> {
  expect(res.status, `status (body: ${res.raw.slice(0, 300)})`).toBe(status);
  return validate(schema, res.body);
}

/** Ledger proof: balanced, expected entry count, and every touched account's stored balance equals its ledger-derived balance. */
export async function expectLedgerIntegrity(api: ApiServices, reference: string, expectedEntries: number) {
  const led = (await api.testSupport.ledger(reference)).data;
  expect(led.balanced, 'debits must equal credits').toBe(true);
  expect(led.total_debits).toBe(led.total_credits);
  expect(led.entry_count).toBe(expectedEntries);
  // System accounts are shared by parallel tests; they are verified globally in the quiescent `invariants` project.
  for (const accountId of new Set(led.entries.map((e) => e.account_id).filter((id) => !id.startsWith('SYS-')))) {
    const c = (await api.testSupport.consistency(accountId)).data;
    expect(c.consistent, `account ${accountId} stored ${c.stored_balance} vs ledger ${c.ledger_balance}`).toBe(true);
  }
  return led;
}

export function expectSecurityHeaders(res: ApiResult) {
  expect(res.headers['x-content-type-options']).toBe('nosniff');
  expect(res.headers['x-frame-options']).toBeTruthy();
  expect(res.headers['content-security-policy']).toContain("default-src 'self'");
  expect(res.headers['x-correlation-id']).toBeTruthy();
}
