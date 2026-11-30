import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { DESIGN_DIR, type Design, items } from './load.js';
import type { Manifest, Status } from './schema.js';
import { flattenFile } from './tokens.js';

export const COMPONENTS_COLLAPSE_AT = 25;

const hash = (s: string, n: number) => createHash('sha256').update(s).digest('hex').slice(0, n);

/** Content hash of everything under design/ except manifest.json and generated/. Changes iff the system changes. */
export function designRev(root: string): string {
  const dir = join(root, DESIGN_DIR);
  const h = createHash('sha256');
  const walk = (d: string, rel: string) => {
    for (const f of readdirSync(d).sort()) {
      const abs = join(d, f);
      const r = rel ? `${rel}/${f}` : f;
      if (r === 'manifest.json' || r === 'generated') continue;
      if (statSync(abs).isDirectory()) walk(abs, r);
      else h.update(`${r}\0`).update(readFileSync(abs)).update('\0');
    }
  };
  if (existsSync(dir)) walk(dir, '');
  return h.digest('hex').slice(0, 7);
}

export function buildManifest(design: Design, rev = designRev(design.root)): Manifest {
  const raw = design.manifestRaw ?? {};
  const counts: Record<string, Set<string>> = {};
  const nsToGroup = new Map<string, string>();
  let tokenOverridesPending = 0;
  const all = design.tokenFiles.map((f) => ({ f, tokens: flattenFile(f) }));
  for (const { f, tokens } of all) {
    if (f.theme) continue;
    counts[f.group] ??= new Set();
    for (const t of tokens) {
      counts[f.group]!.add(t.name);
      nsToGroup.set(t.name.split('.')[0]!, f.group);
    }
  }
  for (const { f, tokens } of all) {
    for (const t of tokens) {
      if (t.override?.status === 'in_review') tokenOverridesPending++;
      if (!f.theme) continue;
      const ns = t.name.split('.')[0]!;
      const g = nsToGroup.get(ns) ?? ns;
      (counts[g] ??= new Set()).add(t.name);
    }
  }
  const tokens: Record<string, number | string> = {};
  for (const g of Object.keys(counts).sort()) tokens[g] = counts[g]!.size;
  tokens.hash = hash(design.tokenFiles.map((f) => f.path + JSON.stringify(f.json)).sort().join('\n'), 4);

  const comps = design.contracts.filter((c) => c.data).map((c) => [c.name, c.data!.$extensions.designhub.status] as const);
  let components: Record<string, Status | number>;
  if (comps.length > COMPONENTS_COLLAPSE_AT) {
    components = {};
    for (const [, s] of comps) components[s] = ((components[s] as number | undefined) ?? 0) + 1;
  } else components = Object.fromEntries(comps);

  const its = items(design);
  const pending = its.filter((i) => i.meta.status === 'in_review').length + tokenOverridesPending;
  const rejected = its.filter((i) => i.meta.status === 'draft' && i.meta.note).length;
  const m: Manifest = {
    v: 1,
    name: typeof raw.name === 'string' ? raw.name : basename(design.root),
    stack: typeof raw.stack === 'string' ? raw.stack : 'unknown',
    themes: design.themes,
    tokens,
    components,
    icons: design.icons.length,
    flows: design.flows.map((f) => f.name),
    pending,
    ...(rejected ? { rejected } : {}),
    rev,
  };
  return m;
}

/** Stable compact serialization (key order fixed by buildManifest). */
export const manifestJson = (m: Manifest) =>
  JSON.stringify({ v: m.v, name: m.name, stack: m.stack, themes: m.themes, tokens: m.tokens, components: m.components, icons: m.icons, flows: m.flows, pending: m.pending, ...(m.rejected ? { rejected: m.rejected } : {}), rev: m.rev });
