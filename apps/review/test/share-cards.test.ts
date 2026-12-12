import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs build script
import { darkColors, oklchToHex, renderCard } from '../scripts/share-cards.mjs';

const dist = resolve(import.meta.dirname, '../dist');
const size = (png: Uint8Array) => {
  const v = new DataView(png.buffer, png.byteOffset);
  return [v.getUint32(16), v.getUint32(20)];
};

describe('share cards', () => {
  it('turns token colours into hex', () => {
    expect(oklchToHex('oklch(100% 0 0)')).toBe('#ffffff');
    expect(oklchToHex('oklch(0% 0 0)')).toBe('#000000');
    expect(darkColors()).toMatchObject({ canvas: expect.stringMatching(/^#[0-9a-f]{6}$/), accent: expect.stringMatching(/^#[0-9a-f]{6}$/) });
  });

  it('renders a 1200x630 PNG', async () => {
    const png: Uint8Array = await renderCard({ kicker: 'Docs', title: 'Self-hosting', description: 'Run it anywhere.', version: '1.2.3' });
    expect([...png.slice(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG');
    expect(size(png)).toEqual([1200, 630]);
  });

  it('links every built docs page and tool to its own card', () => {
    for (const page of ['docs/self-hosting.html', 'docs/index.html', 'tools/contrast.html', 'tools/tokens.html']) {
      const html = readFileSync(resolve(dist, page), 'utf8');
      const image = /<meta property="og:image" content="https:\/\/designhub\.bezdock\.com(\/og\/[^"]+\.png)"/.exec(html)?.[1];
      expect(image, page).toBeDefined();
      expect(existsSync(resolve(dist, image!.slice(1))), image).toBe(true);
    }
  });
});
