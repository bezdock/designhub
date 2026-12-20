import { expect, test } from '@playwright/test';

test('Twin ties each part to the render, and Screen only plays the screen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/app/screens/ledger?demo');
  const panel = page.getByRole('region', { name: 'In plain words' });
  await expect(panel.getByText('Balance', { exact: true })).toBeVisible();
  await expect(panel.getByText(/Now it says "Ben and Chloe owe you"/)).toBeVisible();
  // a tether per part, drawn to where the part landed on the render
  await expect(page.locator('path.dh-tie')).toHaveCount(4);
  await page.getByRole('group', { name: 'Beside the screen' }).getByRole('button', { name: 'File' }).click();
  const file = page.getByRole('region', { name: 'The file' });
  await expect(file.getByText('design/screens/ledger.screen')).toBeVisible();
  await expect(file.locator('.line-through').filter({ hasText: 'You are owed' })).toBeVisible();
  // the dock switches state
  await page.getByRole('group', { name: 'State' }).getByRole('button', { name: 'empty' }).click();
  await expect(page.frameLocator('iframe[title="ledger, empty"]').getByText('Nothing owed yet')).toBeVisible();
  await page.getByRole('group', { name: 'Beside the screen' }).getByRole('button', { name: 'Screen only' }).click();
  const frame = page.frameLocator('iframe[title="ledger prototype"]');
  await expect(frame.locator('[data-dh="ledger#page"]').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('variants: keeping one version drops the other pick', async ({ page }) => {
  await page.goto('/app/screens/landing?demo=all');
  const versions = page.getByRole('group', { name: 'Versions' });
  await versions.getByRole('button', { name: 'v2' }).click();
  await expect(page).toHaveURL(/\/app\/screens\/landing\.[\w-]+\?demo=all$/);
  await page.keyboard.press('a');
  await expect(page.getByRole('region', { name: 'Review' })).toContainText('1 queued');
  await versions.getByRole('button', { name: 'v1' }).click();
  await page.keyboard.press('a');
  await expect(page.getByRole('region', { name: 'Review' })).toContainText('1 queued');
});

test('a reviewer comments on a part and resolves another; both land in one commit', async ({ page }) => {
  await page.goto('/app/screens/ledger?demo');
  const panel = page.getByRole('region', { name: 'In plain words' });
  await panel.getByText('Balance', { exact: true }).hover();
  await page.getByRole('button', { name: 'Comment on this part' }).click();
  await page.getByLabel('Comment on Balance').fill('Name who owes you next to the figure.');
  await page.getByRole('button', { name: 'Queue' }).click();
  await expect(page.getByRole('region', { name: 'Review' })).toContainText('1 queued');
  await page.getByRole('button', { name: /ledgerline/ }).click();
  await page.getByRole('menuitem', { name: /All screens/ }).click();
  await page.getByRole('button', { name: 'Resolve comment' }).click();
  await expect(page.getByText('Resolved when you submit')).toBeVisible();
  await page.getByRole('region', { name: 'Review' }).getByRole('button', { name: 'Submit review' }).click();
  await expect(page.getByTestId('log')).toContainText('Submitted 2 decisions');
  const commits = await page.evaluate(() => (window as unknown as { __designhubDemo: { commits: { paths: string[]; message: string }[] } }).__designhubDemo.commits);
  expect(commits).toHaveLength(1);
  expect(commits[0]!.paths).toEqual(expect.arrayContaining(['design/comments/c-0001.md']));
  expect(commits[0]!.message).toMatch(/Commented: c-\d+ on ledger#/);
});
