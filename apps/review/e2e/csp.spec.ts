import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// The production CSP from public/_headers, applied here because the preview server does not read _headers.
const csp = /Content-Security-Policy: (.+)/.exec(readFileSync(resolve(import.meta.dirname, '../public/_headers'), 'utf8'))![1]!;

for (const path of ['/', '/app?demo', '/app?signin', '/setup']) {
  test(`runs under the strict CSP: ${path}`, async ({ page }) => {
    expect(csp).toContain("script-src 'self'");
    const violations: string[] = [];
    page.on('console', (m) => { if (/Content.Security.Policy|Refused to/i.test(m.text())) violations.push(m.text()); });
    await page.route('**/*', async (route) => {
      if (route.request().resourceType() !== 'document') return route.continue();
      const res = await route.fetch();
      await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': csp } });
    });
    await page.goto(path);
    await expect(page.locator('#root')).not.toBeEmpty();
    await page.waitForLoadState('networkidle');
    expect(violations).toEqual([]);
  });
}

test('docs pages render under the strict CSP and link to each other', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': csp } });
  });
  await page.goto('/docs/');
  await expect(page.locator('h1')).toHaveText('DesignHub docs');
  await page.getByRole('navigation', { name: 'Docs', exact: true }).getByRole('link', { name: 'Getting started' }).click();
  await expect(page).toHaveURL(/\/docs\/getting-started$/);
  await expect(page.locator('h1')).toHaveText('Getting started');
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  expect(errors).toEqual([]);
});

test.describe('free tools under the strict CSP', () => {
  const errors: string[] = [];
  test.beforeEach(async ({ page }) => {
    errors.length = 0;
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.route('**/*', async (route) => {
      if (route.request().resourceType() !== 'document') return route.continue();
      const res = await route.fetch();
      await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': csp } });
    });
  });

  test('the contrast checker scores a pair and hands it to the demo', async ({ page }) => {
    await page.goto('/tools/contrast');
    await expect(page.locator('h1')).toHaveText('APCA contrast checker');
    await page.locator('#fg').fill('#777777');
    await page.locator('#bg').fill('#ffffff');
    await expect(page.locator('#wcag')).toHaveText('4.48:1');
    await expect(page.locator('#rows tr').first()).toContainText('Fails');
    await expect(page).toHaveURL(/text=%23777777/);
    await page.locator('#fg').fill('not a color');
    await expect(page.locator('#error')).toBeVisible();
    await page.locator('#fg').fill('#111111');
    await expect(page.locator('#rows tr').first()).toContainText('Pass');
    await page.getByRole('link', { name: 'Check this pair in the demo' }).click();
    await expect(page).toHaveURL(/\/app\?demo#import=/);
    await page.waitForFunction(() => !!(window as unknown as { __designhubDemo?: unknown }).__designhubDemo);
    await page.waitForLoadState('networkidle');
    expect(errors).toEqual([]);
  });

  test('the token checker converts the example and reports what changed', async ({ page }) => {
    await page.goto('/tools/tokens');
    await expect(page.locator('h1')).toHaveText('DTCG token checker');
    await page.getByRole('button', { name: 'Try a Tokens Studio example' }).click();
    await expect(page.locator('#summary')).toHaveText('7 tokens, and the converted file follows DTCG.');
    await expect(page.locator('#changes')).toContainText('kebab-case');
    await expect(page.locator('#output')).toContainText('"brand-blue"');
    await page.locator('#input').fill('{ "a": 1, }');
    await expect(page.locator('#summary')).toContainText("isn't valid JSON");
    expect(errors).toEqual([]);
  });
});
