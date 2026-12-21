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

test('on a phone, a swipe sideways shows the other theme and a swipe up the next case', async ({ page }) => {
  await page.goto('/app/screens/ledger?demo');
  const about = page.getByRole('complementary', { name: 'About this case' });
  await expect(about).toContainText('ledger, default');
  await expect(about).toContainText('Phone, light');
  const card = (await page.locator('iframe[title="ledger, default, light"]').boundingBox())!;
  const cx = card.x + card.width / 2, cy = card.y + Math.min(card.height, 240) / 2;
  await expect(async () => {
    await swipe(page, cx + 60, cy, cx - 60, cy + 4);
    await expect(about).toContainText('Phone, dark', { timeout: 500 });
  }).toPass();
  await expect(async () => {
    await swipe(page, cx, cy + 60, cx + 4, cy - 60);
    await expect(about).toContainText('ledger, empty', { timeout: 500 });
  }).toPass();
});

test('on a phone, two fingers pinch the board', async ({ page }) => {
  await page.goto('/app?demo');
  const zoom = page.getByRole('toolbar', { name: 'Board' });
  const pct = async () => Number((await zoom.getByText(/%$/).textContent())!.replace('%', ''));
  await expect(page.getByRole('button', { name: 'Open the welcome screen' })).toBeVisible();
  const start = await pct();
  const cdp = await page.context().newCDPSession(page);
  const pts = (d: number) => [{ x: 206 - d, y: 300, id: 1 }, { x: 206 + d, y: 300, id: 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(30) });
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(30 + i * 12) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(pct).toBeGreaterThan(start);
});
