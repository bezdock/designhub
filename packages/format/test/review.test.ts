import { describe, expect, it } from 'vitest';
import { applyDecision, buildManifest, checkOutput, decisionChanges, evaluateApproval, itemHash, parseAttestations, parseDesign, readDesignFiles, reviewItems, validateDesign } from '../src/index.js';
import { FIXTURE } from './helpers.js';

const files = readDesignFiles(FIXTURE);
const all = { exists: () => true };
const design = parseDesign(files, all);
const items = reviewItems(design);
const find = (id: string) => items.find((i) => i.id === id)!;

describe('review decisions', () => {
  it('lists file items and per-token overrides', () => {
    expect(items.filter((i) => i.status === 'in_review').map((i) => i.id).sort()).toEqual([
      'design/components/cta.contract.json',
      'design/components/input.contract.json',
      'design/components/list-row.contract.json',
      'design/icons/arrow-left.svg',
      'design/icons/book.svg',
      'design/icons/plus.svg',
      'design/icons/search.svg',
      'design/icons/settings.svg',
      'design/patterns/empty-state.screen',
      'design/screens/add-entry.screen',
      'design/screens/entry-actions.screen',
      'design/screens/landing.b.screen',
      'design/screens/landing.screen',
      'design/screens/ledger.screen',
      'design/screens/ledgers.screen',
      'design/screens/new-ledger.screen',
      'design/screens/welcome.screen',
      'design/tokens/color.tokens.json#color.clay.600',
      'design/tokens/layout.tokens.json',
      'design/tokens/marketing.tokens.json',
      'design/tokens/motion.tokens.json',
    ]);
  });

  it('approves a component with the human login and rebuilds outputs', () => {
    const after = applyDecision(files, find('design/components/input.contract.json'), { action: 'approve' }, 'akhiakl', '2026-11-30');
    expect(JSON.parse(after['design/components/input.contract.json']!).$extensions.designhub).toEqual({ status: 'approved', by: 'akhiakl' });
    const changes = decisionChanges(files, after);
    expect(Object.keys(changes).sort()).toEqual(['design/components/input.contract.json', 'design/generated/DESIGN.md', 'design/manifest.json']);
    expect(JSON.parse(changes['design/manifest.json']!).components.input).toBe('approved');
    expect(validateDesign(parseDesign({ ...after, ...changes }, all), { drift: true })).toEqual([]);
  });

  it('approving a token override inside an approved file removes the override', () => {
    const after = applyDecision(files, find('design/tokens/color.tokens.json#color.clay.600'), { action: 'approve' }, 'akhiakl', '2026-11-30');
    const clay = JSON.parse(after['design/tokens/color.tokens.json']!).color.clay['600'];
    expect(clay.$extensions).toBeUndefined();
    expect(buildManifest(parseDesign(after)).pending).toBe(11);
  });

  it('keeps a token\'s motion preset through approval and rejection', () => {
    const p = 'design/tokens/motion.tokens.json';
    const j = JSON.parse(files[p]!);
    j.motion.transition.push.$extensions.designhub = { preset: 'push', status: 'in_review', by: 'agent' };
    const src = { ...files, [p]: JSON.stringify(j) };
    const item = reviewItems(parseDesign(src, all)).find((i) => i.token === 'motion.transition.push')!;
    const ext = (f: Record<string, string>) => JSON.parse(f[p]!).motion.transition.push.$extensions.designhub;
    expect(ext(applyDecision(src, item, { action: 'approve' }, 'akhiakl', '2026-11-30'))).toEqual({ preset: 'push', status: 'approved', by: 'akhiakl' });
    expect(ext(applyDecision(src, item, { action: 'reject', note: 'Too slow.' }, 'akhiakl', '2026-11-30'))).toMatchObject({ preset: 'push', status: 'draft' });
  });

  it('approves a screen and picks a variant in one commit', () => {
    const base = applyDecision(files, find('design/screens/ledgers.screen'), { action: 'approve' }, 'akhiakl', '2026-11-30');
    expect(base['design/screens/ledgers.screen']).toMatch(/^  status approved by=akhiakl$/m);
    const pick = applyDecision(files, find('design/screens/landing.b.screen'), { action: 'approve' }, 'akhiakl', '2026-11-30');
    expect(pick['design/screens/landing.b.screen']).toBeUndefined();
    expect(pick['design/screens/landing.screen']).toMatch(/^screen landing\b/m);
    expect(pick['design/screens/landing.screen']).toBe(files['design/screens/landing.b.screen']!.replace(/^screen landing\.b/m, 'screen landing').replace(/^  status in_review by=agent$/m, '  status approved by=akhiakl'));
    const changes = decisionChanges(files, pick);
    expect(changes['design/screens/landing.b.screen']).toBeNull();
    const rej = applyDecision(files, find('design/screens/ledgers.screen'), { action: 'reject', note: 'Empty state needs a primary action.' }, 'akhiakl', '2026-11-30');
    expect(rej['design/screens/ledgers.screen']).toMatch(/^  status draft by=agent note=reviews\/\S+\.md$/m);
  });

  it('rejects with a note the agent reads next', () => {
    const after = applyDecision(files, find('design/icons/search.svg'), { action: 'reject', note: 'Handle is too short at 16px.' }, 'akhiakl', '2026-11-30');
    expect(after['design/reviews/2026-11-30-search.md']).toBe('---\nitem: design/icons/search.svg\nby: akhiakl\ndecision: rejected\n---\nHandle is too short at 16px.\n');
    expect(after['design/icons/search.svg']).toContain('{"designhub":{"status":"draft","by":"agent","note":"reviews/2026-11-30-search.md"},"tags":["find","filter","lookup"]}');
    const d = parseDesign(after, all);
    expect(validateDesign(d, { drift: false })).toEqual([]);
    expect(buildManifest(d).rejected).toBe(2);
  });

  it('keeps contrast pairs when approving a token file and refuses agent or empty notes', () => {
    const after = applyDecision(files, find('design/tokens/motion.tokens.json'), { action: 'approve' }, 'akhiakl', '2026-11-30');
    expect(JSON.parse(after['design/tokens/motion.tokens.json']!).$extensions.designhub.status).toBe('approved');
    const rej = applyDecision(files, find('design/tokens/color.tokens.json'), { action: 'reject', note: 'too cold' }, 'akhiakl', '2026-11-30');
    expect(JSON.parse(rej['design/tokens/color.tokens.json']!).$extensions.designhub.pairs).toHaveLength(6);
    expect(() => applyDecision(files, find('design/icons/search.svg'), { action: 'approve' }, 'agent', 'x')).toThrow();
    expect(() => applyDecision(files, find('design/icons/search.svg'), { action: 'reject', note: ' ' }, 'akhiakl', 'x')).toThrow();
  });
});

