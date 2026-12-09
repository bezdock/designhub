import { getEncoding } from 'js-tiktoken';
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../src/server.js';

export const FIXTURE = resolve(import.meta.dirname, '../../../fixtures/sample');

export function fixtureCopy(): string {
  const dir = mkdtempSync(join(tmpdir(), 'designhub-mcp-'));
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}

export async function connect(root: string) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([createServer(root).connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as { type: string; text: string }[]).map((c) => c.text).join('\n');
    return { text, isError: !!r.isError, args };
  };
  return { client, call };
}

/**
 * Conservative token estimate for tool I/O (~3 chars per token for dense identifier-heavy text).
 * Real tokenizers usually land lower, so budgets measured with this are upper bounds.
 */
const bpe = getEncoding('o200k_base');
/**
 * Token count for budget checks. Claude's tokenizer is not public, so this takes a real BPE count (o200k_base)
 * and a dense-text bound (3 chars per token, typical for terse key: value output), whichever is larger.
 */
export const estimateTokens = (s: string) => Math.max(bpe.encode(s).length, Math.ceil(s.length / 3));
