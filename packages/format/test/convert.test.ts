import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkTokenFile, convertTokens, dtcgColor, kebab, parseJson } from '../src/index.js';
import { FIXTURE } from './helpers.js';

const studio = {
  $themes: [],
  $metadata: { tokenSetOrder: ['global'] },
  colors: {
    brandBlue: { value: '#3366ff', type: 'color' },
    onBrand: { value: 'rgba(255, 255, 255, 0.9)', type: 'color', description: 'Text on the brand color' },
    link: { value: '{colors.brandBlue}', type: 'color' },
    alt: { value: '$colors.brandBlue', type: 'color' },
  },
  spacing: { sm: { value: '8', type: 'spacing' }, md: { value: '1rem', type: 'spacing' }, double: { value: '{spacing.sm} * 2', type: 'spacing' } },
  body: { type: 'typography', value: { fontFamily: "'Inter', sans-serif", fontWeight: 'SemiBold', fontSize: '16', lineHeight: '150%', letterSpacing: '0%', textCase: 'none' } },
  card: { type: 'boxShadow', value: [{ x: 0, y: 2, blur: 8, spread: 0, color: '#0000001a', type: 'dropShadow' }, { x: 0, y: 0, blur: 1, spread: 0, color: '#000', type: 'innerShadow' }] },
  fast: { value: '150ms', type: 'duration' },
  ease: { value: 'cubic-bezier(0.2, 0, 0, 1)', type: 'cubicBezier' },
  muted: { value: '50%', type: 'opacity' },
};

describe('convertTokens', () => {
  it('turns a Tokens Studio file into DTCG that passes the checker, except for what it reports', () => {
    const r = convertTokens(studio);
    const j = r.json as any;
    expect(r.tokens).toBe(12);
    expect(j.$themes).toBeUndefined();
    expect(j.colors['brand-blue']).toEqual({ $value: { colorSpace: 'oklch', components: [0.5726, 0.2338, 265.28], hex: '#3366ff' }, $type: 'color' });
    expect(j.colors['on-brand'].$value.alpha).toBe(0.9);
    expect(j.colors['on-brand'].$description).toBe('Text on the brand color');
    expect(j.colors.link.$value).toBe('{colors.brand-blue}');
    expect(j.colors.alt.$value).toBe('{colors.brand-blue}');
    expect(j.spacing.sm).toEqual({ $value: { value: 8, unit: 'px' }, $type: 'dimension' });
    expect(j.spacing.md.$value).toEqual({ value: 1, unit: 'rem' });
    expect(j.body.$value).toEqual({ fontFamily: ['Inter', 'sans-serif'], fontWeight: 'semi-bold', fontSize: { value: 16, unit: 'px' }, lineHeight: 1.5, letterSpacing: { value: 0, unit: 'px' } });
    expect(j.card.$value[1].inset).toBe(true);
    expect(j.card.$value[0].offsetY).toEqual({ value: 2, unit: 'px' });
    expect(j.fast.$value).toEqual({ value: 150, unit: 'ms' });
    expect(j.ease.$value).toEqual([0.2, 0, 0, 1]);
    expect(j.muted).toEqual({ $value: 0.5, $type: 'number' });
    expect(r.notes).toEqual([
      'spacing.double: "{spacing.sm} * 2" is a formula; DTCG has no math, so set the value by hand',
      "body: left out textCase, which DTCG typography doesn't have",
    ]);
    const { violations } = checkTokenFile(r.json);
    expect(violations.map((v) => v.msg)).toEqual(['spacing.double: Invalid input: expected object, received string for $type dimension']);
  });

  it('leaves a file that already follows DTCG as it is', () => {
    const color = JSON.parse(readFileSync(join(FIXTURE, 'design/tokens/color.tokens.json'), 'utf8'));
    const r = convertTokens(color);
    expect(r.changes).toEqual([]);
    expect(r.notes).toEqual([]);
    expect(r.json).toEqual(color);
    const { violations } = checkTokenFile(color);
    expect(violations.filter((v) => v.severity === 'error')).toEqual([]);
    expect(violations[0]).toMatchObject({ severity: 'warn', msg: expect.stringContaining("color.text.default isn't in this file") });
  });

  it('upgrades early DTCG drafts that stored colors and sizes as strings', () => {
    const r = convertTokens({ color: { $type: 'color', ink: { $value: '#111' } }, space: { $type: 'dimension', md: { $value: '16px' }, em: { $value: '2em' } } });
    expect((r.json as any).color.ink.$value.hex).toBe('#111111');
    expect((r.json as any).space.md.$value).toEqual({ value: 16, unit: 'px' });
    expect(r.notes).toEqual(['space.em: "2em" isn\'t px or rem, which is all DTCG dimensions allow']);
  });

  it('keeps names that would clash after renaming', () => {
    const r = convertTokens({ color: { $type: 'color', fooBar: { $value: '#000' }, 'foo-bar': { $value: '#fff' } } });
    expect(Object.keys((r.json as any).color)).toEqual(['$type', 'fooBar', 'foo-bar']);
    expect(r.notes[0]).toContain('would clash');
  });
});

describe('token tool helpers', () => {
  it('kebab-cases names', () => {
    expect(kebab('fontSize')).toBe('font-size');
    expect(kebab('Font Size')).toBe('font-size');
    expect(kebab('HTMLBody')).toBe('html-body');
    expect(kebab('500')).toBe('500');
    expect(kebab('***')).toBeUndefined();
  });

  it('reads CSS colors and reports where JSON breaks', () => {
    expect(dtcgColor('not a color')).toBeUndefined();
    expect(dtcgColor('oklch(50% 0.1 200)')).toMatchObject({ colorSpace: 'oklch', components: [0.5, 0.1, 200] });
    expect(parseJson('{\n  "a": 1,\n}').error).toMatchObject({ line: 3 });
    expect(checkTokenFile([]).violations[0]!.rule).toBe('token-shape');
  });
});
