import { expect, test } from '@playwright/test';

test('design/ cloud draws near the screen and follows the picked callout', async ({ page }) => {
  await page.goto('/');
  const fig = page.locator('#files figure');
  const chips = fig.getByRole('button');
  await expect(chips).toHaveCount(5);
  await expect(chips.nth(2)).toContainText('approved');
  await fig.scrollIntoViewIfNeeded();
  // the canvas has pixels once the cloud code loads
  await expect.poll(() => fig.locator('canvas').evaluate((c: HTMLCanvasElement) => c.width > 0 && c.toDataURL().length > 5000)).toBe(true);
  await chips.nth(3).click();
  await expect(chips.nth(3)).toHaveAttribute('aria-pressed', 'true');
  await expect(chips.nth(0)).toHaveAttribute('aria-pressed', 'false');
});
