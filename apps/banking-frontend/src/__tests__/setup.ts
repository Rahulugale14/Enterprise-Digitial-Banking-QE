const BASE = 'http://localhost:8012';
const realFetch = globalThis.fetch.bind(globalThis);
// The app calls relative URLs (/api/v1/...); point them at the real backend started by globalSetup.
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
  realFetch(typeof input === 'string' && input.startsWith('/') ? `${BASE}${input}` : input, init)) as typeof fetch;
import '@testing-library/jest-dom/vitest';
