import { expect, test } from '@playwright/test';

test('landing has the tags search engines and link previews read', async ({ page, request }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/^DesignHub: /);
  const meta = (sel: string) => page.locator(sel).getAttribute('content');
  expect((await meta('meta[name="description"]'))!.length).toBeLessThanOrEqual(200);
  expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toBe('https://designhub.bezdock.com/');
  expect(await meta('meta[property="og:image"]')).toBe('https://designhub.bezdock.com/og.png');
  expect(await meta('meta[name="twitter:card"]')).toBe('summary_large_image');
  const ld = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
  expect(ld['@graph'].map((n: { '@type': string }) => n['@type'])).toEqual(['Organization', 'WebSite', 'SoftwareApplication']);
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.locator('img:not([alt])')).toHaveCount(0);
  for (const path of ['/og.png', '/apple-touch-icon.png', '/icon-512.png', '/manifest.webmanifest', '/robots.txt', '/sitemap.xml']) {
    expect((await request.get(path)).status(), path).toBe(200);
  }
});
