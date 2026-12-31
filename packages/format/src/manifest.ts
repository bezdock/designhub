import { type Design, items } from './load.js';
import { isReactNative } from './react-native.js';
import type { Manifest, Status } from './schema.js';
import { flattenFile } from './tokens.js';

export const COMPONENTS_COLLAPSE_AT = 25;
/**
 * Version of everything DesignHub writes for a repo: manifest.json and generated/. Bump it whenever their output
 * changes for the same input (a golden test enforces this). The review app refuses to write into a repo whose
 * manifest names another version, so a hosted app and a pinned CI action never disagree about outputs.
 */
export const GENERATOR_VERSION = 1;

/** cyrb53-style 64-bit string hash, pure JS so Node and the browser agree. */
export function hashString(str: string, n = 7): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')).slice(0, n);
}
const hash = (s: string, n: number) => hashString(s, n);

/** Content hash of everything under design/ except manifest.json and generated/. Changes iff the system changes. */
export function designRev(design: Design): string {
  const parts = Object.keys(design.files)
    .filter((p) => p !== 'design/manifest.json' && !p.startsWith('design/generated/'))
    .sort()
    .map((p) => `${p}\0${design.files[p]}`);
  return hash(parts.join('\0'), 7);
}

export function buildManifest(design: Design, rev = designRev(design)): Manifest {
  const raw = design.manifestRaw ?? {};
  const counts: Record<string, Set<string>> = {};
  const nsToGroup = new Map<string, string>();
  let tokenOverridesPending = 0;
  const all = design.tokenFiles.map((f) => ({ f, tokens: flattenFile(f) }));
  // inherited brand tokens count as one group; a local token of the same name is counted under its own group
  for (const { f, tokens } of all) {
    if (f.theme) continue;
    const g = f.inherited ? 'brand' : f.group;
    counts[g] ??= new Set();
    for (const t of tokens) {
      counts[g]!.add(t.name);
      if (!f.inherited || !nsToGroup.has(t.name.split('.')[0]!)) nsToGroup.set(t.name.split('.')[0]!, g);
    }
  }
  for (const { f, tokens } of all) {
    for (const t of tokens) {
      if (t.override?.status === 'in_review' && !f.inherited) tokenOverridesPending++;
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
  // screens, comments and questions are plain text files; the Rust core parses them fully, this only counts
  const screens: Partial<Record<Status, number>> = {};
  let comments = 0;
  let questions = 0;
  for (const [p, src] of Object.entries(design.files)) {
    if (/^design\/(screens|patterns)\/[^/]+\.screen$/.test(p)) {
      const st = (/^[ \t]+status[ \t]+(draft|in_review|approved|deprecated)\b/m.exec(src)?.[1] ?? 'draft') as Status;
      screens[st] = (screens[st] ?? 0) + 1;
    } else if (/^design\/comments\/[^/]+\.md$/.test(p) && /^status:[ \t]*open[ \t]*$/m.test(src)) comments++;
    else if (/^design\/questions\/[^/]+\.md$/.test(p) && /^status:[ \t]*open[ \t]*$/m.test(src)) questions++;
  }
  const m: Manifest = {
    v: 1,
    gen: GENERATOR_VERSION,
    name: typeof raw.name === 'string' ? raw.name : design.root.split(/[\\/]/).filter(Boolean).pop() ?? 'design',
    stack: typeof raw.stack === 'string' ? raw.stack : 'unknown',
    ...(isReactNative(design) ? { target: 'react-native' as const } : {}),
    ...(design.brandLock ? { brand: `${design.brandLock.repo}@${design.brandLock.sha.slice(0, 7)}` } : {}),
    ...(typeof raw.preview === 'string' && PREVIEW_RE.test(raw.preview) ? { preview: raw.preview } : {}),
    themes: design.themes,
    tokens,
    components,
    icons: design.icons.length,
    flows: design.flows.map((f) => f.name),
    pending,
    ...(rejected ? { rejected } : {}),
    ...(Object.keys(screens).length ? { screens: Object.fromEntries(Object.entries(screens).sort()) as Partial<Record<Status, number>> } : {}),
    ...(comments ? { comments } : {}),
    ...(questions ? { questions } : {}),
    rev,
  };
  return m;
}

/** Stable compact serialization (key order fixed by buildManifest). */
export const manifestJson = (m: Manifest) =>
  JSON.stringify({ v: m.v, ...(m.gen !== undefined ? { gen: m.gen } : {}), name: m.name, stack: m.stack, ...(m.target ? { target: m.target } : {}), ...(m.brand ? { brand: m.brand } : {}), ...(m.preview ? { preview: m.preview } : {}), themes: m.themes, tokens: m.tokens, components: m.components, icons: m.icons, flows: m.flows, pending: m.pending, ...(m.rejected ? { rejected: m.rejected } : {}), ...(m.screens ? { screens: m.screens } : {}), ...(m.comments ? { comments: m.comments } : {}), ...(m.questions ? { questions: m.questions } : {}), rev: m.rev });

/** A preview deployment URL template: https, placeholders {pr} {branch} {sha} {path} only. */
export const PREVIEW_RE = /^https:\/\/[^\s"'<>{}]*(?:\{(?:pr|branch|sha|path)\}[^\s"'<>{}]*)*$/;

/**
 * Fill a preview template for a PR or branch. Undefined when the template needs something the target lacks
 * (a {pr} on a branch) or the result is not https.
 */
export function previewUrl(template: string | undefined, t: { pr?: number; branch?: string; sha?: string }, path = '/'): string | undefined {
  if (!template || !PREVIEW_RE.test(template)) return undefined;
  const slug = (t.branch ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const vals: Record<string, string | undefined> = { pr: t.pr ? String(t.pr) : undefined, branch: slug || undefined, sha: t.sha, path: path.replace(/^\//, '') };
  let missing = false;
  const url = template.replace(/\{(pr|branch|sha|path)\}/g, (_, k: string) => { const v = vals[k]; if (v === undefined) missing = true; return v ?? ''; });
  if (missing) return undefined;
  const full = template.includes('{path}') ? url : `${url.replace(/\/$/, '')}/${vals.path}`;
  try { return new URL(full).protocol === 'https:' ? full : undefined; } catch { return undefined; }
}
