// Renders the share card (og.png) and app icons from design tokens and the DesignHub mark.
// Run after a token or mark change: `node scripts/brand-assets.mjs` (needs Playwright). Outputs are committed in public/.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const dir = resolve(import.meta.dirname, '..');
const tokens = readFileSync(resolve(dir, '../../design/generated/tokens.css'), 'utf8');
const icon = readFileSync(resolve(dir, 'src/ui/Icon.tsx'), 'utf8');
const path = (name) => new RegExp(`${name} = '([^']+)'`).exec(icon)[1];
const mark = (size) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" style="fill:var(--color-ink)"><path d="${path('MARK_BASE')}"/><path d="${path('MARK_PIECE')}"/></svg>`;
const font = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono:wght@400&display=block">';
const page = (body) => `<!doctype html><html data-theme="dark"><head>${font}<style>${tokens}
*{margin:0;box-sizing:border-box}body{background:var(--color-canvas);color:var(--color-ink);font-family:Geist,sans-serif}</style></head><body>${body}</body></html>`;

const og = page(`<main style="width:1200px;height:630px;padding:72px 80px;display:flex;flex-direction:column;justify-content:space-between;background:radial-gradient(var(--color-line) 1px,transparent 1px) 0 0/24px 24px,var(--color-canvas)">
  <div style="display:flex;align-items:center;gap:16px;font-size:34px;font-weight:600;letter-spacing:-0.03em">${mark(44)}DesignHub</div>
  <div>
    <h1 style="font-size:76px;line-height:1.04;font-weight:600;letter-spacing:-0.04em;max-width:960px">Design systems your coding agents follow.</h1>
    <p style="margin-top:28px;font-size:30px;line-height:1.35;color:var(--color-ink-muted);max-width:900px">Tokens, components, icons and flows as files in your repo. Agents propose, you approve visually.</p>
  </div>
  <div style="display:flex;align-items:center;justify-content:space-between;font-family:'Geist Mono',monospace;font-size:22px;color:var(--color-ink-faint)">
    <span>/plugin install designhub@designhub</span><span style="display:flex;align-items:center;gap:12px"><i style="width:10px;height:10px;border-radius:50%;background:var(--color-signal-500)"></i>designhub.bezdock.com</span>
  </div>
</main>`);
// Icons keep the mark inside the maskable safe zone (80% circle).
const tile = (size) => page(`<div style="width:${size}px;height:${size}px;display:grid;place-items:center">${mark(Math.round(size * 0.56))}</div>`);

const browser = await chromium.launch();
const shot = async (html, w, h, file) => {
  const p = await browser.newPage({ viewport: { width: w, height: h } });
  await p.setContent(html, { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: resolve(dir, 'public', file) });
  await p.close();
};
await shot(og, 1200, 630, 'og.png');
for (const [s, f] of [[180, 'apple-touch-icon.png'], [192, 'icon-192.png'], [512, 'icon-512.png']]) await shot(tile(s), s, s, f);
await browser.close();
console.log('brand assets written to public/');
