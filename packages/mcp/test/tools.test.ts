import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { connect, FIXTURE, fixtureCopy } from './helpers.js';

let call: Awaited<ReturnType<typeof connect>>['call'];
let client: Awaited<ReturnType<typeof connect>>['client'];
beforeAll(async () => ({ call, client } = await connect(FIXTURE)));

const rev = () => JSON.parse(readFileSync(join(FIXTURE, 'design/manifest.json'), 'utf8')).rev as string;

describe('mcp tools', () => {
  it('lists exactly the 8 spec tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['design_check', 'design_component', 'design_find', 'design_flow', 'design_icon', 'design_manifest', 'design_propose', 'design_tokens']);
  });

  it('design_manifest returns the compact manifest', async () => {
    const r = await call('design_manifest');
    expect(r.text).toBe(readFileSync(join(FIXTURE, 'design/manifest.json'), 'utf8').trim());
  });

  it('design_tokens returns flat lines filtered by glob, theme and resolution', async () => {
    const r = await call('design_tokens', { group: 'color', path: 'color.text.*' });
    expect(r.text).toBe(`rev ${rev()} · color [light] 3\ncolor.text.default: {color.ink.950}\ncolor.text.muted: {color.ink.700}\ncolor.text.on-action: {color.ink.50}`);
    const d = await call('design_tokens', { group: 'color', theme: 'dark', path: 'color.text.default', resolved: true });
    expect(d.text.split('\n')[1]).toBe('color.text.default: oklch(98.5% 0.003 90)');
    const radius = await call('design_tokens', { group: 'radius' });
    expect(radius.text).toContain('radius.control: {radius.md}');
    const motion = await call('design_tokens', { group: 'motion', path: 'motion.duration.*' });
    expect(motion.text).toContain('motion.duration.fast: 120ms (in_review)');
  });

  it('design_tokens errors helpfully', async () => {
    const r = await call('design_tokens', { group: 'colour' });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/groups: .*color/);
    expect((await call('design_tokens', { group: 'color', theme: 'sepia' })).text).toMatch(/themes: light, dark/);
  });

  it('design_component renders a compact contract with the review note', async () => {
    const b = await call('design_component', { name: 'button', fields: ['states', 'a11y'] });
    expect(b.text).toBe(`rev ${rev()} · component button\nstates: default, hover, focus-visible, active, disabled, loading (async)\na11y: role=button minTarget=24 focusRing=color.focus`);
    const c = await call('design_component', { name: 'card' });
    expect(c.text).toContain('component card (draft)');
    expect(c.text).toContain('review note (reviews/2026-11-28-card.md):\nCard needs a border in dark mode');
    const resolved = await call('design_component', { name: 'button', fields: ['tokens'], resolve: true });
    expect(resolved.text).toContain(' label.type: type.label.md = 500 14px/1.2');
    const missing = await call('design_component', { name: 'buton' });
    expect(missing.isError).toBe(true);
    expect(missing.text).toMatch(/closest: button/);
  });

  it('design_icon returns ref, svg and jsx', async () => {
    expect((await call('design_icon', { name: 'check' })).text.split('\n')[1]).toBe('design/icons/check.svg');
    const svg = (await call('design_icon', { name: 'check', format: 'svg' })).text;
    expect(svg).not.toContain('metadata');
    const jsx = (await call('design_icon', { name: 'search', format: 'jsx' })).text;
    expect(jsx).toContain('icon search (in_review)');
    expect(jsx).toContain('export const SearchIcon = (props: React.SVGProps<SVGSVGElement>) => (<svg aria-hidden="true" focusable="false" {...props}');
    expect(jsx).toContain('strokeWidth="1.75"');
  });

  it('design_flow renders nodes and edges', async () => {
    const r = await call('design_flow', { name: 'onboarding' });
    expect(r.text).toContain(' welcome "Welcome" src/app/welcome/page.tsx [empty]');
    expect(r.text).toContain(' signup -> ledger on submit.success');
  });

  it('design_find searches across kinds', async () => {
    const r = await call('design_find', { query: 'primary' });
    expect(r.text).toContain('token color.action.primary = {color.moss.600} (approved) Primary action fill, one per view');
  });

  it('design_check validates design/ and UI files', async () => {
    expect((await call('design_check')).text).toBe(`rev ${rev()} · check design/\nok`);
    const card = await call('design_check', { paths: ['src/components/Card.tsx'] });
    expect(card.text).toContain('src/components/Card.tsx:5 hardcoded-color: #f4f4f5 -> var(--color-surface-raised)');
    expect(card.text).toMatch(/6 errors, 2 warnings$/);
  });
});

describe('design_propose', () => {
  it('writes, validates and bumps rev', async () => {
    const root = fixtureCopy();
    const { call: c } = await connect(root);
    const before = JSON.parse((await c('design_manifest')).text).rev;
    const r = await c('design_propose', {
      kind: 'component', name: 'badge', reason: 'row status',
      content: JSON.stringify({ anatomy: ['root', 'label'], states: ['default'], tokens: { 'root.bg': '{color.surface.raised}', 'label.type': '{type.label.md}' } }),
    });
    expect(r.isError).toBe(false);
    expect(r.text).toMatch(/^rev [0-9a-f]{7} · wrote design\/components\/badge\.contract\.json in_review\nok$/);
    const m = JSON.parse((await c('design_manifest')).text);
    expect(m.rev).not.toBe(before);
    expect(m.components.badge).toBe('in_review');
  });
  it('rejects bad proposals without writing', async () => {
    const root = fixtureCopy();
    const { call: c } = await connect(root);
    const r = await c('design_propose', { kind: 'component', name: 'badge', reason: 'x', content: { anatomy: ['root'], states: ['default'], tokens: { 'root.bg': '{color.ink.50}' } } });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('rejected design/components/badge.contract.json, nothing written');
    expect(r.text).toContain('contract-semantic');
  });
});
