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
  await expect(spaces(page)).toBeVisible();
  test.info().annotations.push({ type: 'errors', description: JSON.stringify(errors) });
  expect(errors).toEqual([]);
});

test('the board lays out every screen; one opens on its cases, and j and k walk what is waiting', async ({ page }) => {
  await expect(page.getByRole('button', { name: /ledgerline/ })).toContainText('Pull request 12');
  const board = page.getByRole('application', { name: 'Screens board' });
  await expect(board.getByRole('button', { name: 'Open the ledger screen' })).toBeVisible();
  await expect(board.getByText('Changed').first()).toBeVisible();
  await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: /^ledger In review/ }).click();
  await expect(page).toHaveURL(/\/app\/screens\/ledger\?demo$/);
  await expect(page.getByRole('navigation', { name: 'Cases' })).toContainText('Empty');
  // the change, in the agent's own words, beside the comment it answers
  await expect(page.getByText(/Now it says "Ben and Chloe owe you"/).first()).toBeVisible();
  await page.keyboard.press('j');
  await expect(page).not.toHaveURL(/\/app\/screens\/ledger\?demo$/);
  await page.keyboard.press('k');
  await expect(page).toHaveURL(/\/app\/screens\/ledger\?demo$/);
});

test('every space and screen has its own address, so Back and shared links work', async ({ page }) => {
  await expect(page).toHaveTitle('Screens · DesignHub');
  await spaces(page).getByRole('button', { name: 'Components' }).click();
  await expect(page).toHaveURL(/\/app\/components\?demo$/);
  await page.getByRole('navigation', { name: 'Components' }).getByRole('button', { name: /^card/ }).click();
  await expect(page).toHaveURL(/\/app\/components\/card\?demo$/);
  await expect(page).toHaveTitle('card · Components · DesignHub');
  await spaces(page).getByRole('button', { name: 'Global styles' }).click();
  await expect(page).toHaveURL(/\/app\/tokens\?demo$/);
  await page.goBack();
  await expect(page.getByRole('combobox', { name: 'Component' })).toHaveValue('card');
  // links from a check run or PR comment name the item
  await page.goto('/app/review/component/cta?demo');
  await expect(page.getByRole('combobox', { name: 'Component' })).toHaveValue('cta');
  await page.goto('/app/review/screen/ledger?demo');
  await expect(page.getByRole('combobox', { name: 'Screen' })).toHaveValue('ledger');
  await expect(page).toHaveURL(/\/app\/screens\/ledger\?demo$/);
  await page.goto('/app/brand?demo');
  await expect(page.getByText(/Log a shared expense in under 10 seconds/)).toBeVisible();
});

