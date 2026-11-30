import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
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
