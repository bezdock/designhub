// The landing's product shots, taken from the review app running on the demo pull request.
// Run after `pnpm build:review`, with `pnpm --filter @designhub/review shots`. Commit the files it writes.
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { preview } from 'vite';

const out = resolve(import.meta.dirname, '../public/shots');
mkdirSync(out, { recursive: true });

const server = await preview({ root: resolve(import.meta.dirname, '..'), preview: { port: 4318, strictPort: true } });
const base = 'http://localhost:4318';
const browser = await chromium.launch();

async function page(width, height) {
  const p = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  // the first-visit tip is for people, not for pictures
  await p.addInitScript(() => localStorage.setItem('dh-demo-hint', '1'));
  return p;
}
const settle = (p) => p.waitForLoadState('networkidle').then(() => p.waitForTimeout(800));

// hero: the inbox with a component open, desktop and phone
for (const [name, w, h] of [['inbox', 1280, 800], ['inbox-phone', 390, 760]]) {
  const p = await page(w, h);
  await p.goto(`${base}/app/review/component/badge?demo`);
  await settle(p);
  await p.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 82 });
  await p.close();
}

// step 2: two versions of a screen, side by side
{
  const p = await page(1280, 1000);
  await p.goto(`${base}/app/screens/landing?demo`);
  await settle(p);
  // a margin around the section, so the ring of the current version is not cut off
  const box = await p.getByRole('region', { name: 'Variants' }).boundingBox();
  await p.screenshot({ path: `${out}/versions.jpg`, type: 'jpeg', quality: 82, clip: { x: box.x - 16, y: box.y - 16, width: box.width + 32, height: box.height + 32 } });
  await p.close();
}

await browser.close();
server.httpServer.close();
console.log('landing shots: public/shots/{inbox,inbox-phone,versions}.jpg');
