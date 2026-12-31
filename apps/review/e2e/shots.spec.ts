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


import { mkdirSync, appendFileSync } from 'node:fs';
const OUT = process.env.SHOTS!;
mkdirSync(OUT, { recursive: true });
const sizes = { p360: [360, 640], p390: [390, 844], d1440: [1440, 900] } as const;

/** Overflow, small targets and low contrast on the visible page. */
const measure = () => {
  const lum = (c: number[]) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true })!;
  const over = (stack: string[]) => { cx.clearRect(0, 0, 1, 1); for (const s of stack) { cx.fillStyle = s; cx.fillRect(0, 0, 1, 1); } return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const bgs = (el: Element | null) => { const out: string[] = []; for (let e = el; e; e = e.parentElement) out.unshift(getComputedStyle(e).backgroundColor); return ['white', ...out]; };
  const low: string[] = []; const small: string[] = [];
  const root = document.querySelector('[role=menu]') ?? document.querySelector('main') ?? document.body;
  for (const el of root.querySelectorAll('*')) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    if (own && !el.closest('[aria-hidden]')) {
      const st = bgs(el); const bg = lum(over(st)); const fg = lum(over([...st, getComputedStyle(el).color]));
      const c = (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05);
      if (c < 4.5) low.push(`${c.toFixed(2)} ${el.textContent!.trim().slice(0, 40)}`);
    }
    if (el.matches('a.inline-flex, button, [role=menuitem]') && r.height < 24) small.push(`${Math.round(r.height)} ${el.textContent!.trim().slice(0, 30)}`);
  }
  const cut = [...root.querySelectorAll('section *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 0.5; }).length;
  return { overflow: document.documentElement.scrollWidth - innerWidth, cut, low: [...new Set(low)], small: [...new Set(small)] };
};

for (const [size, [width, height]] of Object.entries(sizes)) for (const theme of ['light', 'dark'] as const) {
  test.describe(`${size} ${theme}`, () => {
    test.use({ viewport: { width, height }, hasTouch: width < 500, isMobile: width < 500, deviceScaleFactor: width < 500 ? 2 : 1, colorScheme: theme });
    const shot = async (page: Page, name: string, fullPage = true) => {
      await page.waitForTimeout(350);
      await page.screenshot({ path: `${OUT}/${name}-${size}-${theme}.jpg`, type: 'jpeg', quality: 85, fullPage, animations: 'disabled' });
      appendFileSync(`${OUT}/measure.txt`, `${name} ${size} ${theme} ${JSON.stringify(await page.evaluate(measure))}\n`);
    };
    test('add a repo', async ({ page, context }) => {
      const chosen = ['ledgerline'];
      await context.route('https://github.com/**', (r) => r.fulfill({ contentType: 'text/html', body: 'repo picker' }));
      await stubGitHub(page, chosen);
      await page.goto('/app');
      await page.getByRole('button', { name: 'Open the ledger screen' }).waitFor();
      await page.getByRole('button', { name: /ledgerline/ }).click();
      await shot(page, '1-menu', false);
      const opened = context.waitForEvent('page');
      await page.getByRole('menuitem', { name: /Add a repo/ }).click();
      await (await opened).close();
      await page.bringToFront();
      const back = () => page.evaluate(() => { dispatchEvent(new Event('focus')); });
      appendFileSync(`${OUT}/measure.txt`, `status after click: ${await page.getByRole('status').textContent()}\n`);
      await shot(page, '2-after-click');
      await back();
      await expect(page.getByRole('status')).toContainText('Nothing new');
      await shot(page, '3-nothing-new');
      chosen.push('scale-app', 'notes');
      await back();
      await page.getByText('acme/scale-app').or(page.getByText('scale-app', { exact: true })).first().waitFor();
      await shot(page, '4-just-added');
      await page.getByRole('button', { name: 'Open scale-app' }).click();
      await page.getByRole('button', { name: 'Open the ledger screen' }).waitFor();
      await shot(page, '5-opened', false);
    });
    test('other states', async ({ page }) => {
      await stubGitHub(page, ['notes']);
      await page.goto('/app');
      await page.getByRole('link', { name: 'Add a repo' }).waitFor();
      await shot(page, '6-empty');
      await page.unrouteAll();
      await stubGitHub(page, ['ledgerline', ...Array.from({ length: 24 }, (_, i) => `service-with-a-rather-long-repository-name-${i + 1}`)]);
      await page.goto('/app/start');
      await page.getByRole('link', { name: 'Add a repo' }).waitFor();
      await shot(page, '7-many');
      await page.unrouteAll();
      await stubGitHub(page);
      await page.goto('/app/start');
      await page.getByText(/no GitHub App key/).waitFor();
      await shot(page, '8-no-key');
      await page.goto('/app/start?demo');
      await page.getByRole('link', { name: 'Sign in' }).waitFor();
      await shot(page, '9-demo');
    });
  });
}
