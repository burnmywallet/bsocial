import { expect, request as playwrightRequest, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import {
  BASE_URL,
  authorization,
  clearCommentReaction,
  measurePicker,
  newAccount,
  pickerLocator,
  registerAndSignIn,
  setLanguage,
  signInThroughUi,
  type Account,
} from './support';

// The reaction picker is a popover, so whether it fits is a layout question that jsdom
// cannot answer. This opens it six times in a row at the two widths where it was reported
// broken: a panel narrowed on one open used to be measured as if that narrow width were
// its natural one on the next.

let api: APIRequestContext;
let account: Account;
let token: string;
let postId: string;

test.beforeAll(async () => {
  api = await playwrightRequest.newContext({ baseURL: BASE_URL });
  account = newAccount();
  token = await registerAndSignIn(api, account);
  const post = await api.post('/api/v1/posts', {
    headers: authorization(token),
    data: { body: `Picker fit ${Date.now()}`, visibility: 'public' },
  });
  expect(post.status(), await post.text()).toBe(201);
  postId = (await post.json()).id;
  const comment = await api.post(`/api/v1/posts/${postId}/comments`, {
    headers: authorization(token),
    data: { body: 'First comment' },
  });
  expect(comment.status(), await comment.text()).toBe(201);
});

test.afterAll(async () => {
  await api.dispose();
});

async function openThread(page: Page) {
  await page.goto(`/p/${postId}`);
  // The card also shows a "3 comments" counter; the action bar's own button is the one
  // that opens the thread, so match that name exactly.
  await page.getByRole('button', { name: /^(comment|تعليق)$/i }).first().click();
  const trigger = page.locator('li button[aria-expanded]').first();
  await expect(trigger).toBeVisible();
  // The thread's own fetch changes the card's height; measure only once it has landed.
  await expect(page.getByText('First comment', { exact: true })).toBeVisible();
  return trigger;
}

async function commentOnServer() {
  const listing = await api.get(`/api/v1/posts/${postId}/comments`, { headers: authorization(token) });
  return (await listing.json()).items[0] as { id: string; my_reaction: string | null };
}

async function commentReactionOnServer() {
  return (await commentOnServer()).my_reaction;
}

/** Enter opens with the first option focused, Tab moves on, Enter picks, Escape restores. */
async function keyboardWalk(page: Page) {
  // Start from no reaction so Enter on a kind sets it instead of taking it back.
  await clearCommentReaction(api, token, (await commentOnServer()).id);
  const trigger = await openThread(page);
  const picker = pickerLocator(page);
  const options = picker.getByRole('button');

  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(picker, 'Enter did not open the picker').toBeVisible();
  await expect(options.nth(0), 'the first option did not take focus').toBeFocused();

  await page.keyboard.press('Tab');
  await expect(options.nth(1), 'Tab did not reach the second option').toBeFocused();
  await page.keyboard.press('Enter');
  await expect(picker, 'Enter on an option did not close the picker').toBeHidden();
  await expect(trigger, 'focus did not return to the trigger').toBeFocused();
  await expect
    .poll(commentReactionOnServer, { message: 'the keyboard pick never reached the server', intervals: [200, 500, 1000] })
    .toBe('love');

  await page.keyboard.press('Enter');
  await expect(picker, 'the picker did not reopen').toBeVisible();
  await expect(options.nth(0), 'the first option did not take focus again').toBeFocused();
  await page.keyboard.press('Escape');
  await expect(picker, 'Escape did not close the picker').toBeHidden();
  await expect(trigger, 'Escape did not return focus to the trigger').toBeFocused();
}

async function measureRepeatedOpens(page: Page, width: number) {
  const trigger = await openThread(page);
  const picker = pickerLocator(page);
  const layouts: string[] = [];
  for (let open = 1; open <= 6; open += 1) {
    await trigger.click();
    await expect(picker, `open ${open}`).toBeVisible();
    const geometry = await measurePicker(page);
    expect(geometry, `open ${open} rendered no picker`).not.toBeNull();
    expect(geometry!.options, `open ${open}`).toHaveLength(6);
    expect(geometry!.left, `open ${open}: left edge off-screen`).toBeGreaterThanOrEqual(-0.5);
    expect(geometry!.right, `open ${open}: right edge off-screen`).toBeLessThanOrEqual(width + 0.5);
    for (const option of geometry!.options) {
      expect(option.inside, `open ${open}: ${option.label} outside the viewport`).toBe(true);
      expect(option.tappable, `open ${open}: ${option.label} is not tappable`).toBe(true);
    }
    layouts.push(`${Math.round(geometry!.left)}x${Math.round(geometry!.width)}`);

    await page.keyboard.press('Escape');
    await expect(picker, `open ${open} did not close`).toBeHidden();
    await expect(trigger, `open ${open} did not return focus`).toBeFocused();
  }
  // Every open lays out the same way: no width from an earlier open leaks into the next.
  expect(new Set(layouts).size, `layout changed between opens: ${layouts.join(', ')}`).toBe(1);
}

for (const width of [390, 320]) {
  test(`the comment reaction picker fits on every open at ${width}px, in both directions`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await setLanguage(api, token, 'en');
    await signInThroughUi(page, account);
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await measureRepeatedOpens(page, width);
    await keyboardWalk(page);

    // The same account, switched to Arabic the way a person switches it: the client
    // applies the account's language on the next load.
    await setLanguage(api, token, 'ar');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await measureRepeatedOpens(page, width);
    await keyboardWalk(page);
  });
}

