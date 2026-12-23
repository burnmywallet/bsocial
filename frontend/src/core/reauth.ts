/**
 * The short-lived proof that staff gave their password again.
 *
 * It lives in memory, not in storage: closing the tab should not leave a confirmation
 * lying around. The token lasts ten minutes server-side; the client keeps the same
 * deadline so it never sends one that has already expired.
 */

let token: string | null = null;
let expiresAt = 0;

/** The prompt a screen registers, so any request can ask for a password without knowing the UI. */
type ReauthPrompt = () => Promise<string | null>;

let prompt: ReauthPrompt | null = null;
let pending: Promise<string | null> | null = null;

export function getReauthToken(): string | null {
  if (!token) return null;
  if (Date.now() >= expiresAt) {
    token = null;
    expiresAt = 0;
    return null;
  }
  return token;
}

export function setReauthToken(value: string, seconds: number): void {
  token = value;
  // A second of slack so the client gives up before the server does.
  expiresAt = Date.now() + Math.max(0, seconds - 1) * 1000;
}

export function clearReauthToken(): void {
  token = null;
  expiresAt = 0;
}

export function setReauthPrompt(next: ReauthPrompt | null): void {
  prompt = next;
  if (!next) pending = null;
}

/**
 * Ask the person to confirm, and wait for the answer.
 *
 * Two requests that both hit the gate at the same moment share one prompt: asking twice
 * would be a second password box on top of the first.
 */
export function requestReauth(): Promise<string | null> {
  if (getReauthToken()) return Promise.resolve(getReauthToken());
  if (!prompt) return Promise.resolve(null);
  if (!pending) {
    pending = prompt().finally(() => {
      pending = null;
    });
  }
  return pending;
}
