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
    // a board pans: its world runs past the edge by design, clipped by the board itself
    if (el.closest('[role="application"]')) continue;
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

    for (const path of ['/app/screens/ledger?demo', '/app/components?demo', '/app/tokens?demo', '/app/brand?demo', '/app/review?demo']) {
      test(`${path} fits`, async ({ page }) => {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(300);
        expect(await offenders(page)).toEqual([]);
      });
    }
  });
}
