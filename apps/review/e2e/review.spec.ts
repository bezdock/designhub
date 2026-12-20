import { expect, type Page, test } from '@playwright/test';

type Commit = { sha: string; branch: string; message: string; paths: string[] };
const commits = (page: Page) => page.evaluate(() => (window as unknown as { __designhubDemo: { commits: Commit[] } }).__designhubDemo.commits);
const dock = (page: Page) => page.getByRole('region', { name: 'Review' });
const spaces = (page: Page) => page.getByRole('navigation', { name: 'Spaces' }).first();

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/app?demo');
  await expect(dock(page)).toContainText('ledger');
  test.info().annotations.push({ type: 'errors', description: JSON.stringify(errors) });
  expect(errors).toEqual([]);
});

test('the board opens on the screen the pull request changed; j and k walk what is waiting', async ({ page }) => {
  await expect(page.getByRole('button', { name: /ledgerline/ })).toContainText('Pull request 12');
  await expect(dock(page)).toContainText(/ledger 1 of \d+/);
  // the comment the change answers, and the agent's own words for it
  await expect(page.getByText('Agent, in this pull request')).toBeVisible();
  await expect(page.getByText(/Now it says "Ben and Chloe owe you"/).first()).toBeVisible();
  await page.keyboard.press('j');
  await expect(dock(page)).toContainText(/2 of \d+/);
  await page.keyboard.press('k');
  await expect(dock(page)).toContainText(/ledger 1 of/);
});

test('every space and screen has its own address, so Back and shared links work', async ({ page }) => {
  await expect(page).toHaveTitle('Screens · DesignHub');
  await spaces(page).getByRole('button', { name: 'Components' }).click();
  await expect(page).toHaveURL(/\/app\/components\?demo$/);
  await page.getByRole('navigation', { name: 'Components' }).getByRole('button', { name: /card/ }).click();
  await expect(page).toHaveURL(/\/app\/components\/card\?demo$/);
  await expect(page).toHaveTitle('card · Components · DesignHub');
  await spaces(page).getByRole('button', { name: 'Tokens' }).click();
  await expect(page).toHaveURL(/\/app\/tokens\?demo$/);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'card' })).toBeVisible();
  // links from a check run or PR comment name the item
  await page.goto('/app/review/component/badge?demo');
  await expect(page.getByRole('heading', { level: 1, name: 'badge' })).toBeVisible();
  await page.goto('/app/review/screen/ledger?demo');
  await expect(page.getByText('Ledger screen, in plain words')).toBeVisible();
  await expect(page).toHaveURL(/\/app\/screens\/ledger\?demo$/);
  await page.goto('/app/brand?demo');
  await expect(page.getByText(/Log a shared expense in under 10 seconds/)).toBeVisible();
});

