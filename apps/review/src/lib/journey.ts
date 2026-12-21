/** The screens board lays itself out from the app's own taps: every `go` and `open` in the screen files is an edge. */
import type { ScreenInfo } from './core';
import type { Tree, TreeNode } from './twin';

export interface Edge { from: string; to: string; label: string; sheet: boolean; menu: boolean; tab: boolean }

const unq = (s: string) => s.replace(/^"|"$/g, '');
const single = (s: string) => s.replace(/ies$/, 'y').replace(/s$/, '');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const either = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs.at(-1)}`);
const GESTURE: Record<string, string> = { click: 'tap', 'swipe-left': 'swipe', 'swipe-right': 'swipe', 'long-press': 'hold' };

/** What the person does to take an edge, in a few words: "Create a ledger", "Settings tab", "Tap, swipe or hold a row", "Add expense or n". */
function labelOf(t: Tree, n: TreeNode, events: string[], keys: string[], touch: boolean): string {
  const text = n.args.find((a) => a.startsWith('"'));
  let l: string;
  if (n.kind === 'tab') l = `${text ? unq(text) : cap(n.id)} tab`;
  else if (n.kind === 'list-row' || n.kind === 'card') {
    const list = n.parent !== null ? t.nodes[n.parent] : undefined;
    const each = list?.args.find((a) => a.startsWith('each='))?.slice(5);
    const g = [...new Set(events.map((e) => GESTURE[e] ?? e))].map((w) => (w === 'tap' && !touch ? 'click' : w));
    l = `${cap(either(g))} a ${g.length > 1 ? 'row' : each ? single(each) : 'row'}`;
  } else l = text ? unq(text) : cap(n.id.replace(/-/g, ' '));
  return keys.length ? `${l} or ${keys.join(', ')}` : l;
}

/** Every way one screen leads to another: taps that go, open a sheet or open a menu, with the keys that do the same. */
export function edgesOf(trees: Record<string, Tree>, screens: ScreenInfo[]): Edge[] {
  const ids = new Set(screens.map((s) => s.id));
  const out: Edge[] = [];
  for (const s of screens) {
    const t = trees[s.id];
    if (!t) continue;
    const touch = s.platforms.some((p) => p !== 'web');
    const dest = (target: string | null) => { const w = (target ?? '').split(' '); return { kind: w.length > 1 ? w[0]! : '', to: w.at(-1)! }; };
    for (const n of t.nodes) {
      const hs = n.handlers.filter((h) => h.verb === 'go' || h.verb === 'open');
      for (const h of hs) {
        const { kind, to } = dest(h.target);
        if (!ids.has(to) || to === s.id || out.some((e) => e.from === s.id && e.to === to)) continue;
        const events = hs.filter((x) => dest(x.target).to === to).map((x) => x.event);
        const keys = t.handlers.filter((x) => x.event.startsWith('key ') && dest(x.target).to === to).map((x) => x.event.slice(4));
        out.push({ from: s.id, to, label: labelOf(t, n, events, keys, touch), sheet: kind === 'sheet', menu: kind === 'action-sheet', tab: n.kind === 'tab' });
      }
    }
  }
  return out;
}

/** Where the app starts: its own entry screen, before a website's landing page. */
const entryOf = (screens: ScreenInfo[]) => {
  const app = screens.filter((s) => s.platforms.some((p) => p !== 'web'));
  return app.find((s) => s.entry) ?? app[0] ?? screens.find((s) => s.entry) ?? screens[0];
};

/** Main path first, then sheets, then menus, then tabs: the order a person most often takes. */
const rank = (e: Edge) => (e.tab ? 3 : e.menu ? 2 : e.sheet ? 1 : 0);

/**
 * Where each screen sits on the board, in columns and rows. The main path runs along the top row; side trips hang
 * under the screen they leave from, centred on it; anything the taps never reach comes last.
 */
export function boardSpots(screens: ScreenInfo[], edges: Edge[]): Map<string, { col: number; row: number }> {
  const out = new Map<string, { col: number; row: number }>();
  const entry = entryOf(screens);
  if (!entry) return out;
  const ids = new Set(screens.map((s) => s.id));
  const from = (id: string) => edges.filter((e) => e.from === id && ids.has(e.to)).toSorted((a, b) => rank(a) - rank(b));
  for (let id: string | undefined = entry.id, col = 0; id && !out.has(id); col++) {
    out.set(id, { col, row: 0 });
    id = from(id).find((e) => !out.has(e.to))?.to;
  }
  const free = (row: number, col: number) => ![...out.values()].some((p) => p.row === row && Math.abs(p.col - col) < 1);
  for (let row = 0; row < screens.length; row++) {
    const parents = [...out.entries()].filter(([, p]) => p.row === row).toSorted((a, b) => a[1].col - b[1].col);
    for (const [id, p] of parents) {
      const kids = [...new Set(from(id).map((e) => e.to))].filter((k) => !out.has(k));
      kids.forEach((k, i) => {
        let col = p.col + i - (kids.length - 1) / 2;
        while (!free(row + 1, col)) col += 0.5;
        out.set(k, { col, row: row + 1 });
      });
    }
  }
  const last = Math.max(0, ...[...out.values()].map((p) => p.row));
  let col = Math.max(-1, ...[...out.values()].filter((p) => p.row === last).map((p) => p.col)) + 1;
  for (const s of screens) if (!out.has(s.id)) out.set(s.id, { col: col++, row: last });
  return out;
}

/** The same screens three to a row, in the order a person meets them, for a phone's narrow board. */
export function phoneSpots(screens: ScreenInfo[], edges: Edge[], per = 3): Map<string, { col: number; row: number }> {
  const entry = entryOf(screens);
  const order: string[] = [];
  const q = entry ? [entry.id] : [];
  while (q.length) {
    const id = q.shift()!;
    if (order.includes(id)) continue;
    order.push(id);
    for (const e of edges.filter((x) => x.from === id).toSorted((a, b) => rank(a) - rank(b))) q.push(e.to);
  }
  for (const s of screens) if (!order.includes(s.id)) order.push(s.id);
  return new Map(order.filter((id) => screens.some((s) => s.id === id)).map((id, i) => [id, { col: i % per, row: Math.floor(i / per) }]));
}

/** Color roles a node paints with: its own token args, and its component's tokens for its variant. */
export function colorsOf(n: TreeNode, contracts: Record<string, { tokens?: Record<string, string> }>): string[] {
  const out = n.args.filter((a) => a.startsWith('color.')).map((a) => a.slice(6));
  const c = contracts[n.kind];
  if (c?.tokens) {
    const variant = n.args.find((a) => a.startsWith('variant='))?.slice(8);
    for (const [k, v] of Object.entries(c.tokens)) {
      const head = k.split('.')[0]!;
      const forVariant = head === variant || !['primary', 'secondary', 'ghost', 'danger', 'neutral'].includes(head);
      if (forVariant && !k.includes('@') && /^\{color\./.test(v)) out.push(v.slice(7, -1));
    }
  }
  return [...new Set(out)];
}

/** App screens in the order a person meets them: down the main path first (taps that go before sheets), then the side trips, then any the taps never reach. */
export function journeyOrder(screens: ScreenInfo[], edges: Edge[]): string[] {
  const entry = screens.find((s) => s.entry) ?? screens[0];
  if (!entry) return [];
  const ids = new Set(screens.map((s) => s.id));
  const out: string[] = [];
  const walk = (id: string) => {
    if (out.includes(id) || !ids.has(id)) return;
    out.push(id);
    for (const e of edges.filter((x) => x.from === id).toSorted((a, b) => rank(a) - rank(b))) walk(e.to);
  };
  walk(entry.id);
  return [...out, ...screens.map((s) => s.id).filter((id) => !out.includes(id))];
}
