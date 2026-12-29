export interface AuthState {
  access_token: string;
  refresh_token: string;
  user: { id: string; username: string; roles: string[]; customer_id: string | null };
}

export class ApiException extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

const KEY = 'edb.auth';
export const loadAuth = (): AuthState | null => {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as AuthState) : null;
  } catch {
    return null;
  }
};
export const saveAuth = (a: AuthState | null) => (a ? localStorage.setItem(KEY, JSON.stringify(a)) : localStorage.removeItem(KEY));

let onSessionExpired: () => void = () => undefined;
export const setSessionExpiredHandler = (fn: () => void) => (onSessionExpired = fn);

async function raw(path: string, init: RequestInit = {}, token?: string): Promise<Response> {
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(`/api/v1${path}`, { ...init, headers });
}

let refreshing: Promise<boolean> | null = null;
async function tryRefresh(): Promise<boolean> {
  const auth = loadAuth();
  if (!auth) return false;
  refreshing ??= (async () => {
    const r = await raw('/auth/refresh', { method: 'POST', body: JSON.stringify({ refresh_token: auth.refresh_token }) });
    if (!r.ok) return false;
    saveAuth((await r.json()) as AuthState);
    return true;
  })().finally(() => (refreshing = null));
  return refreshing;
}

export async function api<T = unknown>(path: string, init: RequestInit = {}, opts: { auth?: boolean } = { auth: true }): Promise<T> {
  const useAuth = opts.auth !== false;
  let res = await raw(path, init, useAuth ? loadAuth()?.access_token : undefined);
  if (res.status === 401 && useAuth) {
    const body = await res.clone().json().catch(() => null);
    const code = body?.error?.code;
    if ((code === 'TOKEN_EXPIRED') && (await tryRefresh())) {
      res = await raw(path, init, loadAuth()?.access_token);
    } else if (code === 'TOKEN_EXPIRED' || code === 'SESSION_REVOKED' || code === 'INVALID_TOKEN') {
      saveAuth(null);
      onSessionExpired();
      // The user is being sent to the login page; abandon the request instead of rejecting into callers that would
      // otherwise log an unhandled rejection or set state on unmounted components.
      return new Promise<T>(() => undefined);
    }
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const e = data?.error ?? {};
    throw new ApiException(res.status, e.code ?? 'UNKNOWN', e.message ?? res.statusText, e.details);
  }
  return data as T;
}

export const post = <T,>(path: string, body?: unknown, headers?: Record<string, string>, auth = true) =>
  api<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body), headers }, { auth });

export async function downloadFile(path: string, filename: string) {
  const res = await raw(path, {}, loadAuth()?.access_token);
  if (!res.ok) throw new ApiException(res.status, 'DOWNLOAD_FAILED', 'Download failed');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ---- money: integer minor units only, never floats ----
export const formatMoney = (minor: number): string => {
  const neg = minor < 0;
  const abs = Math.abs(minor);
  const rupees = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}₹${rupees}.${(abs % 100).toString().padStart(2, '0')}`;
};
export const parseRupees = (s: string): number | null => {
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(s.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0) : null;
};
