import { expect, test } from '@playwright/test';

test('screens board renders every screen and opens a clickable prototype', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/app?demo');
  await page.getByRole('button', { name: /^Screens/ }).first().click();
  const board = page.getByRole('list', { name: 'Screens' });
  await expect(board.getByRole('button', { name: /^Open screen/ })).toHaveCount(8);
  await expect(board.locator('iframe').first()).toBeVisible();
  await board.getByRole('button', { name: 'Open screen welcome', exact: true }).click();
  const frame = page.frameLocator('iframe[title="welcome prototype"]');
  await expect(frame.locator('[data-dh="welcome#page/stack-2/start"]')).toBeVisible();
  await frame.locator('[data-dh="welcome#page/stack-2/start"]').click();
  await expect(frame.locator('#dh-stage [data-dh="ledgers#page"]')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Checks' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('variants and comments show on the screen', async ({ page }) => {
  await page.goto('/app?demo');
  await page.getByRole('button', { name: /^Screens/ }).first().click();
  await page.getByRole('button', { name: 'Open screen landing', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Variants' }).getByRole('button', { name: 'landing.b' })).toBeVisible();
  await page.getByRole('button', { name: 'Screens', exact: true }).last().click();
  await page.getByRole('button', { name: 'Open screen ledger', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Comments' }).getByRole('listitem')).not.toHaveCount(0);
});
