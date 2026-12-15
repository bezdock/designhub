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
      'design/icons/search.svg',
      'design/tokens/color.tokens.json#color.clay.600',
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
    expect(buildManifest(parseDesign(after)).pending).toBe(5);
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
