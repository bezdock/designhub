import { expect, test } from '@playwright/test';

test('screens board renders every screen and opens a clickable prototype', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/app?demo');
  await page.getByRole('navigation', { name: 'Views' }).first().getByRole('button', { name: 'Repos' }).click();
  const board = page.getByRole('list', { name: 'Screens' });
  await expect(board.getByRole('button', { name: /^Open screen/ })).toHaveCount(8);
  await expect(board.locator('iframe').first()).toBeVisible();
  await board.getByRole('button', { name: 'Open screen welcome', exact: true }).click();
  await expect(page.getByRole('img', { name: 'welcome, light' })).toBeVisible();
  await page.getByText('Details', { exact: true }).click();
  await page.getByRole('button', { name: 'Prototype' }).click();
  const frame = page.frameLocator('iframe[title="welcome prototype"]');
  await expect(frame.locator('[data-dh="welcome#page/stack-2/start"]')).toBeVisible();
  await frame.locator('[data-dh="welcome#page/stack-2/start"]').click();
  await expect(frame.locator('#dh-stage [data-dh="ledgers#page"]')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Checks' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('variants and comments show on the screen', async ({ page }) => {
  await page.goto('/app?demo');
  await page.getByRole('navigation', { name: 'Views' }).first().getByRole('button', { name: 'Repos' }).click();
  await page.getByRole('button', { name: 'Open screen landing', exact: true }).click();
  const versions = page.getByRole('group', { name: 'Versions' });
  await versions.getByRole('button', { name: 'v2' }).click();
  await page.getByRole('button', { name: 'Use v2' }).click();
  await expect(page.getByRole('button', { name: 'Keeping v2' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Review' })).toContainText('1 approval');
  // picking the other version swaps the pick instead of keeping both
  await versions.getByRole('button', { name: 'v1' }).click();
  await page.getByRole('button', { name: 'Use v1' }).click();
  await expect(page.getByRole('region', { name: 'Review' })).toContainText('1 approval');
  await page.getByRole('button', { name: 'Back to screens' }).click();
  await page.getByRole('button', { name: 'Open screen ledger', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Comments' }).getByRole('listitem')).not.toHaveCount(0);
});

test('a reviewer comments on a screen and resolves another; both land in one commit', async ({ page }) => {
  await page.goto('/app?demo');
  await page.getByRole('navigation', { name: 'Views' }).first().getByRole('button', { name: 'Repos' }).click();
  await page.getByRole('button', { name: 'Open screen ledger', exact: true }).click();
  const comments = page.getByRole('region', { name: 'Comments' });
  await expect(page.locator('#dh-more')).toHaveAttribute('open', '');
  await comments.getByLabel('On').fill('ledger#balance');
  await comments.getByLabel('Comment').fill('Name who owes you next to the figure.');
  await comments.getByRole('button', { name: 'Add comment' }).click();
  await expect(comments.getByText('queued')).toBeVisible();
  await comments.getByRole('button', { name: 'Resolve' }).first().click();
  await expect(page.getByRole('region', { name: 'Review' })).toContainText('2 comment');
  await page.getByRole('button', { name: 'Submit review' }).click();
  await expect(page.getByTestId('log')).toContainText('Submitted 2 decisions');
  const commits = await page.evaluate(() => (window as unknown as { __designhubDemo: { commits: { paths: string[]; message: string }[] } }).__designhubDemo.commits);
  expect(commits).toHaveLength(1);
  expect(commits[0]!.paths).toEqual(expect.arrayContaining(['design/comments/c-0004.md', 'design/comments/c-0001.md']));
  expect(commits[0]!.message).toContain('Commented: c-0004 on ledger#balance');
});
