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

async function stubGitHub(page: Page) {
  await page.route('**/api/session', (r) => r.fulfill({ json: { login: 'reviewer', installUrl: null } }));
  await page.route('**/api/github/**', (r) => {
    const u = new URL(r.request().url());
    const path = u.pathname.replace('/api/github', '');
    const json = (body: unknown, status = 200) => r.fulfill({ status, json: body });
    if (path === '/user') return json({ login: 'reviewer' });
    if (path === '/user/installations') return json({ message: 'no' }, 403);
    if (path === '/user/repos') return json([{ name: 'ledgerline', owner: { login: 'acme' }, default_branch: 'main' }]);
    const m = /^\/repos\/acme\/ledgerline(\/.*)$/.exec(path);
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

test('signed in, swipe steps through the screens', async ({ page }) => {
  await stubGitHub(page);
  await page.goto('/app');
  const current = page.locator('[aria-current="step"]');
  await expect(current).toBeVisible();
  const first = await current.getAttribute('aria-label');
  const cdp = await page.context().newCDPSession(page);
  await expect(async () => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y: 300 }] });
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 300 - i * 28, y: 302 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(current).not.toHaveAttribute('aria-label', first!, { timeout: 500 });
  }).toPass();
});
