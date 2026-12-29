import { config } from '../config';

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Poll until `fn` returns a truthy value or the timeout elapses. Use for async back-end effects; never for UI waits. */
export async function eventually<T>(fn: () => Promise<T | null | undefined | false>, opts: { timeout?: number; interval?: number; message?: string } = {}): Promise<T> {
  const { timeout = config.timeouts.poll, interval = 250, message = 'condition' } = opts;
  const deadline = Date.now() + timeout;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try { const v = await fn(); if (v) return v; } catch (e) { lastError = e; }
    await sleep(interval);
  }
  throw new Error(`Timed out after ${timeout}ms waiting for ${message}${lastError instanceof Error ? `: ${lastError.message}` : ''}`);
}
