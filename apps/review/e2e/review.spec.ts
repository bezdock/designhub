import { expect, type Page, test } from '@playwright/test';

type Commit = { sha: string; branch: string; message: string; paths: string[] };
const commits = (page: Page) => page.evaluate(() => (window as unknown as { __designhubDemo: { commits: Commit[] } }).__designhubDemo.commits);
const rows = (page: Page) => page.getByRole('option');

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/?demo');
  await expect(page.getByRole('option', { selected: true })).toHaveCount(1);
  test.info().annotations.push({ type: 'errors', description: JSON.stringify(errors) });
  expect(errors).toEqual([]);
});

test('inbox lists PR items once, keyboard moves selection', async ({ page }) => {
  await expect(rows(page)).toHaveCount(8);
  await expect(page.getByRole('listbox', { name: /default branch/ })).toHaveCount(0);
  await expect(rows(page).first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('j');
  await expect(rows(page).nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('k');
  await expect(rows(page).first()).toHaveAttribute('aria-selected', 'true');
});

test('approve commits status, manifest and generated files to the PR branch', async ({ page }) => {
  await page.getByRole('option', { name: /badge/ }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'badge', exact: true })).toBeVisible();
  await expect(page.getByTestId('cell-light-neutral-default')).toBeVisible();
  await page.keyboard.press('a');
  await expect(page.getByTestId('log')).toContainText('Approved component badge · 0000001 on PR #7');
  await expect(rows(page)).toHaveCount(7);
  await expect(page.getByRole('option', { name: /badge/ })).toHaveCount(0);
  const [c] = await commits(page);
  expect(c!.branch).toBe('agent/ledger-badges');
  expect(c!.paths).toEqual(expect.arrayContaining(['design/components/badge.contract.json', 'design/manifest.json', 'design/generated/DESIGN.md']));
  expect(c!.message).toContain('Reviewed in DesignHub by @reviewer');
});

test('reject writes a review note without a modal', async ({ page }) => {
  await page.getByRole('option', { name: /minus/ }).click();
  await page.keyboard.press('r');
  const note = page.getByLabel('What should the agent change?');
  await expect(note).toBeFocused();
  await note.fill('Stroke ends look heavy at 16px; use 1.5 stroke.');
  await page.keyboard.press('Control+Enter');
  await expect(page.getByTestId('log')).toContainText('Rejected icon minus');
  const [c] = await commits(page);
  expect(c!.paths.some((p) => /^design\/reviews\/\d{4}-\d{2}-\d{2}-minus\.md$/.test(p))).toBe(true);
});

test('approve all empties the PR, then default-branch leftovers surface', async ({ page }) => {
  await page.keyboard.press('Shift+A');
  await expect(page.getByTestId('log')).toContainText('Approved 8 items');
  await expect(page.getByRole('listbox', { name: /#7/ })).toHaveCount(0);
  // main still has its own in-review items until the PR merges
  await expect(page.getByRole('listbox', { name: /default branch/ }).getByRole('option')).toHaveCount(4);
  const [c] = await commits(page);
  expect(c!.paths).toContain('design/components/card.contract.json');
});

test('catalog views render tokens, contrast, components, icons and flows', async ({ page }) => {
  await page.keyboard.press('2');
  await expect(page.getByRole('heading', { name: 'Contrast pairs' })).toBeVisible();
  await expect(page.getByText('text.default', { exact: true }).first()).toBeVisible();
  await page.keyboard.press('4');
  await expect(page.getByTestId('cell-dark-primary-hover')).toBeVisible();
  await page.keyboard.press('3');
  await expect(page.getByRole('img', { name: 'check 24px on dark' })).toBeVisible();
  await page.keyboard.press('5');
  await expect(page.getByTestId('flow-graph').getByText('Sign up')).toBeVisible();
});

test('theme toggle switches the app to dark', async ({ page }) => {
  await page.getByRole('button', { name: 'Change theme' }).click();
  await page.getByRole('button', { name: 'Change theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const bg = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  expect(bg).not.toBe('rgba(0, 0, 0, 0)');
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('list, then detail with thumb-reach actions, no sideways scroll', async ({ page }) => {
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.getByRole('option', { name: /badge/ }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'badge', exact: true })).toBeVisible();
    await expect(page.getByRole('listbox').first()).toBeHidden();
    expect(await overflow()).toBeLessThanOrEqual(0);
    const approve = page.getByRole('button', { name: 'Approve', exact: true });
    await expect(approve).toBeInViewport();
    await approve.click();
    await expect(page.getByTestId('log')).toContainText('Approved component badge');
    // the next item opens in place
    await expect(page.getByRole('heading', { level: 2 })).not.toHaveText('badge');
    await page.getByRole('button', { name: 'Inbox' }).first().click();
    await expect(rows(page)).toHaveCount(7);
    for (const v of ['Tokens', 'Icons', 'Parts', 'Flows']) {
      await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: v }).click();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await overflow(), v).toBeLessThanOrEqual(0);
    }
  });
});

test('landing explains the product and its demos respond', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Your agents design.');
  await page.getByRole('button', { name: 'Approve this card' }).click();
  await expect(page.getByText(/committed · /)).toBeVisible();
  await page.getByRole('button', { name: /You review it visually/ }).click();
  await expect(page.getByText('designhub review')).toBeVisible();
  await page.getByRole('button', { name: /Apply the fix|Show the mistake/ }).click();
  await page.getByRole('link', { name: 'Try the live demo' }).click();
  await expect(page.getByRole('option', { selected: true })).toHaveCount(1);
});
