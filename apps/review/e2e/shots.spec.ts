import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { designOf, stubRepo } from './repo-stub';

const OUT = process.env.SHOTS ?? '/tmp/shots', files = designOf(process.env.APP_REPO ?? '/tmp/app');
mkdirSync(OUT, { recursive: true });
const names = Object.keys(files).flatMap((p) => /components\/(.+)\.contract\.json$/.exec(p)?.[1] ?? []);
const only = (process.env.ONLY ?? '').split(',').filter(Boolean);
for (const desk of ['light', 'dark'] as const) for (const [size, w, h] of [['d1440', 1440, 900], ['p390', 390, 844]] as const) {
  test.describe(`${size} ${desk}`, () => {
    test.use({ colorScheme: desk, viewport: { width: w, height: h }, deviceScaleFactor: w < 500 ? 2 : 1, isMobile: w < 500, hasTouch: w < 500 });
    test('pages', async ({ page }) => {
      test.setTimeout(240_000);
      await stubRepo(page, 'thulas', files);
      const snap = async (n: string) => { await page.waitForTimeout(900); await page.screenshot({ path: `${OUT}/${n}-${size}-${desk}.jpg`, quality: 72, type: 'jpeg' }); };
      await page.goto('/app/components'); await expect(page.getByText('Every variant and state').first()).toBeAttached(); await snap('0-board');
      for (const n of names) {
        if ((size === 'p390' || desk === 'light') && !['dial', 'range-bar', 'button'].includes(n)) continue;
        if (only.length && !only.includes(n)) continue;
        await page.goto(`/app/components/${n}`); await expect(page.locator('[data-item]')).toHaveCount(8); await snap(`1-${n}`);
      }
      if (size === 'd1440') for (const [v, sec] of [['tokens', 'type'], ['brand', 'identity']] as const) { await page.goto(`/app/${v}`); await page.locator(`[data-sec="${sec}"]`).scrollIntoViewIfNeeded(); await page.locator(`[data-sec="${sec}"]`).evaluate((e) => e.scrollIntoView()); await snap(`2-${v}`); }
    });
  });
}
/** Each card on its own at full size, both themes, for looking closely. */
test('cards', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubRepo(page, 'thulas', files);
  const low: Record<string, unknown> = {};
  for (const [n, q, tag] of [...names.map((n) => [n, '', 'card'] as const), ...['button', 'cta', 'input', 'list-row', 'card'].map((n) => [n, '?demo', 'demo'] as const)]) {
    if (only.length && !only.includes(n)) continue;
    await page.goto(`/app/components/${n}${q}`);
    await expect(page.locator('[data-item]')).toHaveCount(8);
    await page.waitForTimeout(500);
    // lift the first pair out of the camera so it is drawn 1:1
    await page.evaluate(() => {
      const box = document.createElement('div'); box.id = 'lift'; box.style.cssText = 'position:fixed;inset:0;z-index:999;overflow:auto;display:grid;gap:8px;grid-template-columns:1180px;background:#888';
      for (const c of [...document.querySelectorAll('[data-item]')].slice(0, 4)) { const x = c.lastElementChild!.cloneNode(true) as HTMLElement; x.style.width = '1180px'; x.style.height = '620px'; box.append(x); }
      document.body.append(box);
    });
    await page.setViewportSize({ width: 1180, height: 2504 });
    await page.screenshot({ path: `${OUT}/${tag}-${n}.jpg`, quality: 80, type: 'jpeg' });
    await page.setViewportSize({ width: 1440, height: 900 });
    low[`${tag}-${n}`] = await page.evaluate(() => [...document.querySelectorAll('#lift > *')].map((c) => {
      const r = c.getBoundingClientRect();
      return { cut: [...c.querySelectorAll('span')].filter((s) => s.scrollWidth > s.clientWidth + 1 && getComputedStyle(s).overflow === 'hidden' && s.clientWidth > 0).length, out: [...c.querySelectorAll('*')].filter((s) => { const b = s.getBoundingClientRect(); return b.width > 0 && (b.right > r.right + 1 || b.bottom > r.bottom + 1 || b.top < r.top - 1); }).length };
    }));
  }
  writeFileSync(`${OUT}/measure.json`, JSON.stringify(low, null, 1));
});
