import { apiRoot, config } from './config';
import { ApiError, NetworkError, RequestTimeoutError } from './errors';
import { log } from './logger';
import { getReauthToken, requestReauth } from './reauth';
import { getAccessToken, refreshSession } from './session';

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Send the access token. Off for the endpoints that establish a session. */
  auth?: boolean;
  formData?: FormData;
  /** A 401 already renewed the token once; do not renew again on the retry. */
  retry?: boolean;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

async function parseError(response: Response): Promise<ApiError> {
  let code = 'http_error';
  let message = response.statusText || 'Request failed';
  let details: unknown;
  try {
    const payload = await response.json();
    if (payload?.error) {
      code = payload.error.code ?? code;
      message = payload.error.message ?? message;
      details = payload.error.details;
    }
  } catch {
    /* a non-JSON error body keeps the status text */
  }
  return new ApiError(response.status, code, message, details);
}

/**
 * The one way the client talks to the API.
 *
 * It owns the parts every request shares: the base URL, the token, one renewal on a 401,
 * a deadline, and turning a failed response into an `ApiError` the screens can act on.
 * Endpoints live in `lib/api.ts` and are written in terms of this function.
 */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true, formData, timeoutMs } = options;
  const headers: Record<string, string> = { accept: 'application/json', ...(options.headers ?? {}) };
  const token = auth ? getAccessToken() : null;
  if (token) headers.authorization = `Bearer ${token}`;
  // A confirmation the person already gave rides along; the server ignores it unless the
  // action needs one and it is still fresh.
  const reauth = auth ? getReauthToken() : null;
  if (reauth) headers['x-reauth-token'] = reauth;

  let payload: BodyInit | undefined;
  if (formData) {
    payload = formData;
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const controller = new AbortController();
  const deadline = setTimeout(
    () => controller.abort(),
    timeoutMs ?? (formData ? config.uploadTimeoutMs : config.requestTimeoutMs),
  );
  const startedAt = Date.now();

  let response: Response;
  try {
    response = await fetch(`${apiRoot}${path}`, {
      method,
      headers,
      body: payload,
      credentials: 'include',
      signal: controller.signal,
    });
  } catch (error) {
    // An abort is this client's own deadline, not a network failure: the two need
    // different words, because only one of them is worth retrying later.
    if (controller.signal.aborted) {
      log.warn('request timed out', { path, method, ms: Date.now() - startedAt });
      throw new RequestTimeoutError();
    }
    log.warn('request failed to reach the server', { path, method, error: String(error) });
    throw new NetworkError();
  } finally {
    clearTimeout(deadline);
  }

  log.debug('request', { path, method, status: response.status, ms: Date.now() - startedAt });

  if (response.status === 401 && auth && options.retry !== false) {
    const renewed = await refreshSession();
    if (renewed) {
      return request<T>(path, { ...options, retry: false });
    }
  }

  if (!response.ok) {
    const error = await parseError(response);
    // The server wants the password again before it will do this. Ask once, then retry
    // with the confirmation; a second refusal is shown to the person as it came.
    if (error.code === 'reauth_required' && auth && options.retry !== false) {
      const confirmed = await requestReauth();
      if (confirmed) return request<T>(path, { ...options, retry: false });
    }
    throw error;
  }
  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) return (await response.text()) as unknown as T;
  return (await response.json()) as T;
}
