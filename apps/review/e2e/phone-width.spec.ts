import { expect, type Page, test } from '@playwright/test';

// Nothing may run off the right edge of a phone screen. The landing page clips sideways overflow,
// so a scrollWidth check alone would miss it: look for any visible element whose right edge is past
// the viewport and that no narrower clipping or scrolling box contains.
const offenders = (page: Page) => page.evaluate(() => {
  const vw = document.documentElement.clientWidth;
  const out: string[] = [];
  for (const el of Array.from(document.body.querySelectorAll<HTMLElement>('*'))) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || r.right <= vw + 1) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.position === 'fixed') continue;
    let contained = false;
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const ox = getComputedStyle(a).overflowX;
      if (ox === 'visible') continue;
      const ar = a.getBoundingClientRect();
      if (ox === 'auto' || ox === 'scroll' || ar.right <= vw + 1 && ar.width < vw - 1) { contained = true; break; }
    }
    if (contained) continue;
    // report the outermost offender only
    if (el.parentElement && el.parentElement.getBoundingClientRect().right > vw + 1 && el.parentElement !== document.body) continue;
    const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 3).join('.')} right=${Math.round(r.right)} "${text}"`);
  }
  return out;
});

const pages = ['/', '/docs/', '/docs/getting-started.html', '/docs/design-folder.html', '/docs/agents.html', '/docs/reviewing.html',
  '/docs/ci.html', '/docs/self-hosting.html', '/tools/contrast.html', '/tools/tokens.html', '/privacy.html', '/terms.html', '/security.html', '/app?demo'];

for (const width of [320, 360, 390]) {
  test.describe(`${width}px wide`, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true });

    for (const path of pages) {
      test(`${path} fits`, async ({ page }) => {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        expect(await offenders(page)).toEqual([]);
      });
    }

    test('every review item fits', async ({ page }) => {
      await page.goto('/app?demo');
      await expect(page.getByRole('option').first()).toBeVisible();
      const n = await page.getByRole('option').count();
      expect(n).toBeGreaterThan(0);
      const bad: string[] = [];
      for (let i = 0; i < n; i++) {
        await page.goto('/app?demo');
        const row = page.getByRole('option').nth(i);
        await expect(row).toBeVisible();
        const name = (await row.textContent())?.trim().slice(0, 30);
        await row.click();
        await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
        await page.waitForTimeout(300);
        for (const o of await offenders(page)) bad.push(`${name}: ${o}`);
      }
      expect(bad).toEqual([]);
    });
  });
}