test('decisions queue until the review is submitted as one commit', async ({ page }) => {
  await page.goto('/app/components/badge?demo');
  await expect(dock(page)).toContainText('badge');
  await expect(page.getByRole('button', { name: 'neutral, default, light' })).toBeVisible();
  await page.keyboard.press('a');
  await expect(dock(page)).toContainText('1 queued');
  expect(await commits(page)).toEqual([]);
  await page.getByRole('navigation', { name: 'Components' }).getByRole('button', { name: /badge/ }).click();
  await page.keyboard.press('u');
  await expect(dock(page)).toContainText('0 queued');
  await page.keyboard.press('a');
  await dock(page).getByRole('button', { name: 'Submit review' }).click();
  await expect(page.getByTestId('log')).toContainText(/Submitted 1 decision · [0-9a-f]{7} on PR #12/);
  const [c] = await commits(page);
  expect(c!.branch).toBe('agent/ledger-badges');
  expect(c!.paths).toEqual(expect.arrayContaining(['design/components/badge.contract.json', 'design/manifest.json', 'design/generated/DESIGN.md']));
  expect(c!.message).toContain('Reviewed in DesignHub by @reviewer');
});

test('ask for changes writes a review note without leaving the board', async ({ page }) => {
  await page.goto('/app/review/icon/minus?demo');
  await expect(dock(page)).toContainText('minus');
  const note = page.getByLabel(/What should the agent change in/);
  // the keys attach once the board has loaded the item
  await expect(async () => {
    await page.keyboard.press('r');
    await expect(note).toBeFocused({ timeout: 500 });
  }).toPass();
  await note.fill('Stroke ends look heavy at 16px; use 1.5 stroke.');
  await page.keyboard.press('Control+Enter');
  await expect(dock(page)).toContainText('1 queued');
  await page.keyboard.press('s');
  await expect(page.getByTestId('log')).toContainText('Submitted 1 decision');
  const [c] = await commits(page);
  expect(c!.paths.some((p) => /^design\/reviews\/\d{4}-\d{2}-\d{2}-minus\.md$/.test(p))).toBe(true);
});

test('the agent question is answered on the board and lands in the same commit', async ({ page }) => {
  const q = page.getByText(/^The agent asks/).locator('..');
  await q.getByRole('button', { name: /^No, hide them/ }).click();
  await expect(q.getByRole('button', { name: /^No, hide them/ })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('a');
  await expect(dock(page)).toContainText('2 queued');
  await page.keyboard.press('s');
  await expect(page.getByTestId('log')).toContainText('Submitted 2 decisions');
  const [c] = await commits(page);
  expect(c!.message).toMatch(/Answered: q-\d+/);
  expect(c!.paths.some((p) => /^design\/questions\/q-\d+\.md$/.test(p))).toBe(true);
});

test('components, tokens and brand show their words or their file', async ({ page }) => {
  await spaces(page).getByRole('button', { name: 'Components' }).click();
  await page.getByRole('navigation', { name: 'Components' }).getByRole('button', { name: /button/ }).click();
  await page.getByRole('button', { name: 'primary, hover, dark' }).click();
  await expect(page.getByText('Rules the agent follows')).toBeVisible();
  await page.getByRole('group', { name: 'Beside it' }).getByRole('button', { name: 'File' }).click();
  await expect(page.getByText('design/components/button.contract.json')).toBeVisible();
  await spaces(page).getByRole('button', { name: 'Tokens' }).click();
  await page.getByRole('button', { name: /^danger/ }).first().click();
  await expect(page.getByText('design/tokens/themes/light.tokens.json').first()).toBeVisible();
  await page.getByRole('group', { name: 'Beside it' }).getByRole('button', { name: 'Plain words' }).click();
  await expect(page.getByText('color.danger', { exact: true })).toBeVisible();
  await spaces(page).getByRole('button', { name: 'Brand' }).click();
  await expect(page.getByText('In its own voice')).toBeVisible();
  await expect(page.getByRole('button', { name: 'minus' })).toBeVisible();
});

test('the theme follows the system until the switch is used', async ({ page }) => {
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  const bg = () => page.evaluate(() => getComputedStyle(document.body.firstElementChild!.firstElementChild!).backgroundColor);
  await page.emulateMedia({ colorScheme: 'light' });
  const light = await bg();
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await bg()).not.toBe(light);
  await page.getByRole('button', { name: 'Switch light and dark' }).first().click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('the repo pill holds the other pull requests and Setup', async ({ page }) => {
  await page.getByRole('button', { name: /ledgerline/ }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitemradio', { name: /#12/ })).toHaveAttribute('aria-checked', 'true');
  await menu.getByRole('menuitem', { name: /Setup/ }).click();
  await expect(page).toHaveURL(/\/app\/start\?demo$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Setup' })).toBeVisible();
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('step through screens, open one, queue and submit from your review', async ({ page }) => {
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await expect(page.getByRole('button', { name: 'ledger', exact: true })).toHaveAttribute('aria-current', 'step');
    await page.getByRole('button', { name: 'Previous screen' }).click();
    await expect(page.getByRole('button', { name: 'ledgers', exact: true })).toHaveAttribute('aria-current', 'step');
    await page.getByRole('button', { name: 'Next screen' }).click();
    await page.getByRole('button', { name: 'Open ledger' }).click();
    await expect(page).toHaveURL(/\/app\/screens\/ledger\?demo$/);
    await expect(page.getByText('Text changed')).toBeVisible();
    // the note pulls up Twin
    await page.getByRole('button', { expanded: false }).filter({ hasText: /said "You are owed"/ }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByText('Balance', { exact: true })).toBeVisible();
    await sheet.getByRole('button', { name: 'File' }).click();
    await expect(sheet.getByText(/color\.text\.muted \{\.owed\}/)).toBeVisible();
    await sheet.getByRole('button', { name: 'Close' }).click();
    const approve = page.getByRole('button', { name: 'Approve', exact: true });
    await expect(approve).toBeInViewport();
    await approve.click();
    await page.getByRole('button', { name: 'Submit 1' }).click();
    await expect(page).toHaveURL(/\/app\/review\?demo$/);
    await expect(page.getByText('design: review, approve 1')).toBeVisible();
    await page.getByRole('button', { name: 'Submit review' }).click();
    await expect(page.getByTestId('log')).toContainText('Submitted 1 decision');
    for (const v of ['Components', 'Tokens', 'Brand']) {
      await page.goto(`/app/${v.toLowerCase()}?demo`);
      await expect(page.getByRole('navigation', { name: 'Spaces' })).toBeVisible();
      expect(await overflow(), v).toBeLessThanOrEqual(0);
    }
  });
});

test('landing explains the product and its demos respond', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Design lives in your repo.');
  // the hero steps jump; the review pane renders the sample screen in light and dark
  await page.getByRole('group', { name: 'Steps' }).getByRole('button', { name: /Review/ }).click();
  await expect(page.getByText('Opened pull request #7')).toBeVisible();
  await expect(page.getByRole('img', { name: 'ledger, light and dark' }).first().locator('iframe')).toHaveCount(2);
  // the theme switch overrides the system theme and remembers it
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'System theme' }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  // the review demo takes the keys and submits one commit
  const queue = page.getByRole('list', { name: 'Screens in review' });
  await queue.scrollIntoViewIfNeeded();
  // the keys attach once the section is on screen
  await expect(async () => {
    await page.keyboard.press('a');
    await expect(queue.getByText('Approve')).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.keyboard.press('r');
  await page.keyboard.press('s');
  await expect(page.getByText('design: review, approve 1, reject 1')).toBeVisible();
  // the hook demo blocks a raw colour and lets the token through
  await page.getByRole('button', { name: 'rgb(3, 111, 79)' }).click();
  await expect(page.getByText('Error: PreToolUse:Edit hook denied this tool')).toBeVisible();
  await page.getByRole('button', { name: 'var(--color-action-primary)' }).click();
  await expect(page.getByText('Updated src/components/Button.tsx with 1 change')).toBeVisible();
  await page.getByRole('tab', { name: 'Expo' }).click();
  await expect(page.getByLabel(/src\/native\/screens\/Welcome\.tsx/)).toBeVisible();
  await page.getByRole('button', { name: 'New ledger' }).click();
  await expect(page.getByText('drift: 1 errors, 0 warnings')).toBeVisible();
  await page.getByRole('link', { name: 'Open the demo' }).first().click();
  await expect(dock(page)).toContainText('ledger');
});

test('a colour role shows everything it reaches', async ({ page }) => {
  await spaces(page).getByRole('button', { name: 'Tokens' }).click();
  const reach = page.locator('div', { has: page.getByText('Everything it reaches', { exact: true }) }).last();
  await expect(reach).toContainText('color.action.primary');
  await expect(reach.getByRole('button', { name: 'ledger', exact: true })).toBeVisible();
  await expect(reach).toContainText(/Label on it, light\s*[\d.]+ to 1/);
});
