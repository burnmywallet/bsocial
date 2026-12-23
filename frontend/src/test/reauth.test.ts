import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, clearReauthToken, getReauthToken, request, setReauthPrompt, setReauthToken } from '@/core';
import { setAccessToken, setRefreshHandler } from '@/core/session';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const refusal = () => jsonResponse({ error: { code: 'reauth_required', message: 'Confirm your password to do that' } }, 403);

describe('the second password check', () => {
  beforeEach(() => {
    setAccessToken('token-1');
    setRefreshHandler(null);
    setReauthPrompt(null);
    clearReauthToken();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    setAccessToken(null);
    clearReauthToken();
    setReauthPrompt(null);
  });

  it('sends the confirmation it already holds', async () => {
    setReauthToken('confirm-1', 600);
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await request('/api/v1/admin/users/x/suspend', { method: 'POST', body: { reason: 'abuse' } });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers['x-reauth-token']).toBe('confirm-1');
  });

  it('asks for the password when the server refuses, then repeats the request', async () => {
    const asked = vi.fn(async () => {
      setReauthToken('confirm-2', 600);
      return 'confirm-2';
    });
    setReauthPrompt(asked);
    const seen: (string | undefined)[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        seen.push((init.headers as Record<string, string> | undefined)?.['x-reauth-token']);
        if (seen.length === 1) return refusal();
        return jsonResponse({ status: 'suspended' });
      }),
    );

    const result = await request<{ status: string }>('/api/v1/admin/users/x/suspend', {
      method: 'POST',
      body: { reason: 'abuse' },
    });

    expect(asked).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([undefined, 'confirm-2']);
    expect(result.status).toBe('suspended');
  });

  it('shows the refusal when the person cancels the prompt', async () => {
    setReauthPrompt(async () => null);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(refusal()));

    await expect(request('/api/v1/admin/users/x/ban', { method: 'POST', body: {} })).rejects.toBeInstanceOf(ApiError);
  });

  it('asks once for two refusals that arrive together', async () => {
    const box: { release: ((value: string) => void) | null } = { release: null };
    const asked = vi.fn(
      () =>
        new Promise<string | null>((resolve) => {
          box.release = (value: string) => {
            setReauthToken(value, 600);
            resolve(value);
          };
        }),
    );
    setReauthPrompt(asked);
    let refusals = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const header = (init.headers as Record<string, string> | undefined)?.['x-reauth-token'];
        if (!header) {
          refusals += 1;
          return refusal();
        }
        return jsonResponse({ ok: true });
      }),
    );

    const first = request('/api/v1/a', { method: 'POST', body: {} });
    const second = request('/api/v1/b', { method: 'POST', body: {} });
    await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
    expect(refusals).toBe(2);
    box.release?.('confirm-3');
    await expect(Promise.all([first, second])).resolves.toEqual([{ ok: true }, { ok: true }]);
  });

  it('forgets a confirmation that has run out', () => {
    setReauthToken('old', 0);
    expect(getReauthToken()).toBeNull();
  });

  it('clears the confirmation on sign-out', () => {
    setReauthToken('confirm-4', 600);
    clearReauthToken();
    expect(getReauthToken()).toBeNull();
  });
});
