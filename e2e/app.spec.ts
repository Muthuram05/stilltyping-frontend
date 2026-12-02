import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { createHmac, randomUUID } from 'node:crypto';

// Must match backend/tests/e2e_server.py and fake_instagram.py
const WEBHOOK_SECRET = 'e2e-app-secret';
const IG_USER_ID = '17841499999999999';

/** Google first, then Instagram (skipped when this person already connected it). */
async function login(page: Page) {
  await page.goto('/');
  await page.getByRole('link', { name: 'Continue with Google' }).click();
  const connect = page.getByRole('link', { name: 'Connect Instagram' });
  const me = page.getByRole('button', { name: 'Account: @demo.creator' });
  await expect(connect.or(me)).toBeVisible();
  if (await connect.isVisible()) await connect.click();
  await expect(me).toBeVisible();
}

async function openTab(page: Page, name: string) {
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name }).click();
}

async function deleteAllRules(request: APIRequestContext) {
  const rules = await (await request.get('/api/rules')).json();
  for (const rule of rules) await request.delete(`/api/rules/${rule.id}`);
}

/** Sends a signed "comments" webhook exactly like Instagram would. */
async function comment(request: APIRequestContext, opts: { id: string; text: string; username: string; media: string }) {
  const body = JSON.stringify({
    object: 'instagram',
    entry: [
      {
        id: IG_USER_ID,
        time: Date.now(),
        changes: [
          {
            field: 'comments',
            value: {
              id: opts.id,
              text: opts.text,
              from: { id: `user-${opts.username}`, username: opts.username },
              media: { id: opts.media, media_product_type: 'REELS' },
            },
          },
        ],
      },
    ],
  });
  const signature = 'sha256=' + createHmac('sha256', WEBHOOK_SECRET).update(body).digest('hex');
  const res = await request.post('/webhook', {
    data: body,
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature },
  });
  expect(res.status()).toBe(200);
}

async function sentDms(request: APIRequestContext, commentId: string) {
  const sent = await (await request.get('/__fake__/sent')).json();
  return sent.dms.filter((d: { comment_id: string }) => d.comment_id === commentId);
}

test.beforeEach(async ({ page }) => {
  // A fresh browser is a first-timer, so the walkthrough would open over the form.
  // It has its own coverage; here it would only sit on top of the clicks.
  await page.addInitScript(() => localStorage.setItem('stilltyping.tour.v1', 'seen-in-e2e'));
  await login(page);
  await deleteAllRules(page.request);
  await page.reload();
  // Someone with no automations starts on the form
  await expect(page.getByRole('heading', { name: 'New automation' })).toBeVisible();
});

test('full flow: create automation, comment, receive DM, pause, edit, delete', async ({ page }) => {
  const run = randomUUID().slice(0, 8);
  // Desktop and mobile share the demo account and its activity, so each run's follower is its own
  const fan = `fan_${run}`;

  // 1. Create an automation for one reel
  // Step by step: picking where it listens, then the reel, each moves on by itself
  await page.getByRole('radio', { name: /^Comments ?On your reels/ }).click();
  await page.getByRole('searchbox', { name: 'Search reels' }).fill('budget');
  await page.getByRole('radio', { name: /Free budget template/ }).click();
  await page.getByLabel('Keywords').fill('budget, link');
  await page.getByRole('button', { name: 'Next: Reply' }).click();
  await page.getByLabel('Send them this DM').fill("Hey {username}! Here's the template: https://example.com/budget");
  await expect(page.getByLabel('DM preview')).toContainText('Hey @your_follower!');
  await page.getByLabel(/Public reply/).fill('Sent! Check your DMs 📩');
  await page.getByRole('button', { name: 'Next: Review' }).click();
  await page.getByLabel(/^Name in your list/).fill('Budget reel');
  // The review is drawn as Instagram, with the connected account
  const preview = page.getByLabel('Preview on Instagram');
  await expect(preview.getByText("Hey @your_follower! Here's the template: https://example.com/budget")).toBeVisible();
  await expect(preview.getByText('demo.creator').first()).toBeVisible();

  // 2. Try it, right there: nothing is sent
  const tryIt = page.getByRole('region', { name: 'Try it' });
  await tryIt.getByLabel('Try a comment').fill('BUDGET pls 🙏');
  await expect(tryIt).toContainText('This automation answers it');
  await tryIt.getByLabel('Try a comment').fill('nice video');
  await expect(tryIt).toContainText('Nothing answers this comment');
  await page.getByRole('button', { name: 'Create automation' }).click();

  const rule = page.getByRole('listitem', { name: 'Budget reel' });
  await expect(rule).toBeVisible();
  await expect(rule).toContainText('Free budget template');
  await expect(rule.getByText('budget', { exact: true })).toBeVisible();

  // 3. A follower comments on the reel -> they get the DM, once
  const c1 = `c1-${run}`;
  await comment(page.request, { id: c1, text: 'Budget please!!', username: fan, media: 'reel1' });
  await expect.poll(() => sentDms(page.request, c1)).toEqual([
    { comment_id: c1, text: `Hey @${fan}! Here's the template: https://example.com/budget` },
  ]);
  await comment(page.request, { id: c1, text: 'Budget please!!', username: fan, media: 'reel1' });

  await openTab(page, 'Activity');
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByText(`@${fan}`)).toBeVisible();
  await expect(page.locator('.pill-sent').first()).toHaveText('Sent');
  await openTab(page, 'Automations');
  await expect(rule).toContainText('1 DM sent');
  expect(await sentDms(page.request, c1)).toHaveLength(1);

  // Spam control: the same follower commenting again gets nothing more, and Activity says why
  const c1b = `c1b-${run}`;
  await comment(page.request, { id: c1b, text: 'budget??', username: fan, media: 'reel1' });
  await openTab(page, 'Activity');
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByText('Already sent this automation to them once').first()).toBeVisible();
  await openTab(page, 'Automations');
  expect(await sentDms(page.request, c1b)).toHaveLength(0);

  // Comments on other reels or without the keyword are ignored
  const c2 = `c2-${run}`;
  const c3 = `c3-${run}`;
  await comment(page.request, { id: c2, text: 'budget', username: 'fan_43', media: 'reel2' });
  await comment(page.request, { id: c3, text: 'love this', username: 'fan_44', media: 'reel1' });

  // 4. Pause -> no DM
  await rule.getByRole('button', { name: 'Pause' }).click();
  await expect(rule.getByText('Paused')).toBeVisible();
  const c4 = `c4-${run}`;
  await comment(page.request, { id: c4, text: 'link', username: 'fan_45', media: 'reel1' });

  // 5. Resume + edit to "all reels" -> comments on any reel work
  await rule.getByRole('button', { name: 'Resume' }).click();
  await rule.getByRole('button', { name: 'Open Budget reel' }).click();
  await expect(page.getByRole('heading', { name: 'Edit automation' })).toBeVisible();
  await page.getByRole('radio', { name: /All reels/ }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(rule).toContainText('All reels & posts');
  const c5 = `c5-${run}`;
  await comment(page.request, { id: c5, text: 'LINK', username: 'fan_46', media: 'reel3' });
  await expect.poll(async () => (await sentDms(page.request, c5)).length).toBe(1);

  for (const id of [c2, c3, c4]) expect(await sentDms(page.request, id)).toHaveLength(0);

  // 6. Delete
  page.once('dialog', (d) => d.accept());
  await rule.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText(/auto-replies yet/)).toBeVisible();
});

