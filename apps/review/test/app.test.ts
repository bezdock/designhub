import { readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { checkPaths, loadDesign, tokenSet, validateDesign } from '@designhub/format';
import { describe, expect, it } from 'vitest';
import { componentMatrix } from '../src/lib/preview';

const REPO = resolve(import.meta.dirname, '../../..');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));

describe('review app follows its own design system', () => {
  it("DesignHub's design/ validates", () => {
    expect(validateDesign(loadDesign(REPO)).filter((v) => v.severity === 'error')).toEqual([]);
  });
  it('app source has no hardcoded colors, sizes or unknown tokens', () => {
    const src = files(join(REPO, 'apps/review/src')).filter((f) => /\.(tsx|css)$/.test(f)).map((f) => relative(REPO, f));
    expect(checkPaths(REPO, src).filter((v) => v.severity === 'error')).toEqual([]);
  });
});

describe('component preview matrix', () => {
  it('applies variant and state tokens with the right precedence', () => {
    const d = loadDesign(resolve(REPO, 'fixtures/sample'));
    const button = d.contracts.find((c) => c.name === 'button')!.data!;
    const m = componentMatrix(button, tokenSet(d, 'light'));
    expect(m.axis).toBe('variant');
    const def = m.cell('primary', 'default');
    const hover = m.cell('primary', 'hover');
    expect(def.root.background).toBe('oklch(48% 0.1 165)');
    expect(hover.root.background).toBe('oklch(42% 0.09 165)');
    expect(hover.styled).toBe(true);
    expect(m.cell('primary', 'disabled').styled).toBe(false);
    expect(m.cell('primary', 'focus-visible').root.outline).toBe('2px solid oklch(58% 0.15 45)');
    // size md is the default for the non-row prop, so md.root.height applies
    expect(def.root.minHeight).toBe('32px');
    expect(m.cell('ghost', 'default').root.background).toBeUndefined();
  });
});
