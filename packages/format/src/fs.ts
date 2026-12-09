import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { hashString } from './manifest.js';
import { type Design, DESIGN_DIR, parseDesign } from './load.js';
import { parseWorkspace, WORKSPACE_FILE } from './workspace.js';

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

/**
 * Design systems under a repo root, as folders relative to it ('' = the root itself). designhub.json lists them in a
 * monorepo; otherwise a root with design/ is the one system. Folders without design/manifest.json are skipped.
 */
export function loadWorkspace(root: string): string[] {
  const f = join(root, WORKSPACE_FILE);
  if (existsSync(f)) return parseWorkspace(readFileSync(f, 'utf8')).filter((d) => existsSync(join(root, d, DESIGN_DIR, 'manifest.json')));
  return existsSync(join(root, DESIGN_DIR)) ? [''] : [];
}
