import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const FIXTURE = resolve(import.meta.dirname, '../../../fixtures/sample');

/** Fresh writable copy of the sample fixture. */
export function fixtureCopy(): string {
  const dir = mkdtempSync(join(tmpdir(), 'designhub-'));
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}

export const readJson = (root: string, p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));
export const writeJson = (root: string, p: string, v: unknown) => writeFileSync(join(root, p), `${JSON.stringify(v, null, 2)}\n`);
