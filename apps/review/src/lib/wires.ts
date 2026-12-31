/** Lines between the cards of a board. They run in the gaps between cards, each in a lane of its own, and never over a card or its title. */

export interface Pt { x: number; y: number }
interface Box { x: number; y: number; w: number; h: number }
export interface Link { key: string; from: string; to: string; text: string }
export interface Line extends Link { pts: Pt[] }
export interface Label { key: string; text: string; x: number; y: number }
/** Card size, and the room its title takes above it, in world units. */
export interface CardSize { w: number; h: number; title: number }

/** Clear space around a card, and between two lines side by side. */
const CLEAR = 40;
const LANE = 36;
const LANES = 4;
const BEND = 140;
const CROSS = 260;
const SHARED = 6000;
/** Per unit of length over a card: only taken when cards are dragged so close that no gap is left. */
const OVER = 40;

/** The middle of a side first: lines that follow the main path stay straight. */
const SIDE = [0.5, 0.36, 0.64, 0.22, 0.78];
const FOOT = [0.5, 0.3, 0.7, 0.14, 0.86];

interface Port { id: string; edge: Pt; node: Pt; flat: boolean; cost: number }

function portsOf(id: string, at: Pt, s: CardSize): Port[] {
  const out: Port[] = [];
  SIDE.forEach((f, i) => {
    const y = at.y + s.h * f;
    out.push({ id: `${id}:r${i}`, edge: { x: at.x + s.w, y }, node: { x: at.x + s.w + CLEAR, y }, flat: true, cost: i * 12 });
    out.push({ id: `${id}:l${i}`, edge: { x: at.x, y }, node: { x: at.x - CLEAR, y }, flat: true, cost: i * 12 });
  });
  FOOT.forEach((f, i) => {
    const x = at.x + s.w * f, y = at.y + s.h;
    out.push({ id: `${id}:b${i}`, edge: { x, y }, node: { x, y: y + CLEAR }, flat: false, cost: i * 12 });
  });
  return out;
}

/** Sorted grid lines: ports exactly where they are, lanes only where they keep their distance. */
function gridLines(ports: number[], lanes: number[]): number[] {
  const out = [...new Set(ports)];
  for (const v of lanes) if (!out.some((o) => Math.abs(o - v) < LANE * 0.6)) out.push(v);
  return out.sort((a, b) => a - b);
}

class Heap {
  private a: { c: number; s: number }[] = [];
  get size() { return this.a.length; }
  push(c: number, s: number) {
    const a = this.a;
    let i = a.push({ c, s }) - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p]!.c <= a[i]!.c) break; [a[p], a[i]] = [a[i]!, a[p]!]; i = p; }
  }
  pop() {
    const a = this.a, top = a[0]!, last = a.pop()!;
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        let m = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < a.length && a[c]!.c < a[m]!.c) m = c;
        if (m === i) break;
        [a[m], a[i]] = [a[i]!, a[m]!]; i = m;
      }
    }
    return top;
  }
}

