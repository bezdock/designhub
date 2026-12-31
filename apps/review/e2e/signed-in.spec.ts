import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

// The signed-in app on a phone, with GitHub played by a stub: the same views as the demo, fed through the GitHub client.
const ROOT = join(import.meta.dirname, '../../../fixtures/sample');
function walk(dir: string, out: Record<string, string> = {}) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else out[relative(ROOT, p)] = readFileSync(p, 'utf8');
  }
  return out;
}
const main = walk(join(ROOT, 'design'));
const head = { ...main, 'design/screens/ledger.screen': main['design/screens/ledger.screen']!.replace('"You are owed"', '"Ben and Chloe owe you"') };
const branches: Record<string, Record<string, string>> = { main, 'agent/owed': head };

const CHOOSE = 'https://github.com/apps/designhub-review/installations/new';
/** `chosen`: the repos the GitHub App can read, as GitHub's own page would leave them. Without it, a token that can't list installations. */
async function stubGitHub(page: Page, chosen?: string[]) {
  await page.route('**/api/session', (r) => r.fulfill({ json: { login: 'reviewer', installUrl: chosen ? CHOOSE : null } }));
  await page.route('**/api/github/**', (r) => {
    const u = new URL(r.request().url());
    const path = u.pathname.replace('/api/github', '');
    const json = (body: unknown, status = 200) => r.fulfill({ status, json: body });
    if (path === '/user') return json({ login: 'reviewer' });
    if (path === '/user/installations') return chosen ? json({ installations: [{ id: 1, app_slug: 'designhub-review' }] }) : json({ message: 'no' }, 403);
    if (path === '/user/installations/1/repositories') return json({ repositories: chosen!.map((name) => ({ name, owner: { login: 'acme' }, default_branch: 'main', open_issues_count: name === 'scale-app' ? 1 : 0 })) });
    // scale-app has design/ only on its first design pull request
    const scale = /^\/repos\/acme\/scale-app(\/.*)$/.exec(path)?.[1];
    if (scale === '/pulls') return json([{ number: 2, title: 'First design system', html_url: 'https://github.com/acme/scale-app/pull/2', updated_at: new Date().toISOString(), head: { ref: 'agent/owed', sha: 'root', repo: { full_name: 'acme/scale-app' } }, base: { ref: 'main' } }]);
    if (scale === '/git/trees/root') return json({ tree: [{ path: 'design', type: 'tree' }] });
    if (scale === '/contents/design/manifest.json' && u.searchParams.get('ref') === 'main') return json({ message: 'Not Found' }, 404);
    if (path === '/user/repos') return json([{ name: 'ledgerline', owner: { login: 'acme' }, default_branch: 'main' }]);
    const m = /^\/repos\/acme\/(?:ledgerline|scale-app)(\/.*)$/.exec(path);
    if (!m) return json({ message: 'Not Found' }, 404);
    const rest = m[1]!;
    if (rest === '/contents/design/manifest.json') return json({ content: Buffer.from(main['design/manifest.json']!).toString('base64'), encoding: 'base64' });
    if (rest.startsWith('/contents/')) return json({ message: 'Not Found' }, 404);
    if (rest === '/pulls') return json([{ number: 12, title: 'Name who owes you', html_url: 'https://github.com/acme/ledgerline/pull/12', updated_at: new Date().toISOString(), head: { ref: 'agent/owed', sha: 'h1', repo: { full_name: 'acme/ledgerline' } }, base: { ref: 'main' } }]);
    if (rest === '/pulls/12/files') return json([{ filename: 'design/screens/ledger.screen' }]);
    const ref = /^\/git\/ref\/heads\/(.+)$/.exec(rest);
    if (ref) return json({ object: { sha: decodeURIComponent(ref[1]!) === 'main' ? 'main' : 'agent/owed' } });
    const tree = /^\/git\/trees\/(.+)$/.exec(rest);
    if (tree) {
      const b = decodeURIComponent(tree[1]!);
      return json({ truncated: false, tree: Object.keys(branches[b]!).map((p) => ({ path: p, type: 'blob', sha: encodeURIComponent(`${b}|${p}`) })) });
    }
    const blob = /^\/git\/blobs\/(.+)$/.exec(rest);
    if (blob) {
      const [b, p] = decodeURIComponent(blob[1]!).split('|') as [string, string];
      return json({ content: Buffer.from(branches[b]![p]!).toString('base64'), encoding: 'base64' });
    }
    return json({ message: 'Not Found' }, 404);
  });
}

