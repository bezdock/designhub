import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkPaths, loadDesign, propose } from '../src/index.js';
import { fixtureCopy, readJson } from './helpers.js';

const badge = {
  name: 'badge',
  description: 'Short status label on a ledger row.',
  anatomy: ['root', 'label'],
  props: { tone: ['neutral', 'danger'] },
  states: ['default'],
  tokens: { 'root.bg': '{color.surface.raised}', 'danger.label.fg': '{color.danger}', 'label.type': '{type.label.md}', 'root.radius': '{radius.control}' },
};

describe('propose', () => {
  it('writes a new component as in_review and rebuilds the manifest', () => {
    const root = fixtureCopy();
    const r = propose(root, { kind: 'component', name: 'badge', content: badge, reason: 'status labels on rows' });
    expect(r).toMatchObject({ ok: true, path: 'design/components/badge.contract.json', status: 'in_review' });
    expect(readJson(root, r.path).$extensions.designhub).toEqual({ status: 'in_review', by: 'agent' });
    expect(readJson(root, 'design/manifest.json').components.badge).toBe('in_review');
    expect(checkPaths(root)).toEqual([]);
  });

  it('refuses approval and missing reason', () => {
    const root = fixtureCopy();
    expect(propose(root, { kind: 'component', name: 'badge', content: badge, reason: 'x', status: 'approved' as never }).violations[0]!.rule).toBe('status-agent-approved');
    const r = propose(root, { kind: 'component', name: 'badge', content: { ...badge, $extensions: { designhub: { status: 'approved', by: 'agent' } } }, reason: 'x' });
    expect(r.status).toBe('in_review');
    expect(propose(root, { kind: 'component', name: 'badge', content: badge, reason: ' ' }).ok).toBe(false);
  });

  it('reverts a proposal that introduces errors', () => {
    const root = fixtureCopy();
    const r = propose(root, { kind: 'component', name: 'badge', content: { ...badge, tokens: { 'root.bg': '{color.moss.600}' } }, reason: 'x' });
    expect(r.ok).toBe(false);
    expect(r.violations.map((v) => v.rule)).toContain('contract-semantic');
    expect(existsSync(join(root, r.path))).toBe(false);
  });

  it('sends an edited approved component back to review and keeps its note', () => {
    const root = fixtureCopy();
    const card = readJson(root, 'design/components/card.contract.json');
    card.tokens['root.border'] = '{color.border.default}';
    card.anatomy = ['root', 'title', 'body'];
    const r = propose(root, { kind: 'component', name: 'card', content: card, reason: 'per review: border in dark mode' });
    expect(r.ok).toBe(true);
    expect(readJson(root, r.path).$extensions.designhub).toEqual({ status: 'in_review', by: 'agent', note: 'reviews/2026-11-28-card.md' });

    const button = readJson(root, 'design/components/button.contract.json');
    button.rules.push('Never two primaries side by side');
    propose(root, { kind: 'component', name: 'button', content: button, reason: 'clarify rule' });
    expect(readJson(root, 'design/components/button.contract.json').$extensions.designhub.status).toBe('in_review');
  });

  it('detects unchanged content and leaves status alone', () => {
    const root = fixtureCopy();
    const button = readJson(root, 'design/components/button.contract.json');
    const r = propose(root, { kind: 'component', name: 'button', content: button, reason: 'noop' });
    expect(r).toMatchObject({ ok: true, unchanged: true, status: 'approved' });
  });

  it('merges token changes into an approved file as per-token overrides', () => {
    const root = fixtureCopy();
    const r = propose(root, {
      kind: 'tokens', name: 'space',
      content: { space: { '12': { $value: { value: 48, unit: 'px' } }, inset: { page: { $value: '{space.6}' } } } },
      reason: 'page gutter',
    });
    expect(r.ok).toBe(true);
    expect(r.status).toMatch(/file stays approved/);
    const j = readJson(root, 'design/tokens/space.tokens.json');
    expect(j.$extensions.designhub.status).toBe('approved');
    expect(j.space['12'].$extensions.designhub).toEqual({ status: 'in_review', by: 'agent' });
    expect(j.space.inset.page.$extensions.designhub.status).toBe('in_review');
    expect(j.space['4'].$extensions).toBeUndefined();
    expect(loadDesign(root).tokenFiles.length).toBe(8);
  });

  it('puts the whole file in review when a token is removed', () => {
    const root = fixtureCopy();
    const r = propose(root, { kind: 'tokens', name: 'space', content: { space: { stack: null } }, reason: 'unused' });
    expect(r.ok).toBe(true);
    const j = readJson(root, 'design/tokens/space.tokens.json');
    expect(j.space.stack).toBeUndefined();
    expect(j.$extensions.designhub.status).toBe('in_review');
  });

  it('blocks a token removal that breaks a contract', () => {
    const root = fixtureCopy();
    const r = propose(root, { kind: 'tokens', name: 'themes/light', content: { color: { focus: null } }, reason: 'x' });
    expect(r.ok).toBe(false);
    expect(r.violations.some((v) => v.rule === 'theme-parity' || v.rule === 'contract-token')).toBe(true);
  });

  it('cleans icons and stamps metadata', () => {
    const root = fixtureCopy();
    const svg = '<?xml version="1.0"?>\n<!-- x --><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor">\n  <path d="M4 12h16"/>\n</svg>';
    const r = propose(root, { kind: 'icon', name: 'minus', content: svg, reason: 'collapse rows' });
    expect(r.ok).toBe(true);
    expect(readFileSync(join(root, r.path), 'utf8')).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor"><metadata>{"designhub":{"status":"in_review","by":"agent"}}</metadata><path d="M4 12h16"/></svg>\n');
    const bad = propose(root, { kind: 'icon', name: 'dot', content: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle fill="#f00" r="2"/></svg>', reason: 'x' });
    expect(bad.ok).toBe(false);
  });

  it('removes contrast pairs and token fields set to null', () => {
    const root = fixtureCopy();
    const color = 'design/tokens/color.tokens.json';
    expect(readJson(root, color).$extensions.designhub.pairs.length).toBeGreaterThan(0);
    expect(propose(root, { kind: 'tokens', name: 'color', content: { $extensions: { designhub: { pairs: null } } }, reason: 'moved' }).ok).toBe(true);
    expect(readJson(root, color).$extensions.designhub).not.toHaveProperty('pairs');

    const space = 'design/tokens/space.tokens.json';
    const value = readJson(root, space).space['4'].$value;
    propose(root, { kind: 'tokens', name: 'space', content: { space: { '4': { $description: 'Card padding' } } }, reason: 'say what it is for' });
    expect(readJson(root, space).space['4']).toMatchObject({ $value: value, $description: 'Card padding' });
    propose(root, { kind: 'tokens', name: 'space', content: { space: { '4': { $description: null } } }, reason: 'undo' });
    expect(readJson(root, space).space['4']).toEqual({ $value: value, $extensions: { designhub: { status: 'in_review', by: 'agent' } } });
  });

  it('changes a motion preset without touching the rest of the token', () => {
    const root = fixtureCopy();
    const p = 'design/tokens/motion.tokens.json';
    const name = Object.keys(readJson(root, p).motion.transition)[0]!;
    const at = () => readJson(root, p).motion.transition[name];
    const before = at();
    const r = propose(root, { kind: 'tokens', name: 'motion', content: { motion: { transition: { [name]: { $extensions: { designhub: { preset: 'scale' } } } } } }, reason: 'softer' });
    expect(r).toMatchObject({ ok: true, path: p });
    expect(r.unchanged).toBeUndefined();
    expect(at().$value).toEqual(before.$value);
    expect(at().$extensions.designhub.preset).toBe('scale');
  });

  it('checks a set of changes together', () => {
    const root = fixtureCopy();
    const ink = { $value: '{color.ink.950}' };
    const dark = { kind: 'tokens' as const, name: 'themes/dark', content: { color: { 'on-badge': ink } } };
    const light = { kind: 'tokens' as const, name: 'themes/light', content: { color: { 'on-badge': ink } } };
    const pairs = readJson(root, 'design/tokens/color.tokens.json').$extensions.designhub.pairs;
    const pair = { kind: 'tokens' as const, name: 'color', content: { $extensions: { designhub: { pairs: [...pairs, { fg: 'color.on-badge', bg: 'color.surface.default', exempt: 'only on a badge' }] } } } };
    // each alone breaks theme parity or points at a token that is not there yet
    expect(propose(root, { ...light, reason: 'badge text' }).violations.map((v) => v.rule)).toEqual(['theme-parity']);
    const r = propose(root, { ...pair, also: [light, dark], reason: 'badge text' });
    expect(r).toMatchObject({ ok: true, path: 'design/tokens/color.tokens.json', also: [{ path: 'design/tokens/themes/light.tokens.json' }, { path: 'design/tokens/themes/dark.tokens.json' }] });
    expect(readJson(root, 'design/tokens/themes/dark.tokens.json').color['on-badge'].$value).toBe('{color.ink.950}');
    expect(checkPaths(root)).toEqual([]);
  });

  it('writes nothing from a set when one change fails, and merges two changes to one file', () => {
    const root = fixtureCopy();
    const before = readFileSync(join(root, 'design/tokens/space.tokens.json'), 'utf8');
    const step = (n: string, px: number) => ({ kind: 'tokens' as const, name: 'space', content: { space: { [n]: { $value: { value: px, unit: 'px' } } } } });
    const bad = propose(root, { ...step('20', 80), also: [{ kind: 'component', name: 'badge', content: { ...badge, tokens: { 'root.bg': '{color.nope}' } } }], reason: 'x' });
    expect(bad.ok).toBe(false);
    expect(readFileSync(join(root, 'design/tokens/space.tokens.json'), 'utf8')).toBe(before);
    expect(existsSync(join(root, 'design/components/badge.contract.json'))).toBe(false);
    expect(propose(root, { ...step('20', 80), also: [step('24', 96)], reason: 'x' }).ok).toBe(true);
    expect(Object.keys(readJson(root, 'design/tokens/space.tokens.json').space)).toEqual(expect.arrayContaining(['20', '24']));
  });

  it('rejects invalid names', () => {
    const root = fixtureCopy();
    expect(propose(root, { kind: 'component', name: 'Bad Name', content: badge, reason: 'x' }).ok).toBe(false);
    expect(propose(root, { kind: 'tokens', name: '../x', content: {}, reason: 'x' }).ok).toBe(false);
  });
});

describe('bootstrap from nothing', () => {
  it('builds a design/ folder from proposals alone', async () => {
    const { mkdtempSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const root = mkdtempSync(join(tmpdir(), 'designhub-empty-'));
    expect(propose(root, { kind: 'manifest', name: 'x', content: { name: 'Acme', stack: 'react-css' }, reason: 'bootstrap' }).ok).toBe(true);
    const r = propose(root, {
      kind: 'tokens', name: 'color', reason: 'bootstrap palette',
      content: { color: { $type: 'color', ink: { $value: { colorSpace: 'oklch', components: [0.2, 0.02, 250] } }, paper: { $value: { colorSpace: 'oklch', components: [0.98, 0.01, 90] } }, text: { $value: '{color.ink}' }, page: { $value: '{color.paper}' } }, $extensions: { designhub: { pairs: [['color.text', 'color.page']] } } },
    });
    expect(r).toMatchObject({ ok: true, status: 'in_review' });
    const m = readJson(root, 'design/manifest.json');
    expect(m).toMatchObject({ name: 'Acme', stack: 'react-css', tokens: { color: 4 }, pending: 1 });
    expect(checkPaths(root)).toEqual([]);
  });
});
