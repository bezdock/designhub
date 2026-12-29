import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { core, type ScreenInfo } from '../src/lib/core';
import { DemoSource } from '../src/lib/demo';
import { boardSpots, edgesOf, phoneSpots } from '../src/lib/journey';
import { prepareReview } from '../src/lib/review';
import type { Snapshot } from '../src/lib/source';
import { commentsOf, lineDiff, type Tree, twinOf } from '../src/lib/twin';
import { placeLabels, type Pt, routeLines } from '../src/lib/wires';
import { screenData } from '../src/views/Twin';

const wasm = readFileSync(resolve(import.meta.dirname, '../public/designhub-core.wasm'));
let head: Snapshot;
let base: Snapshot;
let screens: ScreenInfo[];
const trees: Record<string, Tree> = {};
const design = (s: Snapshot) => Object.fromEntries(Object.entries(s.files).filter(([p]) => p.startsWith('design/')));

beforeAll(async () => {
  vi.stubGlobal('fetch', async () => new Response(wasm));
  const demo = new DemoSource({});
  const [repo] = await demo.repos();
  const pr = (await demo.targets(repo!)).find((t) => t.kind === 'pr')!;
  head = await demo.snapshot(pr.repo, pr.ref);
  base = await demo.snapshot(pr.repo, pr.baseRef!);
  screens = (await core<ScreenInfo[]>({ cmd: 'screens', files: design(head) })).filter((s) => s.kind === 'screen' && !s.variant_of);
  for (const s of screens) trees[s.id] = await core<Tree>({ cmd: 'tree', files: design(head), id: s.id });
});

describe('Twin: a screen in plain words', () => {
  it('names each part, says what the pull request changed and which comment it answers', async () => {
    const baseTree = await core<Tree>({ cmd: 'tree', files: design(base), id: 'ledger' });
    const t = twinOf({ tree: trees.ledger!, base: baseTree, screen: 'ledger', platforms: ['ios', 'android'], data: screenData(head.files, 'ledger'), baseData: screenData(base.files, 'ledger'), comments: commentsOf(head.files) });
    expect(t.parts.map((p) => p.title)).toEqual(['Top bar', 'Balance', 'Entries', 'Add expense']);
    const balance = t.parts.find((p) => p.title === 'Balance')!;
    expect(balance.words).toBe('Shows "Ben and Chloe owe you" above "€42.50", the largest text on the screen.');
    expect(balance.change).toBe('The label said "You are owed". Now it says "Ben and Chloe owe you"');
    expect(balance.asked?.id).toBe('c-0001');
    expect(t.changed).toBe(1);
    expect(t.parts.find((p) => p.title === 'Add expense')!.words).toBe('The main button. Tap opens the add entry sheet. The n key does the same.');
  });

  it('every part owns the file lines that draw it', () => {
    const t = twinOf({ tree: trees.ledger!, screen: 'ledger', platforms: ['ios'] });
    const lines = (head.files['design/screens/ledger.screen'] ?? '').split('\n');
    const balance = t.parts.find((p) => p.title === 'Balance')!;
    expect(balance.lines.some((n) => lines[n]!.includes('{.owed}'))).toBe(true);
  });

  it('a line diff strikes the old line and adds the new one, numbered by the new file', () => {
    expect(lineDiff('a\nb\nc', 'a\nB\nc')).toEqual([
      { n: 1, text: 'a', kind: 'ctx', line: 0 },
      { n: 2, text: 'b', kind: 'del' },
      { text: 'B', kind: 'add', line: 1 },
      { n: 3, text: 'c', kind: 'ctx', line: 2 },
    ]);
  });
});

describe('journey: screens laid out by their own taps', () => {
  it('edges come from go and open handlers, labelled by what the user taps', () => {
    const edges = edgesOf(trees, screens);
    expect(edges).toContainEqual(expect.objectContaining({ from: 'ledgers', to: 'ledger', label: 'Tap a ledger' }));
    expect(edges.find((e) => e.from === 'ledger' && e.to === 'add-entry')).toMatchObject({ sheet: true, label: 'Add expense or n' });
    // a menu opened from a row says every way to open it
    expect(edges.find((e) => e.from === 'ledger' && e.to === 'entry-actions')).toMatchObject({ menu: true, label: 'Tap, swipe or hold a row' });
    expect(edges.find((e) => e.from === 'ledgers' && e.to === 'settings')).toMatchObject({ tab: true, label: 'Settings tab' });
  });
  it('the main path runs along the top row, side trips hang under where they start', () => {
    const spots = boardSpots(screens, edgesOf(trees, screens));
    const row = (r: number) => [...spots.entries()].filter(([, p]) => p.row === r).toSorted((a, b) => a[1].col - b[1].col).map(([id]) => id);
    expect(row(0)).toEqual(['welcome', 'ledgers', 'ledger', 'add-entry']);
    expect(row(1)).toEqual(expect.arrayContaining(['new-ledger', 'settings', 'entry-actions']));
    // the app's own entry leads, not a website's landing page
    expect(spots.get('welcome')).toEqual({ col: 0, row: 0 });
    // the landing page sits under the screen it leads to, not at the far end
    expect(spots.get('landing')).toEqual({ col: -0.5, row: 1 });
  });
  it('a phone lays the same screens three to a row, in the order a person meets them', () => {
    const spots = phoneSpots(screens, edgesOf(trees, screens));
    expect([...spots.entries()].filter(([, p]) => p.row === 0).map(([id]) => id)).toEqual(['welcome', 'ledgers', 'ledger']);
    expect(Math.max(...[...spots.values()].map((p) => p.col))).toBe(2);
  });
});

