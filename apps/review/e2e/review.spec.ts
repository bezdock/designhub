import { expect, type Page, test } from '@playwright/test';

type Commit = { sha: string; branch: string; message: string; paths: string[] };
const commits = (page: Page) => page.evaluate(() => (window as unknown as { __designhubDemo: { commits: Commit[] } }).__designhubDemo.commits);
const rows = (page: Page) => page.getByRole('option');

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/app?demo');
  await expect(page.getByRole('option', { selected: true })).toHaveCount(1);
  test.info().annotations.push({ type: 'errors', description: JSON.stringify(errors) });
  expect(errors).toEqual([]);
});

test('inbox lists PR items once, keyboard moves selection', async ({ page }) => {
  await expect(rows(page)).toHaveCount(25);
  await expect(page.getByRole('listbox', { name: /default branch/ })).toHaveCount(0);
  await expect(rows(page).first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('j');
  await expect(rows(page).nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('k');
  await expect(rows(page).first()).toHaveAttribute('aria-selected', 'true');
});

test('every view and item has its own address, so Back and shared links work', async ({ page }) => {
  await expect(page).toHaveTitle('Inbox · DesignHub');
  await page.getByRole('option', { name: /badge/ }).click();
  await expect(page).toHaveURL(/\/app\/review\/component\/badge\?demo$/);
  await expect(page).toHaveTitle('badge · Inbox · DesignHub');
  await page.keyboard.press('2');
  await expect(page).toHaveURL(/\/app\/tokens\?demo$/);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 2, name: 'badge', exact: true })).toBeVisible();
  await page.goto('/app/review/component/card?demo');
  await expect(page.getByRole('heading', { level: 2, name: 'card', exact: true })).toBeVisible();
  await page.goto('/app/screens/landing?demo');
  await expect(page.getByRole('heading', { level: 2, name: 'landing' })).toBeVisible();
  await expect(page.getByText('Goal: Log a shared expense in under 10 seconds.')).toBeVisible();
});

test('decisions queue until the review is submitted as one commit', async ({ page }) => {
  await page.getByRole('option', { name: /badge/ }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'badge', exact: true })).toBeVisible();
  await expect(page.getByTestId('cell-light-neutral-default')).toBeVisible();
  await page.keyboard.press('a');
  await expect(page.getByRole('option', { name: /badge/ })).toContainText('Approve');
  expect(await commits(page)).toEqual([]);
  // undo and queue again
  await page.getByRole('option', { name: /badge/ }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('region', { name: 'Review' })).toHaveCount(0);
  await page.keyboard.press('a');
  await page.getByRole('button', { name: 'Submit review' }).click();
  await expect(page.getByTestId('log')).toContainText('Submitted 1 decision · 0000001 on PR #7');
  await expect(rows(page)).toHaveCount(24);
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
  await expect(page.getByRole('option', { name: /minus/ })).toContainText('Reject');
  await page.keyboard.press('s');
  await expect(page.getByTestId('log')).toContainText('Submitted 1 decision');
  const [c] = await commits(page);
  expect(c!.paths.some((p) => /^design\/reviews\/\d{4}-\d{2}-\d{2}-minus\.md$/.test(p))).toBe(true);
});

test('approve all empties the PR, then default-branch leftovers surface', async ({ page }) => {
  await page.keyboard.press('Shift+A');
  await expect(page.getByRole('region', { name: 'Review' })).toContainText('24 approve');
  await page.keyboard.press('s');
  await expect(page.getByTestId('log')).toContainText('Submitted 24 decisions');
  await expect(page.getByRole('listbox', { name: /#7/ })).toHaveCount(0);
  // main still has its own in-review items until the PR merges
  await expect(page.getByRole('listbox', { name: /default branch/ }).getByRole('option')).toHaveCount(21);
  const all = await commits(page);
  expect(all).toHaveLength(1);
  expect(all[0]!.paths).toContain('design/components/card.contract.json');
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

test('app is always dark, with no theme switcher', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Change theme' })).toHaveCount(0);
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
    // the next item opens in place
    await expect(page.getByRole('heading', { level: 2 })).not.toHaveText('badge');
    const submit = page.getByRole('button', { name: 'Submit review' });
    await expect(submit).toBeInViewport();
    await submit.click();
    await expect(page.getByTestId('log')).toContainText('Submitted 1 decision');
    await page.getByRole('button', { name: 'Inbox' }).first().click();
    await expect(rows(page)).toHaveCount(24);
    const nav = page.getByRole('navigation', { name: 'Views' });
    for (const v of ['Tokens', 'Components', 'Icons', 'Flows']) {
      // Icons and Flows sit behind More, so the bar stays one row
      if (v === 'Icons' || v === 'Flows') await nav.locator('[aria-expanded]').click();
      await nav.getByRole('button', { name: v, exact: true }).first().click();
      await expect(page).toHaveURL(new RegExp(`/app/${v.toLowerCase()}\\?demo$`));
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await overflow(), v).toBeLessThanOrEqual(0);
    }
  });
});

test('landing explains the product and its demos respond', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Agents design it. You approve it.');
  // the hero opens on DesignHub with the proposal in it, not an empty inbox
  await expect(page.getByText('color.status.overdue').first()).toBeVisible();
  const versions = page.getByRole('list', { name: 'Versions of the landing screen' });
  await versions.scrollIntoViewIfNeeded();
  await expect(versions.locator('iframe')).toHaveCount(2);
  await page.getByRole('tab', { name: 'Expo' }).click();
  await expect(page.getByText('src/native/screens/Ledgers.tsx').first()).toBeVisible();
  await page.getByRole('list', { name: 'Steps' }).getByRole('button').nth(3).click();
  await expect(page.getByText('Token · new in this pull request')).toBeVisible();
  await page.getByRole('link', { name: 'Open the demo' }).first().click();
  await expect(page.getByRole('option', { selected: true })).toHaveCount(1);
});

test('a token change shows its blast radius', async ({ page }) => {
  await page.getByRole('option', { name: /moss\.600/ }).click();
  const reach = page.getByRole('region', { name: 'Blast radius' }).or(page.locator('section', { has: page.getByRole('heading', { name: 'Blast radius' }) }));
  await expect(reach.first()).toBeVisible();
  await expect(reach.first()).toContainText('color.action.primary');
});
