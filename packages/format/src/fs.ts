import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { hashString } from './manifest.js';
import { type Design, DESIGN_DIR, parseDesign } from './load.js';

/** Read every file under design/ into a repo-relative map. */
export function readDesignFiles(root: string): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (abs: string, rel: string) => {
    for (const f of readdirSync(abs).sort()) {
      const a = join(abs, f);
      const r = `${rel}/${f}`;
      if (statSync(a).isDirectory()) walk(a, r);
      else files[r] = readFileSync(a, 'utf8');
    }
  };
  const d = join(root, DESIGN_DIR);
  if (existsSync(d)) walk(d, DESIGN_DIR);
  return files;
}

export function loadDesign(root: string): Design {
  return parseDesign(readDesignFiles(root), { root, exists: (p) => existsSync(join(root, p)) });
}

/**
 * The design/ rev that DesignHub itself last produced for this checkout (session start or design_propose).
 * Hooks compare against it to catch design/ edits made around design_propose, for example from a shell.
 */
export const revStatePath = (root: string) => join(tmpdir(), `designhub-rev-${hashString(resolve(root), 12)}`);
export function recordRev(root: string, rev: string): void {
  try { writeFileSync(revStatePath(root), rev); } catch { /* best effort */ }
}
export function recordedRev(root: string): string | undefined {
  try { return readFileSync(revStatePath(root), 'utf8').trim() || undefined; } catch { return undefined; }
}
