import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// The home header is one card: a cover, an avatar that sits on the cover's lower edge,
// the greeting and the two account links, then the counters. Three things can go wrong
// there without any text looking broken in a snapshot:
//
//   * the avatar drifts - it is pulled up with a negative margin, so if the row aligns it
//     to the greeting instead of to the cover, its overlap changes with the length of the
//     display name and with the width of the window;
//   * the cover is translucent, which lifts it into its own paint layer, so an avatar that
//     is not positioned paints *behind* it and bleeds through the gradient;
//   * a long display name runs past the card and is clipped by its rounded corner.
//
// These are measured rather than eyeballed: geometry for the drift and the collisions, and
// a hit test for the paint order.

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
  await expect(page.locator('main header.card')).toBeVisible();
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
    const header = document.querySelector('main header.card')!;
    const cover = header.querySelector(':scope > div:first-child');
    const avatar = header.querySelector('.rounded-full');
    const name = header.querySelector('h1');
    const handle = header.querySelector('.handle');
    const counters = header.querySelector(':scope > div:last-child');
    const actions = header.querySelector(':scope > div:nth-child(2) > div:last-child');
    const overlaps = (a: Box | null, b: Box | null) =>
      Boolean(a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom);
    const a = box(avatar);
    // Is the avatar painted on top of the cover? The cover is translucent, so this is a
    // paint-order question, not a layout one, and only a hit test answers it.
    const probe = a
      ? document
          .elementFromPoint(a.left + a.width / 2, a.top + Math.min(8, a.height / 4))
          ?.closest('.rounded-full')
      : null;
    return {
      header: box(header),
      cover: box(cover),
      avatar: a,
      name: box(name),
      handle: box(handle),
      counters: box(counters),
      avatarPaintedOnCover: probe === avatar,
      avatarHitsName: overlaps(a, box(name)),
      avatarHitsHandle: overlaps(a, box(handle)),
      avatarHitsCounters: overlaps(a, box(counters)),
      nameHitsActions: overlaps(box(name), box(actions)),
      nameClipped: name ? name.scrollWidth > name.clientWidth + 1 : null,
      nameInsideCard: box(name) && box(header) ? box(name)!.right <= box(header)!.right - 16 : null,
      pageScrollsSideways: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
}

const OVERLAP = 28; // how far the avatar hangs over the cover, in px

// 1024 is the width where the sidebar appears: the two columns are at their tightest
// there, which is where a fraction track used to push the page sideways.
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
      expect(m.cover && m.avatar).toBeTruthy();

      // The avatar sits on the cover's lower edge by the same amount at every width and in
      // both languages, instead of following the height of the greeting beside it.
      const overlap = m.cover!.bottom - m.avatar!.top;
      expect(overlap).toBeGreaterThan(OVERLAP - 1);
      expect(overlap).toBeLessThan(OVERLAP + 1);
      expect(m.avatarPaintedOnCover).toBe(true);

      expect(m.avatarHitsName).toBe(false);
      expect(m.avatarHitsHandle).toBe(false);
      expect(m.avatarHitsCounters).toBe(false);
      expect(m.nameHitsActions).toBe(false);
      expect(m.nameClipped).toBe(false);
      expect(m.nameInsideCard).toBe(true);
      expect(m.pageScrollsSideways).toBe(false);
    });
  }
}

test('a long display name wraps inside the header instead of being clipped', async ({ page, request }) => {
  const account = newAccount('Abdelrahman Mohamed El-Sayed Ibrahim');
  await register(request, account);
  await page.setViewportSize({ width: 320, height: 700 });
  await signIn(page, account);

  const m = await measure(page);
  // The avatar stays anchored even though the greeting beside it now wraps.
  expect(m.cover!.bottom - m.avatar!.top).toBeGreaterThan(OVERLAP - 1);
  expect(m.cover!.bottom - m.avatar!.top).toBeLessThan(OVERLAP + 1);
  expect(m.avatarPaintedOnCover).toBe(true);
  expect(m.nameClipped).toBe(false);
  expect(m.nameInsideCard).toBe(true);
  expect(m.avatarHitsName).toBe(false);
  expect(m.pageScrollsSideways).toBe(false);
});
