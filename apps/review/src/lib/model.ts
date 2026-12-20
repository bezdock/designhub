import {
  type ColorValue, type Contract, type Design, flattenFile, formatValue, hexOf, parseDesign, resolveToken, type ReviewItem,
  reviewItems, type Token, type TokenSet, type TokenType, tokenSet, validateDesign, type Violation,
} from '@designhub/format/core';
import type { Snapshot, Target } from './source';

export interface Loaded {
  target: Target;
  head: Snapshot;
  base?: Snapshot;
  design: Design;
  baseDesign?: Design;
  items: ReviewItem[];
  pending: ReviewItem[];
  violations: Violation[];
}

export function load(target: Target, head: Snapshot, base?: Snapshot): Loaded {
  const design = parseDesign(head.files, { exists: (p) => head.paths.has(p) });
  const baseDesign = base ? parseDesign(base.files, { exists: (p) => base.paths.has(p) }) : undefined;
  const items = reviewItems(design);
  const violations = validateDesign(design, { drift: false });
  return {
    target, head, design, items, violations,
    pending: items.filter((i) => i.status === 'in_review'),
    ...(base ? { base, baseDesign } : {}),
  };
}

/** Violations that belong to an item. Token items get the ones that mention the token. */
export function itemViolations(l: Loaded, item: ReviewItem): Violation[] {
  return l.violations.filter((v) => v.path === item.path && (!item.token || v.msg.includes(item.token)));
}
export const blocking = (vs: Violation[]) => vs.filter((v) => v.severity === 'error');

/* ---------- values for previews ---------- */

export interface Resolved { type?: TokenType; value: unknown; css: string; text: string }

/** Resolve a token in a set to a CSS value usable in inline styles, or undefined. */
export function resolveCss(set: TokenSet, name: string): Resolved | undefined {
  try {
    const r = resolveToken(set, name);
    return { ...r, css: cssOf(r.type, r.value), text: formatValue(r.type, r.value) };
  } catch {
    return undefined;
  }
}

function cssOf(type: TokenType | undefined, v: unknown): string {
  if (type === 'typography') {
    const t = v as Record<string, unknown>;
    return `${String(t.fontWeight)} ${formatValue('dimension', t.fontSize)}/${String(t.lineHeight)} ${formatValue('fontFamily', t.fontFamily)}`;
  }
  return formatValue(type, v);
}

export const hex = (v: unknown) => hexOf(v as ColorValue);

export function themeSets(d: Design): { theme: string; set: TokenSet }[] {
  const themes = d.themes.length ? d.themes : [''];
  return themes.map((theme) => ({ theme, set: tokenSet(d, theme || undefined) }));
}

export type { Contract, Design, ReviewItem, Token, TokenSet, Violation };
