import { describe, expect, it } from 'vitest';
import { addComment, brandFiles, brandHash, brandLockJson, buildManifest, parseDesign, readDesignFiles, resolveComment, reviewItems, tokenSet, validateDesign } from '../src/index.js';
import { FIXTURE } from './helpers.js';

const REPO_DESIGN = new URL('../../../design/', import.meta.url).pathname;

/** The sample app inheriting DesignHub's own design/ as its brand. */
function inherit() {
  const own = readDesignFiles(REPO_DESIGN.replace(/design\/$/, ''));
  // as if the brand repo had approved everything, so the test does not depend on what is in review here today
  const rel = Object.fromEntries(Object.entries(own).map(([p, c]) => [p.slice('design/'.length), c.replace(/"status": "in_review",\s*"by": "agent"/g, '"status": "approved", "by": "akhiakl"')]));
  const brand = brandFiles(rel);
  const files = { ...readDesignFiles(FIXTURE), ...brand };
  files['design/brand.lock.json'] = brandLockJson({ repo: 'bezdock/designhub', ref: 'main', sha: 'a'.repeat(40), path: 'design', hash: brandHash(brand) });
  return { files, brand };
}

describe('shared brand', () => {
  it('copies only what the brand approved', () => {
    const out = brandFiles({
      'tokens/color.tokens.json': JSON.stringify({ $extensions: { designhub: { status: 'approved', by: 'ana' } }, color: { $type: 'color', a: { $value: { colorSpace: 'oklch', components: [0.5, 0.1, 30] } }, b: { $value: { colorSpace: 'oklch', components: [0.6, 0.1, 30] }, $extensions: { designhub: { status: 'in_review', by: 'agent' } } } } }),
      'tokens/motion.tokens.json': JSON.stringify({ $extensions: { designhub: { status: 'in_review', by: 'agent' } }, motion: {} }),
      'components/x.contract.json': JSON.stringify({ $extensions: { designhub: { status: 'draft', by: 'agent' } } }),
      'icons/i.svg': '<svg><metadata>{"designhub":{"status":"approved","by":"ana"}}</metadata></svg>',
      'brand.md': '# Brand',
      'screens/home.screen': 'screen home',
    });
    expect(Object.keys(out).sort()).toEqual(['design/brand/brand.md', 'design/brand/icons/i.svg', 'design/brand/tokens/color.tokens.json']);
    expect(JSON.parse(out['design/brand/tokens/color.tokens.json']!).color.b).toBeUndefined();
  });

  it('local tokens and components override the brand, and only local items are reviewed', () => {
    const { files } = inherit();
    const d = parseDesign(files, { exists: () => true });
    expect(d.brandLock?.repo).toBe('bezdock/designhub');
    const set = tokenSet(d, 'light');
    // the sample defines space.4 itself, so its own value wins over the brand's
    expect(set.get('space.4')!.file).toBe('design/tokens/space.tokens.json');
    // brand-only components arrive; the sample's own button replaces the brand's
    expect(d.contracts.find((c) => c.name === 'status-chip')?.inherited).toBe(true);
    expect(d.contracts.filter((c) => c.name === 'button').map((c) => c.path)).toEqual(['design/components/button.contract.json']);
    expect(reviewItems(d).some((i) => i.path.startsWith('design/brand/'))).toBe(false);
    expect(buildManifest(d).brand).toBe('bezdock/designhub@aaaaaaa');
    expect(validateDesign(d, { drift: false }).filter((v) => v.severity === 'error' && v.rule !== 'manifest')).toEqual([]);
  });

  it('a hand edit to the inherited copy fails the check', () => {
    const { files } = inherit();
    const p = 'design/brand/brand.md';
    const d = parseDesign({ ...files, [p]: `${files[p]}\nEdited here.` }, { exists: () => true });
    expect(validateDesign(d, { drift: false }).map((v) => v.rule)).toContain('brand-modified');
    const loose = parseDesign({ ...readDesignFiles(FIXTURE), [p]: '# x' }, { exists: () => true });
    expect(validateDesign(loose, { drift: false }).map((v) => v.rule)).toContain('brand-lock');
  });
});

describe('team comments', () => {
  it('adds a comment as the signed-in user and resolves it', () => {
    const files = readDesignFiles(FIXTURE);
    const { files: after, id } = addComment(files, 'ledger#balance', 'Bigger figure.', 'ana', '2026-12-15');
    expect(id).toBe('c-0004');
    expect(after[`design/comments/${id}.md`]).toBe('---\non: ledger#balance\nstatus: open\nby: ana\nat: 2026-12-15\nfix: null\n---\nBigger figure.\n');
    expect(() => addComment(files, 'not an anchor!', 'x', 'ana', 'd')).toThrow(/anchor/);
    const done = resolveComment(after, 'c-0002', 'ben');
    expect(done['design/comments/c-0002.md']).toMatch(/^---\nresolved_by: ben\non: add-entry#save:click\nstatus: resolved$/m);
  });
});
