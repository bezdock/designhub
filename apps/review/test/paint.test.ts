import { contrast, parseDesign } from '@designhub/format/core';
import { describe, expect, it } from 'vitest';
import { themeSets } from '../src/lib/model';
import { paintOf } from '../src/lib/paint';
import { fixtureFiles } from '../src/lib/demo';

const col = (l: number, alpha?: number) => ({ $value: { colorSpace: 'oklch', components: [l, 0, 0], ...(alpha === undefined ? {} : { alpha }) } });
/** A colour file with these names, as a repo that never saw DesignHub's own names would write it. */
const design = (color: Record<string, unknown>, pairs: unknown[] = []) => parseDesign({
  'design/manifest.json': '{"v":1,"gen":1,"name":"x"}',
  'design/tokens/color.tokens.json': JSON.stringify({ $extensions: { designhub: { status: 'in_review', by: 'agent', pairs } }, color: { $type: 'color', ...color } }),
});
const paint = (d: ReturnType<typeof design>) => paintOf(d, themeSets(d)[0]!.set);

describe('paintOf', () => {
  it('keeps the tokens the sample repo names the DesignHub way', () => {
    const d = parseDesign(fixtureFiles().files);
    for (const { set } of themeSets(d)) {
      const p = paintOf(d, set);
      expect([p.paper, p.ink, p.muted, p.action, p.onAction, p.rule, p.focus, p.danger].map((r) => r?.name)).toEqual(
        ['surface.default', 'text.default', 'text.muted', 'action.primary', 'text.on-action', 'border.default', 'focus', 'danger'].map((n) => `color.${n}`));
    }
  });

  it('reads short names: bg, ink, muted, accent', () => {
    const p = paint(design({ bg: col(0.2), ink: col(0.97), muted: col(0.78), accent: col(0.58), 'on-accent': col(1), track: col(1, 0.08) }));
    expect([p.paper, p.ink, p.muted, p.action, p.onAction, p.rule].map((r) => r.name)).toEqual(['bg', 'ink', 'muted', 'accent', 'on-accent', 'track'].map((n) => `color.${n}`));
  });

  it('finds the page and its text through the contrast pairs when the names say nothing', () => {
    const p = paint(design({ night: col(0.18), moon: col(0.95), fog: col(0.7), sun: col(0.8) }, [['color.moon', 'color.night'], ['color.fog', 'color.night'], ['color.night', 'color.sun']]));
    expect(p.paper.name).toBe('color.night');
    expect(p.ink.name).toBe('color.moon');
    expect(p.muted.css).toContain('color-mix');
  });

  it('never puts text on a page it cannot be seen on', () => {
    // color.muted is a fill in some systems, and color.text can be missing altogether
    const p = paint(design({ background: col(0.99), muted: col(0.96), foreground: col(0.98) }));
    expect(p.paper.name).toBe('color.background');
    expect(p.muted.name).toBeUndefined();
    expect(contrast(p.ink.css, '#fcfcfc').wcag).toBeGreaterThan(12);
    const none = paint(design({ sky: col(0.6) }));
    expect(contrast(none.ink.css, none.paper.css).wcag).toBeGreaterThan(12);
  });
});
