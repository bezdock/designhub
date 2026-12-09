// Monorepos: a root designhub.json lists the folders that each hold a design/ system. Browser-safe.
import { z } from 'zod';

export const WORKSPACE_FILE = 'designhub.json';
const Dir = z.string().regex(/^(?:\.\/?|(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[\w.@-]+(?:\/[\w.@-]+)*\/?)$/, 'a relative folder, like apps/web, or . for the root');
export const Workspace = z.object({
  $schema: z.string().optional(),
  systems: z.array(Dir).min(1).max(50).describe('folders, relative to the repo root, that each contain a design/ folder'),
}).strict();
export type Workspace = z.infer<typeof Workspace>;

/** System folders from designhub.json text ('' is the repo root). Throws on an invalid file. */
export function parseWorkspace(text: string): string[] {
  const ws = Workspace.parse(JSON.parse(text));
  return [...new Set(ws.systems.map((d) => d.replace(/\/+$/, '').replace(/^\.$/, '')))];
}

/** The system a repo-relative path belongs to: the longest folder that contains it. */
export function systemFor(dirs: string[], path: string): string | undefined {
  let best: string | undefined;
  for (const d of dirs) if ((d === '' || path === d || path.startsWith(`${d}/`)) && (best === undefined || d.length > best.length)) best = d;
  return best;
}

export const inSystem = (dir: string, path: string) => (dir ? path.slice(dir.length + 1) : path);
export const fromSystem = (dir: string, path: string) => (dir ? `${dir}/${path}` : path);

/** A system's files, keyed as if its folder were the repo root (design/...). */
export function systemFiles(files: Record<string, string>, dir: string): Record<string, string> {
  if (!dir) return files;
  const out: Record<string, string> = {};
  for (const [p, v] of Object.entries(files)) if (p.startsWith(`${dir}/`)) out[inSystem(dir, p)] = v;
  return out;
}
