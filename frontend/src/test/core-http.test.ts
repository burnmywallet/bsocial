import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, NetworkError, request } from '@/core';
import { setAccessToken, setRefreshHandler } from '@/core/session';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('the API client', () => {
  beforeEach(() => {
    setAccessToken(null);
    setRefreshHandler(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    setAccessToken(null);
    setRefreshHandler(null);
  });

  it('sends the session token on a request that needs one', async () => {
    setAccessToken('token-1');
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await request('/me');

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.authorization).toBe('Bearer token-1');
    expect(init.credentials).toBe('include');
  });

  it('sends no token on a request that establishes the session', async () => {
    setAccessToken('token-1');
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await request('/auth/login', { method: 'POST', auth: false, body: { email: 'a@b.co' } });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.authorization).toBeUndefined();
    expect(init.headers['content-type']).toBe('application/json');
    expect(init.body).toBe(JSON.stringify({ email: 'a@b.co' }));
  });

  it('renews the session once on a 401 and repeats the request with the new token', async () => {
    setAccessToken('stale');
    const seen: (string | undefined)[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        seen.push((init.headers as Record<string, string> | undefined)?.authorization);
        if (seen.length === 1) return jsonResponse({ error: { code: 'unauthorized' } }, 401);
        return jsonResponse({ id: 'me' });
      }),
    );
    setRefreshHandler(async () => 'fresh');

    const result = await request<{ id: string }>('/me');

    expect(result.id).toBe('me');
    expect(seen).toEqual(['Bearer stale', 'Bearer fresh']);
  });

  it('gives up after one renewal when the session cannot be renewed', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ error: { code: 'unauthorized', message: 'No' } }, 401));
    vi.stubGlobal('fetch', fetchMock);
    setRefreshHandler(async () => null);

    await expect(request('/me')).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('turns a failed response into an ApiError carrying the server code and message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({ error: { code: 'username_taken', message: 'That username is taken' } }, 409),
      ),
    );

    const failure = await request('/users').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).status).toBe(409);
    expect((failure as ApiError).code).toBe('username_taken');
    expect((failure as ApiError).message).toBe('That username is taken');
    expect((failure as ApiError).isConflict).toBe(true);
  });

  it('reports a dead network as a network error, not as a server answer', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(request('/me')).rejects.toBeInstanceOf(NetworkError);
  });

  it('returns nothing for a 204 and plain text for a non-JSON body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    await expect(request('/me')).resolves.toBeUndefined();

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('hello', { status: 200, headers: { 'content-type': 'text/plain' } })),
    );
    await expect(request('/ping')).resolves.toBe('hello');
  });
});
