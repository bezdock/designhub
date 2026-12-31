import { type ColorValue, contrast, flattenFile, pairParts } from '@designhub/format/core';
import { type Design, hex, resolveCss, type TokenSet } from './model';

/** One colour the app draws a page with, and the token it came from when the repo has one. */
interface Role { css: string; name?: string }
export interface Paint {
  paper: Role; ink: Role; muted: Role; action: Role; onAction: Role; rule: Role; focus?: Role; danger?: Role;
  sans: string; mono: string;
  /** typography tokens for running text, as CSS font values */
  body?: string; small?: string;
}

// Names repos use for the same job, the DesignHub ones first.
const NAMES = {
  paper: ['surface.default', 'surface', 'bg.default', 'bg', 'background.default', 'background', 'canvas', 'paper', 'page', 'base'],
  ink: ['text.default', 'text.primary', 'text', 'ink.default', 'ink', 'fg.default', 'fg', 'foreground', 'on-surface', 'on-background'],
  muted: ['text.muted', 'ink.muted', 'text.secondary', 'text.subtle', 'fg.muted', 'muted-foreground', 'on-surface-variant', 'muted', 'ink-2'],
  action: ['action.primary', 'action.default', 'action', 'accent.default', 'accent', 'primary.default', 'primary', 'brand.default', 'brand'],
  onAction: ['text.on-action', 'on-action', 'on-accent', 'accent-foreground', 'on-primary', 'primary-foreground', 'on-brand'],
  rule: ['border.default', 'border', 'divider', 'line', 'hairline', 'outline', 'rule', 'grid', 'track'],
  focus: ['focus', 'focus.ring', 'ring', 'border.focus'],
  danger: ['danger.default', 'danger', 'error', 'destructive', 'critical'],
};
const FAMILY = { sans: ['sans', 'body', 'text', 'base', 'default'], mono: ['mono', 'code'] };
const BODY = ['type.body.md', 'type.body.default', 'type.body', 'type.text.md', 'type.paragraph'];
const SMALL = ['type.body.sm', 'type.caption.default', 'type.caption', 'type.small', 'type.label'];

/** Below this a colour can't be told from what it sits on, whatever its token is called. */
const SEEN = 3;
const DARK = '#141414', LIGHT = '#ffffff';

interface Solid extends Role { hex: string; alpha: number }
const channels = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const over = (c: { hex: string; alpha: number }, under: string) => {
  const u = channels(under);
  return `#${channels(c.hex).map((v, i) => Math.round(v * c.alpha + u[i]! * (1 - c.alpha)).toString(16).padStart(2, '0')).join('')}`;
};
const seenOn = (c: { hex: string; alpha: number }, under: string) => contrast(over(c, under), under).wcag;

const cache = new WeakMap<TokenSet, Paint>();

/**
 * The page, text and accent colours of a repo for one theme, whatever it calls them. A role is looked up by the names repos
 * commonly use, then in the contrast pairs the colour file lists, and is worked out from the others when both come up empty,
 * so what the review app draws can always be read.
 */
export function paintOf(design: Design, set: TokenSet): Paint {
  const hit = cache.get(set);
  if (hit) return hit;
  const read = (name: string): Solid | undefined => {
    const r = resolveCss(set, name);
    if (r?.type !== 'color') return undefined;
    return { css: r.css, name, hex: hex(r.value).slice(0, 7), alpha: (r.value as ColorValue).alpha ?? 1 };
  };
  const named = (role: keyof typeof NAMES) => NAMES[role].flatMap((n) => read(`color.${n}`) ?? []);
  const pairs = design.tokenFiles.flatMap((f) => f.meta?.pairs ?? []).map(pairParts);

  const inkNamed = named('ink')[0];
  const grounds = new Map<string, number>();
  for (const p of pairs) grounds.set(p.bg, (grounds.get(p.bg) ?? 0) + 1);
  const ground = [...grounds].toSorted((a, b) => b[1] - a[1]).flatMap(([n]) => read(n) ?? []);
  const paper: Solid = [...named('paper'), ...ground].find((c) => c.alpha === 1)
    ?? (inkNamed && contrast(inkNamed.hex, LIGHT).wcag < contrast(inkNamed.hex, DARK).wcag ? { css: DARK, hex: DARK, alpha: 1 } : { css: LIGHT, hex: LIGHT, alpha: 1 });
  const onPaper = pairs.filter((p) => p.bg === paper.name).flatMap((p) => read(p.fg) ?? []).toSorted((a, b) => seenOn(b, paper.hex) - seenOn(a, paper.hex));
  const plain = (under: string): Solid => { const c = contrast(DARK, under).wcag >= contrast(LIGHT, under).wcag ? DARK : LIGHT; return { css: c, hex: c, alpha: 1 }; };
  const seen = (cs: Solid[], under: string) => cs.find((c) => seenOn(c, under) >= SEEN);
  const mix = (c: Solid, share: number): Role => ({ css: `color-mix(in oklch, ${c.css} ${share}%, transparent)` });

  const ink = seen([...named('ink'), ...onPaper], paper.hex) ?? plain(paper.hex);
  const action = named('action')[0] ?? ink;
  const actionHex = over(action, paper.hex);
  const focus = named('focus')[0], danger = named('danger')[0];
  const rule = named('rule').find((c) => seenOn(c, paper.hex) >= 1.05);

  const names = design.tokenFiles.flatMap((f) => flattenFile(f)).filter((t) => t.name.startsWith('type.family.')).map((t) => t.name);
  const family = (want: string[]) => resolveCss(set, want.map((n) => `type.family.${n}`).find((n) => names.includes(n)) ?? '')?.css;
  const font = (want: string[]) => want.map((n) => resolveCss(set, n)).find((r) => r?.type === 'typography')?.css;
  const body = font(BODY), small = font(SMALL);
  const paint: Paint = {
    paper, ink, action,
    muted: seen(named('muted'), paper.hex) ?? mix(ink, 70),
    onAction: seen(named('onAction'), actionHex) ?? plain(actionHex),
    rule: rule ?? mix(ink, 16),
    ...(focus ? { focus } : {}), ...(danger ? { danger } : {}),
    sans: family(FAMILY.sans) ?? (names[0] && resolveCss(set, names[0])?.css) ?? 'system-ui',
    mono: family(FAMILY.mono) ?? 'ui-monospace',
    ...(body ? { body } : {}), ...(small ? { small } : {}),
  };
  cache.set(set, paint);
  return paint;
}
