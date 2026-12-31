import { expect, type Page, test } from '@playwright/test';
import { stubRepo } from './repo-stub';

// A React Native app that names its tokens its own way: color.bg, color.ink, color.muted, type.body.
const oklch = (l: number, c = 0, h = 0, alpha?: number) => ({ $value: { colorSpace: 'oklch', components: [l, c, h], ...(alpha === undefined ? {} : { alpha }) } });
const meta = { $extensions: { designhub: { status: 'in_review', by: 'agent' } } };
const type = (size: number, weight: number) => ({ $value: { fontFamily: '{type.family.body}', fontWeight: weight, fontSize: { value: size, unit: 'px' }, lineHeight: 1.4 } });
const theme = (dark: boolean) => ({ ...meta, color: { $type: 'color', bg: oklch(dark ? 0.2 : 0.96), ink: oklch(dark ? 0.97 : 0.2), muted: oklch(dark ? 0.78 : 0.5), accent: oklch(0.55, 0.17, 145), 'on-accent': oklch(1), track: oklch(dark ? 1 : 0, 0, 0, 0.1) } });
const files = Object.fromEntries(Object.entries({
  'design/manifest.json': { v: 1, gen: 1, name: 'Tideline', stack: 'react-native-expo', themes: ['light', 'dark'] },
  'design/tokens/type.tokens.json': { ...meta, type: { family: { body: { $type: 'fontFamily', $value: ['sans-serif'] } }, $type: 'typography', title: type(20, 600), body: type(15, 400), caption: type(12, 400) } },
  'design/tokens/themes/light.tokens.json': theme(false),
  'design/tokens/themes/dark.tokens.json': theme(true),
  'design/components/button.contract.json': { name: 'button', description: 'Starts the main action', anatomy: ['root', 'label'], props: { kind: ['primary', 'text'] }, states: ['default', 'disabled'], tokens: { 'primary.root.bg': '{color.accent}', 'primary.label.color': '{color.on-accent}', 'label.type': '{type.body}' }, ...meta },
}).map(([p, v]) => [p, JSON.stringify(v)]));

/** The lowest contrast of any text inside a region against what is painted behind it, and which text it is. */
export const faintest = (page: Page, selector: string) => page.evaluate((sel) => {
  const cx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;
  const paint = (stack: string[]) => { cx.clearRect(0, 0, 1, 1); for (const s of stack) { cx.fillStyle = s; cx.fillRect(0, 0, 1, 1); } return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const lum = (c: number[]) => { const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  let low = { ratio: 99, text: '' };
  for (const el of document.querySelectorAll(`${sel} *`)) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) continue;
    const back: string[] = [];
    for (let e: Element | null = el; e; e = e.parentElement) back.unshift(getComputedStyle(e).backgroundColor);
    const bg = lum(paint(back)), fg = lum(paint([...back, getComputedStyle(el).color]));
    const ratio = (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05);
    if (ratio < low.ratio) low = { ratio, text: el.textContent!.trim().slice(0, 40) };
  }
  return low;
}, selector);

for (const desk of ['light', 'dark'] as const) {
  test.describe(`${desk} desk`, () => {
    test.use({ colorScheme: desk });
    test('a repo with its own token names is readable on Components, Global styles and Brand', async ({ page }) => {
      await stubRepo(page, 'tideline', files);
      await page.goto('/app/components');
      await expect(page.getByText('Every variant and state').first()).toBeVisible();
      expect((await faintest(page, '[data-item]')).ratio).toBeGreaterThan(3.5);
      await page.goto('/app/components/button');
      await expect(page.locator('[data-item]')).toHaveCount(8);
      expect((await faintest(page, '[data-item]')).ratio).toBeGreaterThan(3.5);
      await page.goto('/app/tokens');
      await expect(page.getByText('Every text style in the file')).toBeVisible();
      expect((await faintest(page, '[data-sec="type"]')).ratio).toBeGreaterThan(3.5);
    });
  });
}