describe('approval attestations', () => {
  const INPUT = 'design/components/input.contract.json';
  it('an attested approval passes; agent-written or edited approvals fail', async () => {
    const approved = applyDecision(files, find(INPUT), { action: 'approve' }, 'akhiakl', '2026-12-09');
    const h = await itemHash(approved, find(INPUT));
    expect((await evaluateApproval(files, approved, { [INPUT]: h })).conclusion).toBe('success');
    expect((await evaluateApproval(files, approved, {})).unattested.map((i) => i.id)).toEqual([INPUT]);
    const edited = { ...approved, [INPUT]: approved[INPUT]!.replace('"input"', '"input2"').replace('"name": "input2"', '"name": "input"').replace(/"rules": \[/, '"rules": ["x", ') };
    expect((await evaluateApproval(files, edited, { [INPUT]: h })).conclusion).toBe('failure');
  });
  it('status-only changes keep the content hash; the attestation survives a round trip', async () => {
    const approved = applyDecision(files, find(INPUT), { action: 'approve' }, 'akhiakl', '2026-12-09');
    expect(await itemHash(approved, find(INPUT))).toBe(await itemHash(files, find(INPUT)));
    const r = await evaluateApproval(files, approved, { [INPUT]: await itemHash(approved, find(INPUT)) });
    expect(parseAttestations(checkOutput(r).text)).toEqual(r.attest);
    expect(parseAttestations('<!-- designhub-attest {"a":"not-a-hash"} -->')).toEqual({});
  });
});