/** Finds a way for every link: short ones first, then each next one around those, with few turns and few crossings. */
export function routeLines(links: Link[], at: Map<string, Pt>, s: CardSize): Line[] {
  const cards = [...at.values()];
  const ports = new Map([...at].map(([id, p]) => [id, portsOf(id, p, s)]));
  const all = [...ports.values()].flat();
  const near = Array.from({ length: LANES }, (_, i) => CLEAR + i * LANE);
  const xs = gridLines(all.map((p) => p.node.x), cards.flatMap((c) => near.flatMap((d) => [c.x - d, c.x + s.w + d])));
  const ys = gridLines(all.map((p) => p.node.y), cards.flatMap((c) => near.flatMap((d) => [c.y - s.title - d + CLEAR, c.y + s.h + d])));
  const nx = xs.length, ny = ys.length;
  const xi = new Map(xs.map((v, i) => [v, i])), yi = new Map(ys.map((v, i) => [v, i]));
  const nodeOf = (p: Pt) => yi.get(p.y)! * nx + xi.get(p.x)!;

  const over = (x0: number, y0: number, x1: number, y1: number) => cards.some((c) => x1 > c.x - CLEAR && x0 < c.x + s.w + CLEAR && y1 > c.y - s.title && y0 < c.y + s.h + CLEAR);
  // step cost to the right of and below each node
  const right = new Float64Array(nx * ny), down = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const n = j * nx + i, x = xs[i]!, y = ys[j]!;
    if (i + 1 < nx) right[n] = (xs[i + 1]! - x) * (over(x, y, xs[i + 1]!, y) ? OVER : 1);
    if (j + 1 < ny) down[n] = (ys[j + 1]! - y) * (over(x, y, x, ys[j + 1]!) ? OVER : 1);
  }
  // what earlier lines already use: steps, and per node 1 = passed flat, 2 = passed upright, 4 = turned or ended there
  const usedRight = new Uint8Array(nx * ny), usedDown = new Uint8Array(nx * ny), passed = new Uint8Array(nx * ny);
  const taken = new Set<string>();

  const find = (l: Link): Pt[] => {
    const best = new Float64Array(nx * ny * 2).fill(Infinity);
    const prev = new Int32Array(nx * ny * 2).fill(-1);
    const heap = new Heap();
    const portCost = (p: Port) => p.cost + (taken.has(p.id) ? SHARED : 0);
    const starts = new Map<number, Port>(), ends = new Map<number, Port[]>();
    for (const p of ports.get(l.from)!) {
      const st = nodeOf(p.node) * 2 + (p.flat ? 0 : 1);
      if (portCost(p) < best[st]!) { best[st] = portCost(p); starts.set(st, p); heap.push(best[st]!, st); }
    }
    for (const p of ports.get(l.to)!) { const n = nodeOf(p.node); ends.set(n, [...(ends.get(n) ?? []), p]); }
    let done: { c: number; st: number; port: Port } | undefined;
    while (heap.size) {
      const { c, s: st } = heap.pop();
      if (done && c >= done.c) break;
      if (c > best[st]!) continue;
      const n = st >> 1, up = st & 1, i = n % nx, j = (n - i) / nx;
      for (const port of ends.get(n) ?? []) {
        const total = c + portCost(port) + (port.flat === !up ? 0 : BEND);
        if (!done || total < done.c) done = { c: total, st, port };
      }
      const go = (m: number, d: 0 | 1, cost: number, used: number) => {
        const pass = passed[m]!;
        const next = c + cost + (used ? SHARED : 0) + (d === up ? 0 : BEND + (passed[n] ? SHARED : 0)) + (pass & 4 ? SHARED : pass & (d ? 1 : 2) ? CROSS : 0);
        const t = m * 2 + d;
        if (next < best[t]!) { best[t] = next; prev[t] = st; starts.delete(t); heap.push(next, t); }
      };
      if (i + 1 < nx) go(n + 1, 0, right[n]!, usedRight[n]!);
      if (i > 0) go(n - 1, 0, right[n - 1]!, usedRight[n - 1]!);
      if (j + 1 < ny) go(n + nx, 1, down[n]!, usedDown[n]!);
      if (j > 0) go(n - nx, 1, down[n - nx]!, usedDown[n - nx]!);
    }
    const path: number[] = [];
    for (let st = done!.st; st >= 0; st = prev[st]!) path.unshift(st);
    const start = starts.get(path[0]!)!;
    taken.add(start.id).add(done!.port.id);
    path.forEach((st, a) => {
      const n = st >> 1;
      passed[n]! |= st & 1 ? 2 : 1;
      if (a === 0 || a === path.length - 1 || (path[a + 1]! & 1) !== (st & 1)) passed[n]! |= 4;
      if (!a) return;
      const m = path[a - 1]! >> 1, lo = Math.min(m, n);
      if (Math.abs(m - n) === 1) usedRight[lo] = 1; else usedDown[lo] = 1;
    });
    return corners([start.edge, ...path.map((st) => { const n = st >> 1; return { x: xs[n % nx]!, y: ys[Math.floor(n / nx)]! }; }), done!.port.edge]);
  };

  const far = (l: Link) => { const a = at.get(l.from)!, b = at.get(l.to)!; return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) * 2; };
  const found = new Map(links.filter((l) => at.has(l.from) && at.has(l.to)).toSorted((a, b) => far(a) - far(b)).map((l) => [l.key, find(l)]));
  return links.flatMap((l) => { const pts = found.get(l.key); return pts ? [{ ...l, pts }] : []; });
}

/** Only the points where a line turns, and its two ends. */
function corners(pts: Pt[]): Pt[] {
  return pts.filter((p, i) => {
    const a = pts[i - 1], b = pts[i + 1];
    return !a || !b || !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y));
  });
}

