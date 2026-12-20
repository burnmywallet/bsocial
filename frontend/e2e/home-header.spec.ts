import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// The home header is a compact identity row: the avatar, the name over the handle, and the
// way into settings, with the three counters in their own row underneath. Three things can
// go wrong there without any text looking broken in a snapshot:
//
//   * the greeting runs under the button beside it when the name is long, because the row
//     is a flex row and nothing stops the text from taking the whole width;
//   * the name escapes the header and is cut by the screen edge instead of ending in an
//     ellipsis;
//   * a long name, or a narrow window, pushes the page sideways.
//
// These are measured rather than eyeballed: geometry for the collisions and the containment,
// and a check for the page's own scroll width.

const PASSWORD = 'Str0ngPassw0rd!';

type Account = { email: string; username: string; displayName: string };

function newAccount(displayName = 'End To End'): Account {
  const suffix = Math.random().toString(36).slice(2, 8);
  return { email: `header-${suffix}@example.com`, username: `header${suffix}`, displayName };
}

async function register(request: APIRequestContext, account: Account): Promise<string> {
  const response = await request.post('/api/v1/auth/register', {
    data: {
      email: account.email,
      username: account.username,
      display_name: account.displayName,
      password: PASSWORD,
    },
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()).access_token as string;
}

async function signIn(page: Page, account: Account) {
  await page.goto('/login');
  await page.locator('input[type="email"]').fill(account.email);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL('**/home', { timeout: 30_000 });
  await expect(page.locator('main header')).toBeVisible();
}

// The language of a signed-in account is a saved preference: the session applies it on
// bootstrap, so it is set before signing in rather than poked into localStorage.
async function useLanguage(request: APIRequestContext, token: string, lang: 'en' | 'ar') {
  const response = await request.patch('/api/v1/me/settings', {
    headers: { authorization: `Bearer ${token}` },
    data: { language: lang },
  });
  expect(response.status(), await response.text()).toBe(200);
}

type Box = { x: number; y: number; width: number; height: number; top: number; right: number; bottom: number; left: number };

async function measure(page: Page) {
  return page.evaluate(() => {
    const box = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, right: r.right, bottom: r.bottom, left: r.left };
    };
    const header = document.querySelector('main header');
    const avatar = header?.querySelector('.rounded-full') ?? null;
    const name = header?.querySelector('h1') ?? null;
    const handle = header?.querySelector('.handle') ?? null;
    const actions = header?.querySelector(':scope > a:last-child') ?? null;
    const counters = document.querySelector('main header + div');
    const overlaps = (a: Box | null, b: Box | null) =>
      Boolean(a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom);
    const h = box(header);
    const n = box(name);
    return {
      header: h,
      avatar: box(avatar),
      name: n,
      handle: box(handle),
      counters: box(counters),
      counterLinks: counters ? counters.querySelectorAll('a').length : 0,
      avatarHitsName: overlaps(box(avatar), n),
      avatarHitsHandle: overlaps(box(avatar), box(handle)),
      nameHitsActions: overlaps(n, box(actions)),
      handleHitsActions: overlaps(box(handle), box(actions)),
      // A truncated name ends inside the header; an escaping one does not.
      nameInsideHeader: Boolean(h && n && n.left >= h.left - 0.5 && n.right <= h.right + 0.5),
      nameIsOneLine: Boolean(name && name.getBoundingClientRect().height < 2.2 * parseFloat(getComputedStyle(name).lineHeight || '0')),
      pageScrollsSideways: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
}

// 1024 is the width where the sidebar appears: the columns are at their tightest there.
for (const viewport of [{ width: 1280, height: 900 }, { width: 1024, height: 900 }, { width: 390, height: 844 }]) {
  for (const lang of ['en', 'ar'] as const) {
    test(`the home header holds together at ${viewport.width}px (${lang})`, async ({ page, request }) => {
      const account = newAccount();
      const token = await register(request, account);
      await useLanguage(request, token, lang);
      await page.setViewportSize(viewport);
      await signIn(page, account);
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');

      const m = await measure(page);
      expect(m.header && m.avatar && m.name && m.counters).toBeTruthy();
      expect(m.counterLinks).toBe(3);

      expect(m.avatarHitsName).toBe(false);
      expect(m.avatarHitsHandle).toBe(false);
      expect(m.nameHitsActions).toBe(false);
      expect(m.handleHitsActions).toBe(false);
      expect(m.nameInsideHeader).toBe(true);
      expect(m.nameIsOneLine).toBe(true);
      expect(m.pageScrollsSideways).toBe(false);
    });
  }
}

test('a long display name is cut with an ellipsis instead of pushing the row apart', async ({ page, request }) => {
  const account = newAccount('Abdelrahman Mohamed El-Sayed Ibrahim');
  await register(request, account);
  await page.setViewportSize({ width: 320, height: 700 });
  await signIn(page, account);

  const m = await measure(page);
  expect(m.nameInsideHeader).toBe(true);
  expect(m.nameIsOneLine).toBe(true);
  expect(m.nameHitsActions).toBe(false);
  expect(m.handleHitsActions).toBe(false);
  expect(m.pageScrollsSideways).toBe(false);
});
