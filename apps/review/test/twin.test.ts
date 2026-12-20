import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { core, type ScreenInfo } from '../src/lib/core';
import { DemoSource } from '../src/lib/demo';
import { edgesOf, layout } from '../src/lib/journey';
import { prepareReview } from '../src/lib/review';
import type { Snapshot } from '../src/lib/source';
import { commentsOf, lineDiff, type Tree, twinOf } from '../src/lib/twin';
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
    expect(edges).toContainEqual(expect.objectContaining({ from: 'ledgers', to: 'ledger', label: 'tap a ledger' }));
    expect(edges.find((e) => e.from === 'ledger' && e.to === 'add-entry')).toMatchObject({ sheet: true });
  });
  it('the changed screen sits in the middle, the path to it before, its sheet after', () => {
    const lay = layout(screens, edgesOf(trees, screens), 'ledger');
    expect(lay.before).toEqual(['welcome', 'ledgers']);
    expect(lay.after).toBe('add-entry');
    expect(lay.rest).not.toContain('ledger');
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