test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });

for (const path of ['/app', '/app/screens/ledger', '/app/components', '/app/tokens', '/app/brand']) {
  test(`signed in, ${path} fits a short phone`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await stubGitHub(page);
    await page.goto(path);
    await expect(page.getByRole('navigation', { name: 'Spaces' }).or(page.getByRole('region', { name: 'Review' })).first()).toBeVisible();
    // the GitHub client loaded the repo, not the sign-in page
    if (path !== '/app/screens/ledger') await expect(page.getByText(/ledgerline|colour roles/).first()).toBeVisible();
    else await expect(page.getByText('Checks pass')).toBeVisible();
    const file = page.getByRole('button', { name: 'File', exact: true });
    if (await file.count()) await file.first().click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    // the decision stays above the tab bar and the fold
    const dock = page.getByRole('region', { name: 'Review' });
    if (await dock.count()) {
      const b = (await dock.first().boundingBox())!;
      expect(b.y + b.height).toBeLessThanOrEqual(640);
    }
    expect(errors).toEqual([]);
  });
}

test('signed in, a screen opens from the board', async ({ page }) => {
  await stubGitHub(page);
  await page.goto('/app');
  await page.getByRole('button', { name: 'Open the ledger screen' }).click();
  await expect(page).toHaveURL(/\/app\/screens\/ledger$/);
  await expect(page.getByRole('complementary', { name: 'About this case' })).toContainText('ledger, default');
});

test('signed in, a repo added on GitHub joins the list without a reload', async ({ page, context }) => {
  const chosen = ['ledgerline'];
  await context.route('https://github.com/**', (r) => r.fulfill({ contentType: 'text/html', body: 'repo picker' }));
  await stubGitHub(page, chosen);
  await page.goto('/app');
  await page.getByRole('button', { name: /ledgerline/ }).click();
  const opened = context.waitForEvent('page');
  await page.getByRole('menuitem', { name: /Add a repo/ }).click();
  const github = await opened;
  expect(github.url()).toBe(CHOOSE);
  await expect(page).toHaveURL(/\/app\/start$/);
  await expect(page.getByRole('status')).toContainText('press Save there');
  const back = () => page.evaluate(() => { dispatchEvent(new Event('focus')); });
  // back too early: say so instead of leaving the list as it was
  await back();
  await expect(page.getByRole('status')).toContainText('Nothing new yet');
  chosen.push('scale-app', 'notes');
  await github.close();
  await back();
  const list = page.getByRole('list', { name: 'Repos DesignHub can read' });
  await expect(list.getByRole('listitem').filter({ hasText: 'acme/scale-app' })).toContainText('design/ is on pull request 2, not on main yet');
  await expect(list.getByRole('listitem').filter({ hasText: 'acme/notes' })).toContainText('No design/ on main');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await list.getByRole('button', { name: 'Open scale-app' }).click();
  await expect(page.getByRole('button', { name: /scale-app/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open the ledger screen' })).toBeVisible();
});

test('signed in with no repo to show, the app opens on how to add one', async ({ page }) => {
  await stubGitHub(page, ['notes']);
  await page.goto('/app');
  await expect(page.getByRole('link', { name: 'Add a repo' })).toHaveAttribute('href', CHOOSE);
  await expect(page.getByRole('list', { name: 'Repos DesignHub can read' })).toContainText('acme/notes');
  await expect(page.getByRole('button', { name: 'Back' })).toHaveCount(0);
});

test('signed in without a GitHub App key, Setup says where to add the repo by hand', async ({ page }) => {
  await stubGitHub(page);
  await page.goto('/app/start');
  await expect(page.getByText(/no GitHub App key/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add a repo' })).toHaveCount(0);
});
