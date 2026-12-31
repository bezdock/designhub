import { parseContractKey } from '@designhub/format/core';
import type { CSSProperties } from 'react';
import { type Contract, resolveCss, type TokenSet } from './model';

/** `lines`: a part that sets several texts, each with its own type, like a ring's value and the label under it. */
export interface PartPreview { name: string; style: CSSProperties; lines: { name: string; style: CSSProperties }[] }
export interface Cell { root: CSSProperties; parts: PartPreview[]; styled: boolean; loading: boolean }
/** A contract token that styles a cell: `primary.root.bg@hover` -> part root, prop bg, ref color.action.primary-hover. */
export interface Use { key: string; part: string; prop: string; ref: string; text: string }
export interface Matrix { axis?: string; variants: string[]; states: string[]; cell: (variant: string | undefined, state: string) => Cell; uses: (variant: string | undefined, state: string) => Use[] }

/** Pick the prop that becomes the matrix rows: "variant" if present, else the first enum prop. */
function variantAxis(c: Contract): { axis?: string; values: string[]; defaults: Set<string> } {
  const enums = Object.entries(c.props ?? {}).filter((e): e is [string, string[]] => Array.isArray(e[1]));
  const axis = enums.find(([k]) => k === 'variant') ?? enums[0];
  const defaults = new Set<string>();
  for (const [k, vals] of enums) if (k !== axis?.[0]) defaults.add(vals.includes('md') ? 'md' : vals[0]!);
  return { ...(axis ? { axis: axis[0] } : {}), values: axis?.[1] ?? [], defaults };
}

function apply(style: CSSProperties, prop: string, css: string, raw: string) {
  switch (prop) {
    case 'bg': style.background = css; break;
    case 'fg': case 'color': case 'icon-color': case 'fill': case 'stroke': style.color = css; break;
    case 'border': style.border = `1px solid ${css}`; break;
    case 'outline': style.outline = `1px solid ${css}`; break;
    case 'radius': style.borderRadius = css; break;
    case 'padding': style.padding = css; break;
    case 'padding-x': style.paddingInline = css; break;
    case 'padding-y': style.paddingBlock = css; break;
    case 'gap': style.gap = css; break;
    case 'border-top': style.borderTop = `1px solid ${css}`; break;
    case 'height': case 'min-height': style.minHeight = css; break;
    case 'width': style.width = css; break;
    case 'size': style.width = css; style.height = css; break;
    case 'border-width': style.borderWidth = css; break;
    case 'shadow': style.boxShadow = css; break;
    // the contract names the colour, not how far it falls
    case 'shadow-color': style.boxShadow = `0 12px 16px ${css}`; break;
    case 'type': {
      style.font = css;
      const ls = / ls=(\S+)$/.exec(raw)?.[1];
      if (ls) style.letterSpacing = ls;
      break;
    }
    default: break;
  }
}

/** Contract -> variant x state matrix rendered with resolved token values for one theme. */
export function componentMatrix(c: Contract, set: TokenSet): Matrix {
  const { axis, values, defaults } = variantAxis(c);
  const parsed = Object.entries(c.tokens).flatMap(([k, ref]) => {
    const key = parseContractKey(k);
    return key ? [{ ...key, key: k, ref: ref.slice(1, -1) }] : [];
  });
  const rank = (t: (typeof parsed)[number]) => (t.variant ? 2 : 0) + (t.state ? 1 : 0);
  const matching = (part: string | undefined, variant: string | undefined, state: string) => parsed
    .filter((t) => (part === undefined || t.part === part) && (!t.state || t.state === state) && (!t.variant || t.variant === variant || defaults.has(t.variant)))
    .sort((a, b) => rank(a) - rank(b));
  const parts = c.anatomy
    .map((a) => ({ name: a.replace(/\?$/, ''), optional: a.endsWith('?') }))
    .filter((p) => p.name !== 'root' && (!p.optional || parsed.some((t) => t.part === p.name)));
  const focusRing = c.a11y?.focusRing ? resolveCss(set, c.a11y.focusRing.slice(1, -1)) : undefined;

  const cell = (variant: string | undefined, state: string): Cell => {
    let styled = state === 'default';
    const styleFor = (part: string, lines: PartPreview['lines'] = []): CSSProperties => {
      const s: CSSProperties = {};
      for (const t of matching(part, variant, state)) {
        const r = resolveCss(set, t.ref);
        if (!r) continue;
        if (t.state === state && state !== 'default') styled = true;
        if (r.type === 'typography' && t.prop !== 'type') {
          const own: CSSProperties = {};
          apply(own, 'type', r.css, r.text);
          lines.push({ name: t.prop, style: own });
        } else apply(s, t.prop, r.css, r.text);
      }
      return s;
    };
    const root: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, ...styleFor('root') };
    if (state === 'focus-visible' && focusRing) {
      root.outline = `2px solid ${focusRing.css}`;
      root.outlineOffset = 2;
      styled = true;
    }
    // as the renderer draws it: a spinner over a hidden label, so loading keeps the width
    const loading = state === 'loading' && !!c.async;
    if (loading) { root.position = 'relative'; styled = true; }
    return { root, parts: parts.map((p) => { const lines: PartPreview['lines'] = []; return { name: p.name, style: styleFor(p.name, lines), lines }; }), styled, loading };
  };
  /** The winning token per part and property: what the reviewer is approving for this cell. */
  const uses = (variant: string | undefined, state: string): Use[] => {
    const win = new Map<string, Use>();
    for (const t of matching(undefined, variant, state)) win.set(`${t.part}.${t.prop}`, { key: t.key, part: t.part, prop: t.prop, ref: t.ref, text: resolveCss(set, t.ref)?.text ?? '' });
    return [...win.values()];
  };
  return { ...(axis ? { axis } : {}), variants: values, states: c.states, cell, uses };
}
