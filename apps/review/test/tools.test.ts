import { parseDesign, validateDesign } from '@designhub/format';
import { describe, expect, it } from 'vitest';
import { indexable } from '../functions/_middleware';
import { DemoSource } from '../src/lib/demo';
import { asImportedFile, IMPORT_PATH, importLink, MAX_IMPORT_CHARS, readImport } from '../src/lib/importLink';

const pairFile = {
  $extensions: { designhub: { status: 'in_review', by: 'agent', pairs: [['color.text', 'color.surface'], { fg: 'color.text', bg: 'other.x', size: 'large' }] } },
  color: {
    $type: 'color',
    text: { $value: { colorSpace: 'oklch', components: [0.95, 0.01, 250], hex: '#eef0f3' } },
    surface: { $value: { colorSpace: 'oklch', components: [0.2, 0.01, 250], hex: '#1a1c20' } },
    link: { $value: '{color.text}' },
    outside: { $value: '{brand.blue}' },
  },
};

describe('handing a token file from the tools to the demo', () => {
  it('round-trips through the URL fragment, Unicode included', () => {
    const json = { ...pairFile, $description: 'Tokens für die Prüfung ✓' };
    const link = importLink(json)!;
    expect(link.startsWith('/app?demo#import=')).toBe(true);
    expect(link.split('#import=')[1]).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(readImport(link.slice(link.indexOf('#')))).toEqual(json);
  });

  it('ignores a fragment that is missing, broken or not an object', () => {
    expect(readImport('')).toBeUndefined();
    expect(readImport('#import=%%%')).toBeUndefined();
    expect(readImport(`#import=${btoa('[1,2]')}`)).toBeUndefined();
    expect(readImport(`#import=${'a'.repeat(MAX_IMPORT_CHARS + 1)}`)).toBeUndefined();
  });

  it('refuses files too large for a link', () => {
    const big = { x: { $type: 'number', ...Object.fromEntries(Array.from({ length: 4000 }, (_, i) => [`n${i}`, { $value: i }])) } };
    expect(importLink(big)).toBeUndefined();
  });

  it('nests the file under "imported" and rewrites its own references and pairs, not outside ones', () => {
    const f = asImportedFile(pairFile) as any;
    expect(Object.keys(f).filter((k) => !k.startsWith('$'))).toEqual(['imported']);
    expect(f.imported.color.link.$value).toBe('{imported.color.text}');
    expect(f.imported.color.outside.$value).toBe('{brand.blue}');
    expect(f.$extensions.designhub).toEqual({
      status: 'in_review', by: 'agent',
      pairs: [['imported.color.text', 'imported.color.surface'], { fg: 'imported.color.text', bg: 'other.x', size: 'large' }],
    });
  });

  it('adds the file to the sample pull request, where the contrast pair is checked', async () => {
    const { outside: _, ...color } = pairFile.color;
    const demo = new DemoSource({ imported: { ...pairFile, $extensions: { designhub: { status: 'draft', by: 'agent', pairs: [['color.text', 'color.surface']] } }, color } });
    const [pr] = await demo.targets();
    const snap = await demo.snapshot(pr!.repo, pr!.ref);
    expect(snap.files[IMPORT_PATH]).toContain('"imported"');
    const vs = validateDesign(parseDesign(snap.files)).filter((v) => v.path === IMPORT_PATH);
    expect(vs).toEqual([]);
    expect((await demo.snapshot(pr!.repo, 'main')).files[IMPORT_PATH]).toBeUndefined();
  });

  it('lets search engines index the tools on the canonical domain', () => {
    expect(indexable(new URL('https://designhub.bezdock.com/tools/contrast'))).toBe(true);
    expect(indexable(new URL('https://designhub.bezdock.com/tools/tokens'))).toBe(true);
    expect(indexable(new URL('https://designhub-7j9.pages.dev/tools/tokens'))).toBe(false);
  });
});
