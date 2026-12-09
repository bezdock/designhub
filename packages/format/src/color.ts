import { APCAcontrast, sRGBtoY } from 'apca-w3';
import { clampChroma, converter, differenceEuclidean, formatHex, parse, wcagContrast, type Color } from 'culori';
import type { ColorValue } from './schema.js';

const num = (n: number | 'none') => (n === 'none' ? 0 : n);
const toRgb = converter('rgb');

/** DTCG color object -> culori color. Returns undefined for unsupported spaces. */
export function toCulori(v: ColorValue): Color | undefined {
  const [a, b, c] = v.components.map(num) as [number, number, number];
  const alpha = v.alpha;
  const base = (() => {
    switch (v.colorSpace) {
      case 'oklch': return { mode: 'oklch', l: a, c: b, h: c } as const;
      case 'oklab': return { mode: 'oklab', l: a, a: b, b: c } as const;
      case 'srgb': return { mode: 'rgb', r: a, g: b, b: c } as const;
      case 'srgb-linear': return { mode: 'lrgb', r: a, g: b, b: c } as const;
      case 'display-p3': return { mode: 'p3', r: a, g: b, b: c } as const;
      case 'hsl': return { mode: 'hsl', h: a, s: b / 100, l: c / 100 } as const;
      case 'lch': return { mode: 'lch', l: a, c: b, h: c } as const;
      case 'lab': return { mode: 'lab', l: a, a: b, b: c } as const;
      default: return undefined;
    }
  })();
  if (!base) return undefined;
  return (alpha !== undefined && alpha < 1 ? { ...base, alpha } : base) as Color;
}

const round = (n: number, d: number) => Number(n.toFixed(d));

/** Compact CSS for a DTCG color: oklch(...) for oklch, hex otherwise. */
export function cssColor(v: ColorValue): string {
  const alpha = v.alpha !== undefined && v.alpha < 1 ? ` / ${round(v.alpha, 3)}` : '';
  if (v.colorSpace === 'oklch') {
    const [l, c, h] = v.components.map(num) as [number, number, number];
    return `oklch(${round(l * 100, 2)}% ${round(c, 4)} ${round(h, 2)}${alpha})`;
  }
  return hexOf(v);
}

/** sRGB hex (gamut-mapped by chroma reduction). */
export function hexOf(v: ColorValue): string {
  if (v.hex) return v.hex.toLowerCase();
  const c = toCulori(v);
  return c ? formatHex(clampChroma(c, 'oklch')) : '#000000';
}

export function rgb255(hex: string): [number, number, number] {
  const c = toRgb(parse(hex))!;
  return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)];
}

/** Composite a possibly translucent DTCG color over an opaque hex surface, in sRGB. */
export function flatten(v: ColorValue, underHex: string): string {
  const a = v.alpha ?? 1;
  const top = rgb255(hexOf(v));
  if (a >= 1) return hexOf(v);
  const under = rgb255(underHex);
  const mix = top.map((t, i) => Math.round(t * a + under[i]! * (1 - a)));
  return `#${mix.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

/** APCA Lc (absolute) and WCAG 2 ratio for a text color on a background. */
export function contrast(fgHex: string, bgHex: string): { lc: number; wcag: number } {
  const lc = Math.abs(Number(APCAcontrast(sRGBtoY(rgb255(fgHex)), sRGBtoY(rgb255(bgHex)))));
  return { lc: round(lc, 1), wcag: round(wcagContrast(fgHex, bgHex), 2) };
}

export const THRESHOLDS = {
  body: { lc: 60, wcag: 4.5 },
  large: { lc: 45, wcag: 3 },
  ui: { lc: 30, wcag: 3 },
} as const;

const distance = differenceEuclidean('oklab');
/** Perceptual distance between any two CSS colors (oklab euclidean). */
export function colorDistance(a: string, b: string): number {
  const pa = parse(a);
  const pb = parse(b);
  return pa && pb ? distance(pa, pb) : Infinity;
}

export { parse as parseCssColor };
