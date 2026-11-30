import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fixtureCopy } from './helpers.js';

const BIN = resolve(import.meta.dirname, '../dist/index.js');

describe('e2e: built stdio server', () => {
  const root = fixtureCopy();
  const client = new Client({ name: 'e2e', version: '0' });
  beforeAll(async () => {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [BIN], env: { ...process.env, DESIGNHUB_ROOT: root } as Record<string, string>, stderr: 'pipe' }));
  });
  afterAll(() => client.close());

  const text = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return (r.content as { text: string }[])[0]!.text;
  };

  it('orients, proposes, rejects and re-proposes per the review note', async () => {
    const m = JSON.parse(await text('design_manifest'));
    expect(m.name).toBe('Ledgerline');
    expect(m.rejected).toBe(1);

    // agent reads the rejected card + note, fixes it, proposes again
    const card = await text('design_component', { name: 'card' });
    expect(card).toContain('Add root.border with color.border.default');
    const contract = JSON.parse(readFileSync(join(root, 'design/components/card.contract.json'), 'utf8'));
    contract.tokens['root.border'] = '{color.border.default}';
    const out = await text('design_propose', { kind: 'component', name: 'card', content: JSON.stringify(contract), reason: 'border per review note' });
    expect(out).toMatch(/wrote design\/components\/card\.contract\.json in_review/);

    const after = JSON.parse(await text('design_manifest'));
    expect(after.components.card).toBe('in_review');
    expect(after.rejected).toBeUndefined();
    expect(after.pending).toBe(m.pending + 1);
    expect(await text('design_check')).toMatch(/\nok$/);
    // generated outputs were rebuilt
    expect(readFileSync(join(root, 'design/manifest.json'), 'utf8').trim()).toBe(JSON.stringify(after));
  });
});
