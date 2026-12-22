import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAccessToken, refreshSession, setAccessToken, setRefreshHandler, subscribeToSession } from '@/core/session';

describe('the session', () => {
  afterEach(() => {
    setAccessToken(null);
    setRefreshHandler(null);
  });

  it('shares one renewal between everyone waiting on it', async () => {
    // Two concurrent refreshes would make the second look like a replayed token.
    const handler = vi.fn(async () => 'token-2');
    setRefreshHandler(handler);

    const [a, b, c] = await Promise.all([refreshSession(), refreshSession(), refreshSession()]);

    expect(handler).toHaveBeenCalledTimes(1);
    expect([a, b, c]).toEqual(['token-2', 'token-2', 'token-2']);
    expect(getAccessToken()).toBe('token-2');
  });

  it('starts a new renewal once the first has settled', async () => {
    const handler = vi.fn(async () => 'token-3');
    setRefreshHandler(handler);

    await refreshSession();
    await refreshSession();

    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('clears the token when the renewal fails, so nothing keeps using a dead one', async () => {
    setAccessToken('token-4');
    setRefreshHandler(async () => {
      throw new Error('revoked');
    });

    await expect(refreshSession()).resolves.toBeNull();
    expect(getAccessToken()).toBeNull();
  });

  it('tells subscribers whenever the token changes, and stops when they unsubscribe', () => {
    const seen: (string | null)[] = [];
    const stop = subscribeToSession((token) => seen.push(token));

    setAccessToken('a');
    setAccessToken(null);
    stop();
    setAccessToken('b');

    expect(seen).toEqual(['a', null]);
  });
});
