// React Native projects (manifest "target": "react-native") style with numbers, hex colors and font names instead of
// CSS variables. This file turns tokens into that shape; code-check.ts looks for raw numbers in their styles. Browser-safe.
import { hexOf } from './color.js';
import type { Design } from './load.js';
import type { ColorValue, DimensionValue, DurationValue } from './schema.js';
import { aliasTarget, isAlias, resolveToken, type Token, type TokenSet, tokenSet } from './tokens.js';

export const isReactNative = (design: Pick<Design, 'manifestRaw'>): boolean => design.manifestRaw?.target === 'react-native';

const round = (n: number) => Number(n.toFixed(4));
/** Density-independent pixels: rem counts as 16. */
export const dp = (d: DimensionValue) => round(d.unit === 'rem' ? d.value * 16 : d.value);
export const millis = (d: DurationValue) => round(d.unit === 's' ? d.value * 1000 : d.value);

/** #rrggbb, or #rrggbbaa when translucent. React Native reads both. */
function hex(v: ColorValue): string {
  const a = v.alpha ?? 1;
  return a < 1 ? `${hexOf(v)}${Math.round(a * 255).toString(16).padStart(2, '0')}` : hexOf(v);
}

/** `text-default` or `text.default` to textDefault. Digits stay apart (`1-5` to 1_5), so it cannot collide with 15. */
const camel = (s: string) => s.replace(/[.-]+([a-z0-9])/g, (_, c: string, i: number) => (/\d/.test(s[i - 1] ?? '') && /\d/.test(c) ? `_${c}` : c.toUpperCase()));
const RESERVED = new Set(['break', 'case', 'catch', 'class', 'const', 'continue', 'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'import', 'in', 'new', 'null', 'return', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield']);
/** A top-level token group as an export name. */
const exportName = (group: string) => { const n = camel(group); return /^\d/.test(n) || RESERVED.has(n) ? `_${n}` : n; };
const split = (name: string): [group: string, rest: string] => [name.split('.')[0]!, name.split('.').slice(1).join('.')];

/** Groups with a value per theme, which the generated file keys by theme first. */
export function themedGroups(design: Design): Set<string> {
  return new Set(design.themes.flatMap((th) => [...tokenSet(design, th).values()].filter((t) => t.theme).map((t) => split(t.name)[0])));
}

/** How code refers to a token of the generated tokens.ts: `space.inset`, `space[4]`, `color[theme].textDefault`. */
export function nativeRef(name: string, themed: Set<string>): string {
  const [group, rest] = split(name);
  const key = camel(rest);
  return `${exportName(group)}${themed.has(group) ? '[theme]' : ''}${/^[a-z]\w*$/i.test(key) ? `.${key}` : /^\d+$/.test(key) ? `[${key}]` : `['${key}']`}`;
}

const WEIGHTS: Record<string, number> = {
  thin: 100, hairline: 100, 'extra-light': 200, 'ultra-light': 200, light: 300, normal: 400, regular: 400, book: 400, medium: 500,
  'semi-bold': 600, 'demi-bold': 600, bold: 700, 'extra-bold': 800, 'ultra-bold': 800, black: 900, heavy: 900, 'extra-black': 900, 'ultra-black': 900,
};
/** React Native takes weights in steps of 100. */
const weight = (v: unknown) => String(Math.min(900, Math.max(100, Math.round((typeof v === 'number' ? v : WEIGHTS[String(v)]!) / 100) * 100)));

/** The token at the end of an alias chain. */
function follow(set: TokenSet, name: string): Token {
  const t = set.get(name)!;
  return isAlias(t.value) ? follow(set, aliasTarget(t.value)) : t;
}

export type Faces = Record<string, string>;
/** Font names the app loads for a family, by weight: `$extensions.designhub.faces` on the fontFamily token. */
export const facesOf = (t: Token | undefined) => (t?.override as { faces?: Faces } | undefined)?.faces;

/** The faces a text style draws from and the weight it asks for. Undefined when its family lists none. */
export function textFace(set: TokenSet, name: string): { family: string; faces: Faces; weight: string } | undefined {
  const raw = follow(set, name).value as { fontFamily: unknown };
  if (!isAlias(raw.fontFamily)) return undefined;
  const family = follow(set, aliasTarget(raw.fontFamily));
  const faces = facesOf(family);
  return faces && { family: family.name, faces, weight: weight((resolveToken(set, name).value as { fontWeight: unknown }).fontWeight) };
}

