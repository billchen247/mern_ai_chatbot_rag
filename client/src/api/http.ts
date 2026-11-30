export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const API = '/api/v1';

export function csrfToken(): string {
  const m = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

export function baseHeaders(method: string, json: boolean): Record<string, string> {
  const h: Record<string, string> = {};
  if (json) h['Content-Type'] = 'application/json';
  if (method !== 'GET') h['X-CSRF-Token'] = csrfToken();
  return h;
}

export async function toApiError(res: Response): Promise<ApiError> {
  try {
    const body = await res.json();
    return new ApiError(res.status, body?.error?.code ?? 'ERROR', body?.error?.message ?? res.statusText);
  } catch {
    return new ApiError(res.status, 'ERROR', res.statusText || 'Request failed');
  }
}

let refreshing: Promise<boolean> | null = null;
/** Try to rotate the session once (deduped across concurrent callers). */
export function refreshSession(): Promise<boolean> {
  refreshing ??= fetch(`${API}/auth/refresh`, { method: 'POST', credentials: 'same-origin', headers: baseHeaders('POST', false) })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** fetch() with CSRF header and a single transparent refresh-and-retry on 401. */
export async function apiFetch(path: string, init: RequestInit & { json?: unknown; skipRefresh?: boolean } = {}): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase();
  const isForm = init.body instanceof FormData;
  const doFetch = () =>
    fetch(`${API}${path}`, {
      ...init,
      method,
      credentials: 'same-origin',
      headers: { ...baseHeaders(method, !isForm && init.json !== undefined), ...(init.headers as Record<string, string>) },
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    });
  let res = await doFetch();
  if (res.status === 401 && !init.skipRefresh && !path.startsWith('/auth/') && (await refreshSession())) res = await doFetch();
  return res;
}

export async function request<T>(path: string, init: Parameters<typeof apiFetch>[1] = {}): Promise<T> {
  const res = await apiFetch(path, init);
  if (!res.ok) throw await toApiError(res);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}
