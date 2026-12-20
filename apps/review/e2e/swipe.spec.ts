import { expect, type Page, test } from '@playwright/test';

test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });

// a real finger: touch events through the browser, so pointer events and touch-action behave as on a phone
async function swipe(page: Page, x0: number, y0: number, x1: number, y1: number) {
  const cdp = await page.context().newCDPSession(page);
  const at = (x: number, y: number) => [{ x, y }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(x0, y0) });
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(x0 + ((x1 - x0) * i) / 8, y0 + ((y1 - y0) * i) / 8) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('swipe steps through the screens on a phone', async ({ page }) => {
  await page.goto('/app?demo');
  const current = page.locator('[aria-current="step"]');
  await expect(current).toBeVisible();
  const first = await current.getAttribute('aria-label');
  await swipe(page, 320, 400, 80, 410);
  await expect(current).not.toHaveAttribute('aria-label', first!);
  await swipe(page, 80, 400, 320, 410);
  await expect(current).toHaveAttribute('aria-label', first!);
});

test('swipe moves between screens, and the sheet pulls up and down', async ({ page }) => {
  await page.goto('/app/screens/ledger?demo');
  await expect(page).toHaveTitle(/^ledger ·/);
  await expect(page.getByText(/checks? (pass|fail)/i)).toBeVisible();
  await expect(async () => {
    await swipe(page, 330, 450, 90, 455);
    await expect(page).not.toHaveTitle(/^ledger ·/, { timeout: 500 });
  }).toPass();
  await swipe(page, 90, 450, 330, 455);
  await expect(page).toHaveTitle(/^ledger ·/);
  const note = page.locator('button[aria-expanded]').first();
  const box = (await note.boundingBox())!;
  await swipe(page, box.x + 40, box.y + box.height / 2, box.x + 40, box.y - 200);
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  const handle = (await sheet.getByRole('button', { name: 'Close' }).boundingBox())!;
  await swipe(page, handle.x + handle.width / 2, handle.y + 10, handle.x + handle.width / 2, handle.y + 260);
  await expect(sheet).toBeHidden();
});

test('swipe on a component name goes to the next one', async ({ page }) => {
  await page.goto('/app/components/badge?demo');
  const h = page.getByRole('heading', { level: 1 });
  await expect(h).toHaveText('badge');
  const b = (await h.boundingBox())!;
  await swipe(page, 360, b.y + b.height / 2, 120, b.y + b.height / 2);
  await expect(h).toHaveText('button');
});
