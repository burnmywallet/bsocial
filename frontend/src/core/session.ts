/**
 * The signed-in session: the access token in memory, and the one refresh that renews it.
 *
 * Refresh tokens rotate and are single-use, so two concurrent refreshes make the second
 * look like a replayed token and revoke the session. Everything that needs a new token asks
 * `refreshSession`, and this module makes sure only one request is in flight.
 */
export type RefreshHandler = () => Promise<string | null>;

let accessToken: string | null = null;
let refreshHandler: RefreshHandler | null = null;
let refreshInFlight: Promise<string | null> | null = null;
const listeners = new Set<(token: string | null) => void>();

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
  for (const listener of listeners) listener(token);
}

export function setRefreshHandler(handler: RefreshHandler | null): void {
  refreshHandler = handler;
}

/** Called whenever the token changes, including when it is cleared. Returns an unsubscribe. */
export function subscribeToSession(listener: (token: string | null) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function runRefresh(): Promise<string | null> {
  if (!refreshHandler) return null;
  try {
    const token = await refreshHandler();
    setAccessToken(token);
    return token;
  } catch {
    setAccessToken(null);
    return null;
  }
}

/** Renew the session, sharing one request between every caller waiting on it. */
export function refreshSession(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = runRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}
