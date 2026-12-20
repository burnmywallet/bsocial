import { expect, type APIRequestContext, type Page } from '@playwright/test';

// Shared setup for the reaction picker specs. The picker is a popover, so whether it fits
// and whether its options can be tapped are layout questions that jsdom cannot answer:
// these helpers exist to measure them in a real browser against a real stack.
//
// Requests are kept deliberately few. The API limits sign-ins to ten a minute, and a spec
// that registers and signs in per case will trip that in CI, where every run shares one
// stack: one account per spec, signed in once per test, and the language switched through
// the account setting instead of another sign-in.

export const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:5173';

export const PASSWORD = 'Str0ngPassw0rd!';

export type Account = {
  displayName: string;
  username: string;
  email: string;
  password: string;
};

export function newAccount(prefix = 'pick'): Account {
  const suffix = Math.random().toString(36).slice(2, 8);
  return {
    displayName: 'Picker Fit',
    username: `${prefix}${suffix}`,
    email: `${prefix}-${suffix}@example.com`,
    password: PASSWORD,
  };
}

export function authorization(token: string) {
  return { authorization: `Bearer ${token}` };
}

/**
 * Sets the account's language.
 *
 * The language lives on the account, not in localStorage: the client applies
 * `settings.language` on sign-in and on every bootstrap, so a localStorage preference is
 * overwritten and an "Arabic" run would silently measure the English layout.
 */
export async function setLanguage(api: APIRequestContext, token: string, language: 'en' | 'ar') {
  const response = await api.patch('/api/v1/me/settings', {
    headers: authorization(token),
    data: { language },
  });
  expect(response.status(), await response.text()).toBe(200);
}

/** Registers an account and signs it in through the API, with its language already set. */
export async function registerAndSignIn(
  api: APIRequestContext,
  account: Account,
  language: 'en' | 'ar' = 'en',
) {
  const registered = await api.post('/api/v1/auth/register', {
    data: {
      email: account.email,
      username: account.username,
      display_name: account.displayName,
      password: account.password,
    },
  });
  expect(registered.status(), await registered.text()).toBe(201);
  const login = await api.post('/api/v1/auth/login', {
    data: { email: account.email, password: account.password },
  });
  expect(login.status(), await login.text()).toBe(200);
  const token = (await login.json()).access_token as string;
  await setLanguage(api, token, language);
  return token;
}

export async function signInThroughUi(page: Page, account: Account) {
  await page.goto('/login');
  await page.locator('input[type="email"]').fill(account.email);
  await page.locator('input[type="password"]').fill(account.password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL('**/home', { timeout: 30_000 });
}

/**
 * Clears the viewer's reaction on a comment, so a check that presses Enter on a kind is
 * always setting it rather than toggling it back off. Comment ids are shared by posts and
 * reels: reactions on both live on the comment.
 */
export async function clearCommentReaction(api: APIRequestContext, token: string, commentId: string) {
  const response = await api.delete(`/api/v1/comments/${commentId}/reaction`, { headers: authorization(token) });
  expect([200, 404], await response.text()).toContain(response.status());
}

/** The picker itself, as opposed to the tally group, which has no pressed option. */
export function pickerLocator(page: Page) {
  return page.locator('[role="group"]').filter({ has: page.locator('button[aria-pressed]') }).first();
}

export type Geometry = {
  left: number;
  right: number;
  width: number;
  height: number;
  options: { label: string; inside: boolean; tappable: boolean }[];
};

/** Measures the open picker and hit-tests every option, after the browser has painted. */
export async function measurePicker(page: Page): Promise<Geometry | null> {
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
  return page.evaluate(() => {
    const group = Array.from(document.querySelectorAll('[role="group"]')).find((element) =>
      element.querySelector('button[aria-pressed]'),
    );
    if (!group) return null;
    const box = group.getBoundingClientRect();
    const options = Array.from(group.querySelectorAll('button')).map((option) => {
      const rect = option.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return {
        label: option.getAttribute('aria-label') ?? '',
        inside:
          rect.left >= -0.5 &&
          rect.right <= window.innerWidth + 0.5 &&
          rect.top >= -0.5 &&
          rect.bottom <= window.innerHeight + 0.5,
        tappable: Boolean(hit && (option === hit || option.contains(hit))),
      };
    });
    return { left: box.left, right: box.right, width: box.width, height: box.height, options };
  });
}
