import { describe, expect, it } from 'vitest';
import { connect, estimateTokens, FIXTURE, fixtureCopy } from './helpers.js';

/** Spec 4.3: token budgets per task, measured over tool inputs + outputs. */
const BUDGET = { orient: 200, button: 600, propose: 1200 };

type Call = { text: string; args: Record<string, unknown> };
const cost = (calls: Call[]) => calls.reduce((n, c) => n + estimateTokens(JSON.stringify(c.args)) + estimateTokens(c.text), 0);
const report: Record<string, number> = {};

describe('token budgets', () => {
  it('orient in a session', async () => {
    const { call } = await connect(FIXTURE);
    report.orient = cost([await call('design_manifest')]);
    expect(report.orient).toBeLessThanOrEqual(BUDGET.orient);
  });

  it('build a button using the system', async () => {
    const { call } = await connect(FIXTURE);
    const calls = [
      await call('design_manifest'),
      await call('design_component', { name: 'button', fields: ['anatomy', 'props', 'states', 'tokens', 'a11y', 'rules'] }),
      await call('design_icon', { name: 'arrow-right' }),
    ];
    report.button = cost(calls);
    expect(report.button).toBeLessThanOrEqual(BUDGET.button);
  });

  it('propose a new component', async () => {
    const { call } = await connect(fixtureCopy());
    const calls = [
      await call('design_manifest'),
      await call('design_find', { query: 'status surface' }),
      await call('design_component', { name: 'button', fields: ['tokens'] }),
      await call('design_propose', {
        kind: 'component', name: 'badge', reason: 'status label on ledger rows',
        content: {
          description: 'Short status label on a ledger row.',
          anatomy: ['root', 'label'], props: { tone: ['neutral', 'danger'] }, states: ['default'],
          tokens: { 'root.bg': '{color.surface.raised}', 'danger.label.fg': '{color.danger}', 'label.type': '{type.label.md}', 'root.radius': '{radius.control}', 'root.padding-x': '{space.inset.control}' },
          rules: ['Text only, no icons'],
        },
      }),
    ];
    expect(calls.at(-1)!.text).toContain('wrote');
    report.propose = cost(calls);
    expect(report.propose).toBeLessThanOrEqual(BUDGET.propose);
  });

  it('keeps the tool list cheap', async () => {
    const { client } = await connect(FIXTURE);
    const { tools } = await client.listTools();
    report.toolList = estimateTokens(JSON.stringify(tools));
    // 10 tools; design_screen adds about 140 tokens and replaces many reads for screens
    expect(report.toolList).toBeLessThanOrEqual(1700);
    console.log(`token budgets (est.): ${JSON.stringify(report)} limits ${JSON.stringify(BUDGET)}`);
  });
});
