import type { APIRequestContext, APIResponse } from '@playwright/test';
import { config } from '../../config';
import { logger, mask } from '../../utils/logger';
import { uuid } from '../../utils/ids';

const log = logger('api');

export interface RequestOptions {
  data?: unknown;
  form?: Record<string, string | number | boolean | { name: string; mimeType: string; buffer: Buffer }>;
  params?: Record<string, string | number | boolean | undefined>;
  headers?: Record<string, string>;
  token?: string;
  timeout?: number;
}

/** Result wrapper: keeps raw status/headers for negative tests; `.data` is the strict success accessor. */
export class ApiResult<T = unknown> {
  constructor(readonly status: number, readonly headers: Record<string, string>, readonly body: T, readonly durationMs: number,
              readonly correlationId: string, readonly raw: string) {}
  get ok() { return this.status >= 200 && this.status < 300; }
  /** Success accessor. Throws with full context when the call did not succeed. */
  get data(): T {
    if (!this.ok) throw new Error(`Expected 2xx but got ${this.status} (corr ${this.correlationId}): ${this.raw.slice(0, 500)}`);
    return this.body;
  }
  /** Error code from the standard error envelope, if any. */
  get errorCode(): string | undefined {
    return (this.body as { error?: { code?: string } } | null)?.error?.code;
  }
}

function parseBody(raw: string): unknown {
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return raw; }
}

/** Asserts a precondition call succeeded (throws with full context otherwise). Use instead of a bare `.data;` expression. */
export function ok<T>(res: ApiResult<T>): T { return res.data; }

function definedOnly(p?: Record<string, string | number | boolean | undefined>): Record<string, string | number | boolean> | undefined {
  if (!p) return undefined;
  return Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) as Record<string, string | number | boolean>;
}

export class BaseApiClient {
  constructor(private readonly ctx: APIRequestContext, private readonly baseUrl: string = config.apiUrl) {}

  async request<T = unknown>(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, opts: RequestOptions = {}): Promise<ApiResult<T>> {
    const correlationId = uuid();
    const headers: Record<string, string> = { 'X-Correlation-Id': correlationId, ...opts.headers };
    if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
    const started = Date.now();
    const res: APIResponse = await this.ctx.fetch(`${this.baseUrl}${path}`, {
      method, headers, data: opts.data, multipart: opts.form, params: definedOnly(opts.params), timeout: opts.timeout ?? config.timeouts.action, failOnStatusCode: false,
    });
    const raw = await res.text();
    const body: unknown = parseBody(raw);
    const durationMs = Date.now() - started;
    log.debug(`${method} ${path} -> ${res.status()}`, { correlationId, durationMs, request: opts.data ? mask(opts.data) : undefined });
    return new ApiResult<T>(res.status(), res.headers(), body as T, durationMs, correlationId, raw);
  }
  get = <T>(path: string, o?: RequestOptions) => this.request<T>('GET', path, o);
  post = <T>(path: string, o?: RequestOptions) => this.request<T>('POST', path, o);
  patch = <T>(path: string, o?: RequestOptions) => this.request<T>('PATCH', path, o);
  del = <T>(path: string, o?: RequestOptions) => this.request<T>('DELETE', path, o);
}
