import { config } from '../config';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 } as const;
const SENSITIVE = /(password|otp|token|authorization|secret|cookie)/i;

/** Recursively masks sensitive keys so credentials never reach logs or reports. */
export function mask<T>(value: T): T {
  if (Array.isArray(value)) return value.map(mask) as unknown as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE.test(k) ? '***' : mask(v)])) as T;
  }
  return value;
}

export class Logger {
  constructor(private readonly scope: string) {}
  private emit(level: Exclude<keyof typeof LEVELS, 'silent'>, msg: string, ctx?: Record<string, unknown>) {
    if (LEVELS[level] < LEVELS[config.logLevel]) return;
    const line = JSON.stringify({ t: new Date().toISOString(), level, scope: this.scope, run: config.runId, msg, ...(ctx ? { ctx: mask(ctx) } : {}) });
    (level === 'error' ? console.error : console.log)(line);
  }
  debug(m: string, c?: Record<string, unknown>) { this.emit('debug', m, c); }
  info(m: string, c?: Record<string, unknown>) { this.emit('info', m, c); }
  warn(m: string, c?: Record<string, unknown>) { this.emit('warn', m, c); }
  error(m: string, c?: Record<string, unknown>) { this.emit('error', m, c); }
}
export const logger = (scope: string) => new Logger(scope);
