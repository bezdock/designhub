import { expect, test } from '@playwright/test';

test('a screen opens on its cases: what changed in words, the file, each state, and the screen to play with', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/app/screens/ledger?demo');
  const panel = page.getByRole('region', { name: 'In plain words' });
  await expect(panel.getByText('Balance', { exact: true })).toBeVisible();
  await expect(panel.getByText(/Now it says "Ben and Chloe owe you"/)).toBeVisible();
  // the changed part is outlined on the render
  await expect(page.getByRole('application', { name: 'ledger, its cases' }).getByText('Changed').first()).toBeVisible();
  await expect(page.getByText('Checks pass')).toBeVisible();
  await page.getByRole('group', { name: 'Beside the screen' }).getByRole('button', { name: 'File' }).click();
  const file = page.getByRole('region', { name: 'The file' });
  await expect(file.getByText('design/screens/ledger.screen')).toBeVisible();
  await expect(file.locator('.line-through').filter({ hasText: 'You are owed' })).toBeVisible();
  // each state is a case of its own, in light and dark
  await page.getByRole('navigation', { name: 'Cases' }).getByRole('button', { name: /^Empty/ }).click();
  await expect(page.frameLocator('iframe[title="ledger, empty, light"]').getByText('Nothing owed yet')).toBeVisible();
  await expect(page.locator('iframe[title="ledger, empty, dark"]')).toBeAttached();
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
  await panel.getByRole('button', { name: 'Resolve comment' }).click();
  await expect(page.getByText('Resolved when you submit')).toBeVisible();
  await page.getByRole('region', { name: 'Review' }).getByRole('button', { name: 'Submit review' }).click();
  await expect(page.getByTestId('log')).toContainText('Submitted 2 decisions');
  const commits = await page.evaluate(() => (window as unknown as { __designhubDemo: { commits: { paths: string[]; message: string }[] } }).__designhubDemo.commits);
  expect(commits).toHaveLength(1);
  expect(commits[0]!.paths).toEqual(expect.arrayContaining(['design/comments/c-0001.md']));
  expect(commits[0]!.message).toMatch(/Commented: c-\d+ on ledger#/);
});

test('the board pans, zooms and fits, and a screen can be dragged aside', async ({ page }) => {
  await page.goto('/app?demo');
  const board = page.getByRole('application', { name: 'Screens board' });
  const zoom = page.getByRole('toolbar', { name: 'Board' });
  const pct = async () => Number((await zoom.getByText(/%$/).textContent())!.replace('%', ''));
  await expect(board.getByRole('button', { name: 'Open the welcome screen' })).toBeVisible();
  await zoom.getByRole('button', { name: 'Fit' }).click();
  await page.waitForTimeout(400);
  const start = await pct();
  await zoom.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(pct).toBeGreaterThan(start);
  await zoom.getByRole('button', { name: 'Fit' }).click();
  await expect.poll(pct).toBe(start);
  const card = board.getByRole('button', { name: 'Open the welcome screen' });
  const before = (await card.boundingBox())!;
  await page.mouse.move(before.x + 30, before.y + 30);
  await page.mouse.down();
  await page.mouse.move(before.x + 130, before.y + 90, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await card.boundingBox())!.x - before.x).toBeGreaterThan(80);
  await expect(page).toHaveURL(/\/app\?demo$/);
  // the side list folds away for the whole board
  await page.getByRole('button', { name: 'Fold screens' }).click();
  await expect(page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: /^welcome/ })).toBeHidden();
});

test('panning and zooming move the board and leave the cards alone', async ({ page }) => {
  await page.goto('/app?demo');
  const board = page.getByRole('application', { name: 'Screens board' });
  const card = board.getByRole('button', { name: 'Open the ledger screen' });
  const name = board.getByText('ledgers', { exact: true });
  await expect(board.locator('iframe')).toHaveCount(8);
  await page.waitForTimeout(1500); // the cards have risen in and the first fit is over
  // a change to any card while the board moves would bring back a redraw of every screen on every step
  await board.evaluate((el) => {
    const w = window as unknown as { changed: number };
    w.changed = 0;
    for (const item of el.querySelectorAll('[data-item]')) new MutationObserver((m) => { w.changed += m.length; }).observe(item, { attributes: true, childList: true, subtree: true });
  });
  const [was, tall] = [(await card.boundingBox())!, (await name.boundingBox())!.height];
  await page.mouse.move(640, 560);
  await page.mouse.wheel(-60, 0);
  await expect.poll(async () => Math.round((await card.boundingBox())!.x - was.x)).toBe(60);
  await page.keyboard.down('Control');
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -8);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await card.boundingBox())!.width / was.width).toBeGreaterThan(2);
  expect((await name.boundingBox())!.height).toBeCloseTo(tall, 0);
  // at rest nothing is left stretched: the browser is free to draw the screens sharp
  await expect.poll(() => board.evaluate((el) => [...el.children].filter((c) => (c as HTMLElement).style.willChange).length)).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { changed: number }).changed)).toBe(0);
});

test('pointing at a screen brings out its own links', async ({ page }) => {
  await page.goto('/app/screens?demo');
  const board = page.getByRole('application', { name: 'Screens board' });
  await expect(board.locator('[data-wire="ledgers>ledger"]')).toHaveCount(1);
  await expect(board.locator('[data-wire][data-on]')).toHaveCount(0);
  await board.getByRole('button', { name: 'Open the settings screen' }).hover();
  await expect(board.locator('[data-wire][data-on]')).toHaveCount(1);
  await expect(board.locator('[data-tag]')).toHaveText(['Settings tab']);
  await page.mouse.move(700, 880);
  await expect(board.locator('[data-wire][data-on]')).toHaveCount(0);
});

for (const [space, name, start] of [['screens', 'Open the welcome screen', 'Screens board'], ['components', 'button', 'Components board']] as const) {
  test(`a card moved on the ${space} board stays there after a reload, until the layout is reset`, async ({ page }) => {
    const board = page.getByRole('application', { name: start });
    const card = space === 'screens' ? board.locator('[data-item]').filter({ has: page.getByRole('button', { name }) }) : board.locator('[data-item]').first();
    const spot = async () => { const s = await card.evaluate((e: HTMLElement) => [e.style.left, e.style.top]); return s.join(); };
    await page.goto(`/app/${space}?demo`);
    await expect(card).toBeVisible();
    await page.waitForTimeout(600);
    const auto = await spot();
    const b = (await card.boundingBox())!;
    await page.mouse.move(b.x + 20, b.y + 40);
    await page.mouse.down();
    await page.mouse.move(b.x + 100, b.y + 100, { steps: 6 });
    await page.mouse.up();
    const put = await spot();
    expect(put).not.toBe(auto);
    await page.reload();
    await expect(card).toBeVisible();
    await expect.poll(spot).toBe(put);
    // opening one and coming back keeps it too
    await card.click();
    await expect(board).toHaveCount(0);
    await page.goBack();
    await expect.poll(spot).toBe(put);
    await page.getByRole('button', { name: 'Reset layout' }).click();
    await expect.poll(spot).toBe(auto);
    await expect(page.getByRole('button', { name: 'Reset layout' })).toHaveCount(0);
    await page.reload();
    await expect(card).toBeVisible();
    await expect.poll(spot).toBe(auto);
  });
}