describe('lines between screens', () => {
  const size = { w: 390, h: 844, title: 110 };
  const layout = (phone: boolean) => {
    const edges = edgesOf(trees, screens);
    const spots = phone ? phoneSpots(screens, edges) : boardSpots(screens, edges);
    const at = new Map([...spots].map(([id, s]): [string, Pt] => [id, { x: s.col * (phone ? 560 : 790), y: s.row * (phone ? 1220 : 1140) }]));
    return { at, lines: routeLines(edges.map((e) => ({ key: `${e.from}>${e.to}`, from: e.from, to: e.to, text: e.label })), at, size) };
  };
  const segs = (pts: Pt[]) => pts.slice(1).map((q, i) => ({ x0: Math.min(pts[i]!.x, q.x), x1: Math.max(pts[i]!.x, q.x), y0: Math.min(pts[i]!.y, q.y), y1: Math.max(pts[i]!.y, q.y) }));

  it.each([['desktop', false], ['phone', true]] as const)('on a %s, no line runs over a screen or a title, and no two share a stretch', (_, phone) => {
    const { at, lines } = layout(phone);
    expect(lines.length).toBeGreaterThan(8);
    for (const l of lines) for (const g of segs(l.pts)) {
      expect(g.x0 === g.x1 || g.y0 === g.y1).toBe(true);
      for (const [id, c] of at) expect(g.x1 > c.x && g.x0 < c.x + size.w && g.y1 > c.y - size.title && g.y0 < c.y + size.h, `${l.key} over ${id}`).toBe(false);
      for (const o of lines) if (o.key < l.key) for (const h of segs(o.pts)) {
        const flat = g.y0 === g.y1 && h.y0 === h.y1 && g.y0 === h.y0 && Math.min(g.x1, h.x1) > Math.max(g.x0, h.x0);
        const upright = g.x0 === g.x1 && h.x0 === h.x1 && g.x0 === h.x0 && Math.min(g.y1, h.y1) > Math.max(g.y0, h.y0);
        expect(flat || upright, `${l.key} on ${o.key}`).toBe(false);
      }
    }
  });

  it('a label shows only where it covers nothing, and a picked screen shows all of its own', () => {
    const { at, lines } = layout(false);
    for (const k of [0.15, 0.34, 0.6, 1]) {
      const labels = placeLabels(lines, at, size, k);
      for (const t of labels) for (const c of at.values()) expect(Math.abs(t.x - c.x - size.w / 2) < size.w / 2 && t.y > c.y - size.title && t.y < c.y + size.h, `${t.text} at ${k}`).toBe(false);
      for (const a of labels) for (const b of labels) if (a.key < b.key) expect(Math.abs(a.y - b.y) >= 19.9 / k || Math.abs(a.x - b.x) >= 30 / k).toBe(true);
    }
    const own = lines.filter((l) => l.from === 'ledgers' || l.to === 'ledgers');
    expect(placeLabels(own, at, size, 0.15, true)).toHaveLength(own.length);
  });

  it('screens dragged onto each other still get their lines', () => {
    const at = new Map([['a', { x: 0, y: 0 }], ['b', { x: 100, y: 50 }]]);
    expect(routeLines([{ key: 'a>b', from: 'a', to: 'b', text: 'Go' }], at, size)[0]!.pts.length).toBeGreaterThan(1);
  });
  it('a large app is laid out quickly', () => {
    const at = new Map(Array.from({ length: 40 }, (_, i): [string, Pt] => [`s${i}`, { x: (i % 8) * 790, y: Math.floor(i / 8) * 1140 }]));
    const links = Array.from({ length: 70 }, (_, i) => ({ from: `s${i % 40}`, to: `s${(i * 7 + 3) % 40}` })).filter((l) => l.from !== l.to).map((l, i) => ({ ...l, key: `${i}`, text: 'Go' }));
    const t = performance.now();
    routeLines(links, at, size);
    expect(performance.now() - t).toBeLessThan(3000);
  });
});

describe('answering the agent', () => {
  const date = '2026-12-20';
  it('marks the question answered with the picked option, in the review commit', () => {
    const r = prepareReview(head, [{ id: 'q-002', action: 'answer', note: '2' }], 'reviewer', date);
    expect(r.files['design/questions/q-002.md']).toMatch(/^status: answered$/m);
    expect(r.files['design/questions/q-002.md']).toMatch(/^answer: 2$/m);
    expect(r.message).toContain('Answered: q-002');
  });
  it('refuses an option the question does not have, or a question already answered', () => {
    expect(() => prepareReview(head, [{ id: 'q-002', action: 'answer', note: '7' }], 'reviewer', date)).toThrow(/no option 7/);
    const done = { ...head, files: { ...head.files, 'design/questions/q-002.md': head.files['design/questions/q-002.md']!.replace('status: open', 'status: answered') } };
    expect(() => prepareReview(done, [{ id: 'q-002', action: 'answer', note: '0' }], 'reviewer', date)).toThrow(/already answered/);
  });
});