test('decisions queue until the review is submitted as one commit', async ({ page }) => {
  await page.goto('/app/components/cta?demo');
  await expect(page.getByRole('combobox', { name: 'Component' })).toHaveValue('cta');
  await page.keyboard.press('a');
  await expect(dock(page)).toContainText('1 queued');
  expect(await commits(page)).toEqual([]);
  await expect(page).toHaveURL(/\/app\/components\/cta\?demo$/);
  await page.keyboard.press('u');
  await expect(dock(page)).toContainText('waiting');
  await page.keyboard.press('a');
  await dock(page).getByRole('button', { name: 'Submit review' }).click();
  await expect(page.getByTestId('log')).toContainText(/Submitted 1 decision · [0-9a-f]{7} on PR #12/);
  const [c] = await commits(page);
  expect(c!.branch).toBe('agent/ledger-owed');
  expect(c!.paths).toEqual(expect.arrayContaining(['design/components/cta.contract.json', 'design/manifest.json', 'design/generated/DESIGN.md']));
  expect(c!.message).toContain('Reviewed in DesignHub by @reviewer');
});

test('a key pressed the instant an item appears still counts', async ({ page }) => {
  await page.addInitScript(() => {
    const seen = new MutationObserver(() => {
      if (document.querySelector<HTMLSelectElement>('select[aria-label="Component"]')?.value !== 'cta') return;
      seen.disconnect();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    });
    seen.observe(document, { childList: true, subtree: true });
  });
  await page.goto('/app/components/cta?demo');
  await expect(dock(page)).toContainText('1 queued');
});

test('ask for changes writes a review note without leaving the page', async ({ page }) => {
  await page.goto('/app/review/icon/book?demo=all');
  await expect(page.getByRole('heading', { level: 1, name: 'Global styles' })).toBeVisible();
  const note = page.getByLabel(/What should the agent change in book/);
  // the keys attach once the page has loaded the item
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
  expect(c!.paths.some((p) => /^design\/reviews\/\d{4}-\d{2}-\d{2}-book\.md$/.test(p))).toBe(true);
});

test('the agent question is answered beside its screen and lands in the review commit', async ({ page }) => {
  await page.goto('/app/screens/ledgers?demo');
  const q = page.getByText(/^The agent asks/).locator('..');
  await q.getByRole('button', { name: /^Hide them/ }).click();
  await expect(q.getByRole('button', { name: /^Hide them/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(dock(page)).toContainText('1 queued');
  await page.keyboard.press('s');
  await expect(page.getByTestId('log')).toContainText('Submitted 1 decision');
  const [c] = await commits(page);
  expect(c!.message).toMatch(/Answered: q-\d+/);
  expect(c!.paths.some((p) => /^design\/questions\/q-\d+\.md$/.test(p))).toBe(true);
});

test('components, global styles and brand show their words or their file', async ({ page }) => {
  await spaces(page).getByRole('button', { name: 'Components' }).click();
  await page.getByRole('navigation', { name: 'Components' }).getByRole('button', { name: /^button/ }).click();
  await page.getByRole('navigation', { name: 'Cases' }).getByRole('button', { name: /Rules and tokens/ }).click();
  await expect(page.getByRole('region', { name: 'In plain words' })).toContainText('Used on 8 screens');
  await page.getByRole('group', { name: 'Beside the component' }).getByRole('button', { name: 'File' }).click();
  await expect(page.getByText('design/components/button.contract.json')).toBeVisible();
  await spaces(page).getByRole('button', { name: 'Global styles' }).click();
  await page.getByRole('group', { name: 'Colour as' }).getByRole('button', { name: 'File' }).click();
  await expect(page.getByText('design/tokens/themes/light.tokens.json').first()).toBeVisible();
  await page.getByRole('group', { name: 'Colour as' }).getByRole('button', { name: 'Plain words' }).click();
  await expect(page.getByText('action.primary', { exact: true })).toBeVisible();
  await spaces(page).getByRole('button', { name: 'Brand' }).click();
  await expect(page.getByText('Shared car', { exact: true })).toBeVisible();
  await expect(page.getByText('Ben and Chloe owe you').first()).toBeVisible();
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
  // the demo has no GitHub behind it, so adding a repo starts with signing in
  await expect(page.getByRole('list', { name: 'Repos DesignHub can read' })).toContainText('demo/ledgerline');
  await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '?signin');
  await expect(page.getByRole('link', { name: 'Add a repo' })).toHaveCount(0);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('open a screen from the board, approve it and submit from your review', async ({ page }) => {
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Open the ledger screen' }).click();
    await expect(page).toHaveURL(/\/app\/screens\/ledger\?demo$/);
    const about = page.getByRole('complementary', { name: 'About this case' });
    await expect(about.getByText('Balance', { exact: true })).toBeVisible();
    await about.getByRole('button', { name: 'File' }).click();
    await expect(about.getByText(/color\.text\.muted \{\.owed\}/)).toBeVisible();
    const approve = page.getByRole('button', { name: 'Approve', exact: true });
    await expect(approve).toBeInViewport();
    await approve.click();
    await page.getByRole('button', { name: /1 queued/ }).click();
    await expect(page).toHaveURL(/\/app\/review\?demo$/);
    await expect(page.getByText('design: review, approve 1')).toBeVisible();
    await page.getByRole('button', { name: 'Submit review' }).click();
    await expect(page.getByTestId('log')).toContainText('Submitted 1 decision');
    for (const v of ['components', 'tokens', 'brand']) {
      await page.goto(`/app/${v}?demo`);
      await expect(page.getByRole('navigation', { name: 'Spaces' })).toBeVisible();
      expect(await overflow(), v).toBeLessThanOrEqual(0);
    }
  });
});

test('landing explains the product and its demos respond', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Design lives in your repo.');
  // the demo is one click away without scrolling
  await expect(page.getByRole('link', { name: 'Open the demo' }).first()).toBeInViewport({ ratio: 1 });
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
  await expect(dock(page)).toContainText('waiting');
});

test('an icon opens in place with its sizes, where it is used and each colour role', async ({ page }) => {
  await spaces(page).getByRole('button', { name: 'Global styles' }).click();
  const book = page.getByRole('button', { name: /^book/ });
  await book.click();
  await expect(book).toHaveAttribute('aria-expanded', 'true');
  await expect(book).toContainText('Used on ledgers, settings.');
  await expect(book).toContainText('on action');
  await page.getByRole('group', { name: 'Icon style' }).getByRole('button', { name: 'Fill' }).click();
  await expect(book).toContainText('fill, a suggestion');
  // solid in the icon's own colour, the page line cut out so the background shows through
  await expect(book.locator('svg g path').first()).toHaveAttribute('fill', 'currentColor');
  await expect(book.locator('svg mask path').first()).toHaveAttribute('stroke', 'black');
  // a check has nothing to fill: it stays a line, in the icon's colour, and gets heavier
  const check = page.getByRole('button', { name: /^check/ });
  await check.click();
  await expect(check).toContainText('heavier lines');
  const line = check.locator('svg path').first();
  await expect(line).toHaveCSS('fill', 'none');
  expect(await line.evaluate((el) => getComputedStyle(el).stroke === getComputedStyle(el).color)).toBe(true);
});

test('light and dark change every section of Global styles and Brand, and leave the app alone', async ({ page }) => {
  for (const space of ['Global styles', 'Brand']) {
    await spaces(page).getByRole('button', { name: space }).click();
    const look = () => page.evaluate(() => ({
      app: getComputedStyle(document.querySelector('.dh-desk')!).backgroundColor,
      cards: [...document.querySelectorAll('[data-sec] > [data-theme]')].map((el) => getComputedStyle(el).backgroundColor + getComputedStyle(el).color),
    }));
    const theme = page.getByRole('group', { name: 'Preview theme' });
    await theme.getByRole('button', { name: 'Light' }).click();
    const light = await look();
    await theme.getByRole('button', { name: 'Dark' }).click();
    const dark = await look();
    expect(light.cards).toHaveLength(5);
    expect(dark.app).toBe(light.app);
    dark.cards.forEach((c, i) => expect(c).not.toBe(light.cards[i]));
  }
});

test('everything you can press shows the pointer', async ({ page }) => {
  for (const path of ['/app?demo', '/app/screens/ledger?demo', '/app/components?demo', '/app/tokens?demo', '/app/brand?demo', '/app/start?demo']) {
    await page.goto(path);
    await expect(page.locator('button:visible').first()).toBeVisible();
    const wrong = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], select, summary, [role="button"], [data-item]')]
      .filter((el) => el.getClientRects().length && getComputedStyle(el).cursor !== 'pointer').map((el) => el.outerHTML.slice(0, 120)));
    expect(wrong, path).toEqual([]);
  }
});
