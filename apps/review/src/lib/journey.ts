/** The screens board lays itself out from the app's own taps: every `go` and `open` in the screen files is an edge. */
import type { ScreenInfo } from './core';
import type { Tree, TreeNode } from './twin';

export interface Edge { from: string; to: string; label: string; sheet: boolean }

const unq = (s: string) => s.replace(/^"|"$/g, '');
const single = (s: string) => s.replace(/ies$/, 'y').replace(/s$/, '');

/** "Create a ledger", "tap a ledger", "Settings tab", "Add expense opens a sheet". */
function labelOf(t: Tree, n: TreeNode, sheet: boolean, touch: boolean): string {
  const text = n.args.find((a) => a.startsWith('"'));
  let l: string;
  if (n.kind === 'tab') l = `${text ? unq(text) : n.id} tab`;
  else if (n.kind === 'list-row' || n.kind === 'card') {
    const list = n.parent !== null ? t.nodes[n.parent] : undefined;
    const each = list?.args.find((a) => a.startsWith('each='))?.slice(5);
    l = `${touch ? 'tap' : 'click'} a ${each ? single(each) : 'row'}`;
  } else l = text ? unq(text) : n.id.replace(/-/g, ' ');
  return sheet ? `${l} opens a sheet` : l;
}

export function edgesOf(trees: Record<string, Tree>, screens: ScreenInfo[]): Edge[] {
  const ids = new Set(screens.map((s) => s.id));
  const out: Edge[] = [];
  for (const s of screens) {
    const t = trees[s.id];
    if (!t) continue;
    const touch = s.platforms.some((p) => p !== 'web');
    for (const n of t.nodes) {
      for (const h of n.handlers) {
        if (h.verb !== 'go' && h.verb !== 'open') continue;
        const words = (h.target ?? '').split(' ');
        const kind = words.length > 1 ? words[0]! : '';
        const to = words.at(-1)!;
        if (!ids.has(to) || to === s.id || out.some((e) => e.from === s.id && e.to === to)) continue;
        if (kind === 'action-sheet') continue; // menus stay with their screen
        out.push({ from: s.id, to, label: labelOf(t, n, kind === 'sheet', touch), sheet: kind === 'sheet' });
      }
    }
  }
  return out;
}

export interface Layout { before: string[]; focus: string; after?: string | undefined; branches: { from: string; to: string }[]; rest: string[] }

/** The path from the app's entry to the screen under review, the next step after it, and side trips. */
export function layout(screens: ScreenInfo[], edges: Edge[], focus: string): Layout {
  const app = screens.filter((s) => s.platforms.some((p) => p !== 'web'));
  const pool = app.length ? app : screens;
  const entry = pool.find((s) => s.entry) ?? pool[0]!;
  // shortest path entry -> focus
  const prev = new Map<string, string>();
  const q = [entry.id];
  const seen = new Set(q);
  while (q.length) {
    const c = q.shift()!;
    for (const e of edges.filter((x) => x.from === c)) if (!seen.has(e.to)) { seen.add(e.to); prev.set(e.to, c); q.push(e.to); }
  }
  const path: string[] = [];
  for (let c: string | undefined = focus; c && c !== entry.id; c = prev.get(c)) path.unshift(c);
  if (focus !== entry.id) path.unshift(entry.id);
  const before = path.slice(0, -1).slice(-2);
  const after = edges.find((e) => e.from === focus && e.sheet && !before.includes(e.to))?.to ?? edges.find((e) => e.from === focus && !before.includes(e.to))?.to;
  const on = new Set([...before, focus, ...(after ? [after] : [])]);
  const branches: { from: string; to: string }[] = [];
  // side trips by tab before sheets, so the board reads left to right as the app nav does
  for (const b of before) for (const e of edges.filter((x) => x.from === b && !on.has(x.to)).toSorted((x, y) => Number(x.sheet) - Number(y.sheet))) if (branches.length < 2 && !branches.some((x) => x.to === e.to)) { branches.push({ from: b, to: e.to }); on.add(e.to); }
  return { before, focus, after, branches, rest: screens.map((s) => s.id).filter((id) => !on.has(id)) };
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
    for (const e of edges.filter((x) => x.from === id).toSorted((a, b) => Number(a.sheet) - Number(b.sheet))) walk(e.to);
  };
  walk(entry.id);
  return [...out, ...screens.map((s) => s.id).filter((id) => !out.includes(id))];
}
