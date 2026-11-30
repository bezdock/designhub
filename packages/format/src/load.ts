import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import { Contract, FileMeta, Flow, IconMeta, type Meta } from './schema.js';
import type { Violation } from './violation.js';

export interface TokenFileEntry {
  /** repo-relative posix path, e.g. design/tokens/color.tokens.json */
  path: string;
  /** "color" for tokens/color.tokens.json, "themes/dark" for theme files */
  group: string;
  theme?: string;
  json: Record<string, unknown>;
  meta?: FileMeta;
}
export interface ContractEntry { path: string; name: string; json: unknown; data?: Contract }
export interface FlowEntry { path: string; name: string; json: unknown; data?: Flow }
export interface IconEntry { path: string; name: string; svg: string; meta?: IconMeta }

export interface Design {
  /** absolute repo root (parent of design/) */
  root: string;
  manifestRaw?: Record<string, unknown>;
  brand?: string;
  tokenFiles: TokenFileEntry[];
  themes: string[];
  contracts: ContractEntry[];
  flows: FlowEntry[];
  icons: IconEntry[];
  /** design-relative path -> markdown */
  reviews: Map<string, string>;
  /** parse/schema problems found while loading */
  problems: Violation[];
}

export const DESIGN_DIR = 'design';

const rel = (root: string, abs: string) => relative(root, abs).split(sep).join(posix.sep);
const list = (dir: string, ext: string) =>
  existsSync(dir) && statSync(dir).isDirectory()
    ? readdirSync(dir).filter((f) => f.endsWith(ext)).sort()
    : [];

function readJson(abs: string, path: string, problems: Violation[]): unknown {
  try {
    return JSON.parse(readFileSync(abs, 'utf8'));
  } catch (e) {
    problems.push({ path, rule: 'json', severity: 'error', msg: (e as Error).message.split('\n')[0]! });
    return undefined;
  }
}

function zodProblems(path: string, err: { issues: { path: PropertyKey[]; message: string }[] }, problems: Violation[]) {
  for (const i of err.issues.slice(0, 5)) {
    problems.push({ path, rule: 'schema', severity: 'error', msg: `${i.path.join('.') || '(root)'}: ${i.message}` });
  }
}

export const METADATA_RE = /<metadata>([\s\S]*?)<\/metadata>/;

export function parseIconMeta(svg: string): { meta?: IconMeta; error?: string } {
  const m = METADATA_RE.exec(svg);
  if (!m) return { error: 'missing <metadata> with designhub status' };
  try {
    const r = IconMeta.safeParse(JSON.parse(m[1]!.trim()));
    return r.success ? { meta: r.data } : { error: r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
  } catch {
    return { error: '<metadata> is not valid JSON' };
  }
}

export function themeOrder(themes: string[]): string[] {
  return [...themes].sort((a, b) => (a === 'light' ? -1 : b === 'light' ? 1 : a.localeCompare(b)));
}

export function loadDesign(root: string): Design {
  const d = join(root, DESIGN_DIR);
  const problems: Violation[] = [];
  const design: Design = {
    root, tokenFiles: [], themes: [], contracts: [], flows: [], icons: [], reviews: new Map(), problems,
  };
  if (!existsSync(d)) {
    problems.push({ path: DESIGN_DIR, rule: 'missing', severity: 'error', msg: 'no design/ folder' });
    return design;
  }
  const mf = join(d, 'manifest.json');
  if (existsSync(mf)) {
    const j = readJson(mf, rel(root, mf), problems);
    if (j && typeof j === 'object') design.manifestRaw = j as Record<string, unknown>;
  }
  const brand = join(d, 'brand.md');
  if (existsSync(brand)) design.brand = readFileSync(brand, 'utf8');

  const addTokenFile = (abs: string, group: string, theme?: string) => {
    const path = rel(root, abs);
    const json = readJson(abs, path, problems);
    if (!json || typeof json !== 'object' || Array.isArray(json)) return;
    const entry: TokenFileEntry = { path, group, json: json as Record<string, unknown> };
    if (theme) entry.theme = theme;
    const ext = (json as { $extensions?: { designhub?: unknown } }).$extensions?.designhub;
    const r = FileMeta.safeParse(ext);
    if (r.success) entry.meta = r.data;
    else problems.push({ path, rule: 'status', severity: 'error', msg: 'missing or invalid $extensions.designhub', fix: 'add {"status":"draft","by":"agent"}' });
    design.tokenFiles.push(entry);
  };
  const td = join(d, 'tokens');
  for (const f of list(td, '.tokens.json')) addTokenFile(join(td, f), f.replace('.tokens.json', ''));
  const thd = join(td, 'themes');
  for (const f of list(thd, '.tokens.json')) {
    const t = f.replace('.tokens.json', '');
    design.themes.push(t);
    addTokenFile(join(thd, f), `themes/${t}`, t);
  }
  design.themes = themeOrder(design.themes);

  const cd = join(d, 'components');
  for (const f of list(cd, '.contract.json')) {
    const abs = join(cd, f);
    const path = rel(root, abs);
    const name = f.replace('.contract.json', '');
    const json = readJson(abs, path, problems);
    const entry: ContractEntry = { path, name, json };
    if (json !== undefined) {
      const r = Contract.safeParse(json);
      if (r.success) entry.data = r.data;
      else zodProblems(path, r.error, problems);
    }
    design.contracts.push(entry);
  }

  const fd = join(d, 'flows');
  for (const f of list(fd, '.flow.json')) {
    const abs = join(fd, f);
    const path = rel(root, abs);
    const json = readJson(abs, path, problems);
    const entry: FlowEntry = { path, name: f.replace('.flow.json', ''), json };
    if (json !== undefined) {
      const r = Flow.safeParse(json);
      if (r.success) entry.data = r.data;
      else zodProblems(path, r.error, problems);
    }
    design.flows.push(entry);
  }

  const id = join(d, 'icons');
  for (const f of list(id, '.svg')) {
    const abs = join(id, f);
    const svg = readFileSync(abs, 'utf8');
    const entry: IconEntry = { path: rel(root, abs), name: f.replace('.svg', ''), svg };
    const { meta } = parseIconMeta(svg);
    if (meta) entry.meta = meta;
    design.icons.push(entry);
  }

  const rd = join(d, 'reviews');
  for (const f of list(rd, '.md')) design.reviews.set(`reviews/${f}`, readFileSync(join(rd, f), 'utf8'));
  return design;
}

/** Every reviewable item with its status, for counts and listings. */
export interface Item { kind: 'tokens' | 'token' | 'component' | 'flow' | 'icon'; name: string; path: string; meta: Meta }

export function items(design: Design): Item[] {
  const out: Item[] = [];
  for (const f of design.tokenFiles) {
    if (f.meta) out.push({ kind: 'tokens', name: f.group, path: f.path, meta: f.meta });
  }
  for (const c of design.contracts) if (c.data) out.push({ kind: 'component', name: c.name, path: c.path, meta: c.data.$extensions.designhub });
  for (const f of design.flows) if (f.data) out.push({ kind: 'flow', name: f.name, path: f.path, meta: f.data.$extensions.designhub });
  for (const i of design.icons) if (i.meta) out.push({ kind: 'icon', name: i.name, path: i.path, meta: i.meta.designhub });
  return out;
}