test('validation errors are shown in the form', async ({ page }) => {
  await page.getByRole('button', { name: 'Next: Reel' }).click();
  await page.getByRole('button', { name: 'Next: Trigger' }).click();
  await page.getByRole('button', { name: 'Next: Reply' }).click();
  await expect(page.getByRole('alert')).toContainText('Add at least one keyword');
});

test('log out and back in', async ({ page }) => {
  // The account chip in the header opens a menu with just Log out
  await page.getByRole('button', { name: 'Account: @demo.creator' }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page.getByRole('link', { name: 'Continue with Google' })).toBeVisible();
  expect((await page.request.get('/api/me')).status()).toBe(401);
  await login(page);
});

test('a forged sign-in callback is rejected', async ({ page }) => {
  await openTab(page, 'Account');
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.goto('/auth/google/callback?code=fake-google&state=forged');
  await expect(page.getByRole('alert')).toContainText('Sign-in expired');
  await expect(page.getByRole('link', { name: 'Continue with Google' })).toBeVisible();
});

test('Instagram cannot be connected without signing in first', async ({ page }) => {
  await openTab(page, 'Account');
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.goto('/auth/instagram');
  await expect(page.getByRole('alert')).toContainText('Sign in with Google first');
});

test('the plan meter and invite link are on Home', async ({ page }) => {
  await openTab(page, 'Home');
  await expect(page.getByRole('meter', { name: 'Replies used this month' })).toBeVisible();
  await expect(page.getByLabel('Your invite link')).toHaveValue(/\/\?ref=[A-Z0-9]{8}$/);
});

test('privacy policy page is public', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy policy' })).toBeVisible();
});

test('no horizontal scrolling', async ({ page }) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('spam filter: hides link spam on one reel, and it can be shown again', async ({ page }) => {
  const run = randomUUID().slice(0, 8);
  // On a phone the empty form covers the list: go back to it first
  const back = page.getByRole('button', { name: 'All automations' });
  if (await back.isVisible()) await back.click();
  await page.getByRole('tab', { name: /Spam filters/ }).click();
  await page.getByRole('button', { name: 'New spam filter' }).click();
  const editor = page.getByRole('form', { name: 'New spam filter' });
  await editor.getByRole('radio', { name: /Free budget template/ }).click();
  await expect(editor.getByRole('checkbox', { name: /Links and phone numbers/ })).toBeChecked();
  await editor.getByRole('button', { name: 'Next: Action' }).click();
  await editor.getByRole('button', { name: 'Next: Review' }).click();
  await editor.getByLabel(/^Name in your list/).fill(`No links ${run}`);
  await editor.getByRole('button', { name: 'Create filter' }).click();
  const card = page.getByRole('listitem', { name: `No links ${run}` });
  await expect(card).toContainText('Catches');

  // On that reel, a link is hidden; on another reel it stays
  await comment(page.request, { id: `s1-${run}`, text: 'follow me bit.ly/xyz', username: `spam_${run}`, media: 'reel1' });
  await comment(page.request, { id: `s2-${run}`, text: 'follow me bit.ly/xyz', username: `spam_${run}`, media: 'reel2' });
  await openTab(page, 'Activity');
  await page.getByRole('button', { name: 'Refresh' }).click();
  const hidden = page.locator('.act', { hasText: `spam_${run}` });
  await expect(hidden).toHaveCount(1);
  await expect(hidden).toContainText('Hidden');
  await expect(hidden).toContainText('Has a link');
  await hidden.getByRole('button', { name: 'Unhide' }).click();
  await expect(hidden).toContainText('Shown again');
});