const firstFamily = (v: unknown) => (Array.isArray(v) ? v[0] : v) as string;

function nativeValue(set: TokenSet, name: string): unknown {
  const { type, value: v } = resolveToken(set, name);
  const override = (follow(set, name).override ?? {}) as { angle?: number; shape?: string };
  switch (type) {
    case 'color': return hex(v as ColorValue);
    case 'dimension': return dp(v as DimensionValue);
    case 'duration': return millis(v as DurationValue);
    case 'fontWeight': return weight(v);
    case 'fontFamily': return facesOf(follow(set, name)) ?? firstFamily(v);
    case 'typography': {
      const o = v as { fontFamily: unknown; fontWeight: unknown; fontSize: DimensionValue; lineHeight: number; letterSpacing?: DimensionValue };
      const f = textFace(set, name);
      const face = f?.faces[f.weight];
      const size = dp(o.fontSize);
      return {
        // each weight of a custom font is its own family in React Native, so a named face replaces fontWeight
        ...(face ? { fontFamily: face } : { fontFamily: firstFamily(o.fontFamily), fontWeight: weight(o.fontWeight) }),
        fontSize: size,
        lineHeight: Math.round(size * o.lineHeight),
        ...(o.letterSpacing ? { letterSpacing: dp(o.letterSpacing) } : {}),
      };
    }
    case 'shadow': // the boxShadow style takes the CSS syntax
      return ((Array.isArray(v) ? v : [v]) as Record<'offsetX' | 'offsetY' | 'blur' | 'spread', DimensionValue>[])
        .map((l) => `${(l as { inset?: boolean }).inset ? 'inset ' : ''}${[l.offsetX, l.offsetY, l.blur, l.spread].map((d) => `${dp(d)}px`).join(' ')} ${hex((l as unknown as { color: ColorValue }).color)}`)
        .join(', ');
    case 'transition': {
      const o = v as { duration: DurationValue; delay?: DurationValue; timingFunction: number[] };
      return { duration: millis(o.duration), ...(o.delay ? { delay: millis(o.delay) } : {}), easing: o.timingFunction };
    }
    case 'gradient': {
      const stops = v as { color: ColorValue; position: number }[];
      return { colors: stops.map((s) => hex(s.color)), locations: stops.map((s) => s.position), ...(override.shape === 'radial' ? { shape: 'radial' } : { angle: override.angle ?? 180 }) };
    }
    default: return v;
  }
}

/** design/generated/tokens.ts for React Native: one export per token group, themed groups keyed by theme. */
export function nativeTokens(design: Design): string {
  const themed = themedGroups(design);
  const groups = (set: TokenSet) => {
    // semantic colors only (when there are any), as in the Tailwind theme, so code can't bypass the semantic layer
    const semantic = [...set.values()].some((t) => t.name.startsWith('color.') && t.tier === 'semantic');
    const out = new Map<string, Record<string, unknown>>();
    for (const name of [...set.keys()].sort()) {
      const [group, rest] = split(name);
      if (group === 'color' && semantic && set.get(name)!.tier === 'primitive') continue;
      let v: unknown;
      try { v = nativeValue(set, name); } catch { continue; } // the validator reports it
      if (!out.has(group)) out.set(group, {});
      out.get(group)![camel(rest)] = v;
    }
    return out;
  };
  const base = groups(tokenSet(design));
  const byTheme = new Map(design.themes.map((th) => [th, groups(tokenSet(design, th))]));
  const lit = (v: unknown) => JSON.stringify(v, null, 2).replace(/^(\s*)"([A-Za-z_]\w*)":/gm, '$1$2:').replace(/\[\s+([^[\]{}]*?)\s+\]/g, (_, xs: string) => `[${xs.replace(/\s*\n\s*/g, ' ')}]`);
  const body = [...base].map(([group, values]) => {
    const v = themed.has(group) ? Object.fromEntries([...byTheme].map(([th, gs]) => [th, gs.get(group)])) : values;
    return `export const ${exportName(group)} = ${lit(v)} as const;\n`;
  });
  if (design.themes.length) body.push(`export type ThemeName = ${design.themes.map((t) => `'${t}'`).join(' | ')};\n`);
  return body.join('\n');
}
