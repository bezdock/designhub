import type { Contract } from './model';

/**
 * How a contract's parts sit together. A contract names its parts and their tokens but not where they go, so the
 * arrangement is read from the part names; colours, sizes and type always come from the tokens.
 */
export type Shape = 'ring' | 'bar' | 'overlay' | 'choices' | 'field' | 'row' | 'stack' | 'inline';

const has = (parts: string[], ...names: string[]) => names.some((n) => parts.includes(n));
export const partsOf = (c: Contract) => c.anatomy.map((a) => a.replace(/\?$/, ''));
/** The part that repeats in a set of choices: one option, tab or segment. */
export const choiceOf = (parts: string[]) => ['option', 'tab', 'segment', 'item', 'step'].find((n) => parts.includes(n));

export function shapeOf(c: Contract): Shape {
  const p = partsOf(c);
  if (has(p, 'arc', 'ring')) return 'ring';
  if (has(p, 'scrim', 'backdrop', 'overlay')) return 'overlay';
  if (has(p, 'band', 'marker', 'fill', 'thumb', 'knob', 'needle')) return 'bar';
  if (choiceOf(p)) return 'choices';
  if (has(p, 'field', 'input')) return 'field';
  if (has(p, 'title', 'name', 'label') && has(p, 'sub', 'subtitle', 'meta', 'value', 'amount', 'chevron', 'divider', 'leading', 'trailing', 'status', 'kind')) return 'row';
  if (has(p, 'title', 'heading') && has(p, 'body', 'content', 'description')) return 'stack';
  return 'inline';
}

/** Whether a ring is open at the bottom: the contract puts text under it, or talks about its end caps. */
export const isOpenRing = (c: Contract) => partsOf(c).includes('below') || /\b(dial|gauge|end caps?)\b/i.test([c.name, ...(c.rules ?? [])].join(' '));

/** How full a ring or bar is drawn, from what the variant or state is called. */
export function fillOf(name: string): number {
  if (/^(empty|none|zero|idle|off|unset)$/.test(name)) return 0;
  if (/^(reached|full|complete|completed|done|max|success)$/.test(name)) return 1;
  if (/^(live|loading|busy|measuring|start|low)$/.test(name)) return 0.3;
  return 0.64;
}

/** An arc from the ring's start to `f` of the way round, as an SVG path. A full circle starts at the top. */
export function arcPath(centre: number, radius: number, f: number, open: boolean): string {
  const from = open ? 135 : -90, sweep = (open ? 270 : 359.99) * Math.max(0, Math.min(1, f));
  const at = (deg: number) => { const a = (deg * Math.PI) / 180; return `${(centre + radius * Math.cos(a)).toFixed(2)} ${(centre + radius * Math.sin(a)).toFixed(2)}`; };
  return `M${at(from)} A${radius} ${radius} 0 ${sweep > 180 ? 1 : 0} 1 ${at(from + sweep)}`;
}