/** The line as an SVG path, its corners rounded, ending a little short of the card. */
export function pathOf(pts: Pt[], radius = 32, short = 10): { d: string; tip: Pt; angle: number } {
  const a = pts.at(-2)!, z = pts.at(-1)!;
  const angle = Math.atan2(z.y - a.y, z.x - a.x);
  const tip = { x: z.x - Math.round(Math.cos(angle)) * short, y: z.y - Math.round(Math.sin(angle)) * short };
  const all = [...pts.slice(0, -1), tip];
  let d = `M${all[0]!.x} ${all[0]!.y}`;
  for (let i = 1; i < all.length - 1; i++) {
    const p = all[i - 1]!, c = all[i]!, n = all[i + 1]!;
    const lp = Math.hypot(c.x - p.x, c.y - p.y), ln = Math.hypot(n.x - c.x, n.y - c.y);
    const r = Math.min(radius, lp / 2, ln / 2);
    d += ` L${c.x + ((p.x - c.x) / lp) * r} ${c.y + ((p.y - c.y) / lp) * r} Q${c.x} ${c.y} ${c.x + ((n.x - c.x) / ln) * r} ${c.y + ((n.y - c.y) / ln) * r}`;
  }
  return { d: `${d} L${tip.x} ${tip.y}`, tip, angle };
}

/** Label size on screen: the text at caption size with its padding. */
const LABEL_H = 20;
const labelW = (t: string) => t.length * 6.8 + 10;
const hit = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * Where each label goes at this zoom: just above a flat stretch of its line, or on or beside an upright one, clear of cards, titles,
 * other labels and other lines. One with no room is left out, unless `all` asks for every label; then it takes the least bad spot.
 */
export function placeLabels(lines: Line[], at: Map<string, Pt>, s: CardSize, k: number, all = false): Label[] {
  const title = Math.max(s.title, 30 / k);
  const solid: Box[] = [...at.values()].map((c) => ({ x: c.x, y: c.y - title, w: s.w, h: s.h + title }));
  const gap = 3 / k;
  const ofLine = lines.map((l) => l.pts.slice(1).map((q, i) => { const p = l.pts[i]!; return { key: l.key, p, q, box: { x: Math.min(p.x, q.x) - gap, y: Math.min(p.y, q.y) - gap, w: Math.abs(p.x - q.x) + 2 * gap, h: Math.abs(p.y - q.y) + 2 * gap } }; }));
  const segs = ofLine.flat();
  const placed: (Label & { box: Box })[] = [];
  for (const [i, l] of lines.entries()) {
    const w = labelW(l.text) / k, h = LABEL_H / k;
    let best: { box: Box; bad: number } | undefined;
    const mine = ofLine[i]!;
    // a label never strays further from its line than its own size, so only what lies around the line can be in its way
    const x0 = Math.min(...mine.map((g) => g.box.x)) - w - gap * 2, y0 = Math.min(...mine.map((g) => g.box.y)) - h - gap * 2;
    const x1 = Math.max(...mine.map((g) => g.box.x + g.box.w)) + w + gap * 2, y1 = Math.max(...mine.map((g) => g.box.y + g.box.h)) + h + gap * 2;
    const around = (b: Box) => b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0;
    const cards = solid.filter(around), others = segs.filter((g) => g.key !== l.key && around(g.box)), labels = placed.filter((p) => around(p.box));
    const own = mine.toSorted((a, b) => Number(a.p.y !== a.q.y) - Number(b.p.y !== b.q.y) || b.box.w + b.box.h - a.box.w - a.box.h);
    for (const g of own) {
      const flat = g.p.y === g.q.y;
      if (!all && (flat ? g.box.w < w : g.box.h < h * 1.8)) continue;
      const beside = flat ? [0] : [0, w / 2 + gap * 1.5, -w / 2 - gap * 1.5];
      for (const dx of beside) for (const t of [0.5, 0.42, 0.58, 0.35, 0.65, 0.27, 0.73, 0.2, 0.8, 0.12, 0.88]) {
        if (best && !best.bad) break;
        const x = g.p.x + (g.q.x - g.p.x) * t + dx, y = g.p.y + (g.q.y - g.p.y) * t - (flat ? h / 2 + gap * 1.5 : 0);
        const box = { x: x - w / 2, y: y - h / 2, w, h };
        const bad = cards.reduce((n, b) => n + hit(box, b) * 3, 0) + labels.reduce((n, b) => n + hit(box, b.box) * 9, 0) + others.reduce((n, b) => n + hit(box, b.box), 0);
        if (!best || bad < best.bad) best = { box, bad };
      }
      if (best && !best.bad) break;
    }
    if (best && (all || !best.bad)) placed.push({ key: l.key, text: l.text, x: best.box.x + w / 2, y: best.box.y + h / 2, box: best.box });
  }
  return placed.map(({ box: _, ...l }) => l);
}