test('the picker scrolls inside itself when neither side has room', async ({ page }) => {
  // The fallback path: neither side of the trigger can take the panel's full height, so it
  // is shortened to the room available and scrolls its own options.
  await page.setViewportSize({ width: 320, height: 800 });
  await setLanguage(api, token, 'en');
  await signInThroughUi(page, account);
  const trigger = await openThread(page);
  const picker = pickerLocator(page);
  await trigger.click();
  await expect(picker).toBeVisible();
  // Narrow enough that the options wrap to two rows, and short enough that the trigger,
  // once centred, has less room on either side than the panel wants.
  await page.setViewportSize({ width: 280, height: 240 });
  await centreVertically(page, trigger, 240);

  const clampNow = () =>
    picker.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return {
        client: element.clientHeight,
        scroll: element.scrollHeight,
        maxHeight: (element as HTMLElement).style.maxHeight,
        overflow: getComputedStyle(element).overflowY,
        top: box.top,
        bottom: box.bottom,
      };
    });

  await expect
    .poll(async () => (await clampNow()).maxHeight, {
      message: 'the panel was never clamped to the room available',
      intervals: [100, 200, 400],
    })
    .not.toBe('');
  const clamp = await clampNow();
  expect(clamp.scroll, 'the clamped panel does not scroll').toBeGreaterThan(clamp.client);
  expect(clamp.overflow).toBe('auto');
  expect(clamp.top, 'the clamped panel runs off the top').toBeGreaterThanOrEqual(0);
  expect(clamp.bottom, 'the clamped panel runs off the bottom').toBeLessThanOrEqual(240);

  // The last option is still reachable inside the shortened panel, and it works.
  await picker.getByRole('button').nth(5).click();
  await expect(picker).toBeHidden();
  await expect
    .poll(commentReactionOnServer, { message: 'the last kind never reached the server', intervals: [200, 500, 1000] })
    .toBe('angry');
});

/** Scrolls whichever ancestor actually scrolls until the trigger sits mid-viewport. */
async function centreVertically(page: Page, trigger: Locator, height: number) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const box = await trigger.boundingBox();
    if (!box) throw new Error('the trigger has no box');
    const delta = box.y + box.height / 2 - height / 2;
    if (Math.abs(delta) < 6) return;
    await trigger.evaluate((element, shift) => {
      for (let node = element.parentElement; node; node = node.parentElement) {
        const overflow = getComputedStyle(node).overflowY;
        if (/(auto|scroll)/.test(overflow) && node.scrollHeight > node.clientHeight) {
          node.scrollTop += shift;
          return;
        }
      }
      window.scrollBy(0, shift);
    }, delta);
    await page.waitForTimeout(200);
  }
}
