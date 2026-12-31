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
  /** vendored from the brand repo under design/brand/; reviewed there, read-only here */
  inherited?: boolean;
}
export interface ContractEntry { path: string; name: string; json: unknown; data?: Contract; inherited?: boolean }
export interface FlowEntry { path: string; name: string; json: unknown; data?: Flow }
export interface IconEntry { path: string; name: string; svg: string; meta?: IconMeta; inherited?: boolean }

/** design/brand.lock.json: which brand repo commit design/brand/ was copied from. */
export interface BrandLock { repo: string; ref: string; sha: string; path: string; hash: string }
export const BRAND_DIR = 'design/brand/';
export const BRAND_LOCK = 'design/brand.lock.json';

export interface Design {
  /** repo root (parent of design/); absolute on disk, '' in the browser */
  root: string;
  /** every file under design/, keyed by repo-relative path */
  files: Record<string, string>;
  /** does a repo-relative path exist (impl, screens)? */
  exists: (path: string) => boolean;
  manifestRaw?: Record<string, unknown>;
  brand?: string;
  /** the brand repo this project inherits from, when design/brand.lock.json exists */
  brandLock?: BrandLock;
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

const D = `${DESIGN_DIR}/`;

function readJson(text: string, path: string, problems: Violation[]): unknown {
  try {
    return JSON.parse(text);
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

/** Files directly inside a design/ subfolder with an extension, sorted. */
function inDir(files: Record<string, string>, dir: string, ext: string): string[] {
  const prefix = `${D}${dir}/`;
  return Object.keys(files)
    .filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/') && p.endsWith(ext))
    .sort();
}
const fileName = (p: string) => p.slice(p.lastIndexOf('/') + 1);

export interface ParseOptions { root?: string; exists?: (path: string) => boolean }

/**
 * Pure parser: works in Node and the browser.
 * `files` maps repo-relative paths (design/...) to contents.
 */
export function parseDesign(files: Record<string, string>, opts: ParseOptions = {}): Design {
  const problems: Violation[] = [];
  const design: Design = {
    root: opts.root ?? '', files, exists: opts.exists ?? ((p) => p in files),
    tokenFiles: [], themes: [], contracts: [], flows: [], icons: [], reviews: new Map(), problems,
  };
  if (!Object.keys(files).some((p) => p.startsWith(D))) {
    problems.push({ path: DESIGN_DIR, rule: 'missing', severity: 'error', msg: 'no design/ folder' });
    return design;
  }
  const mf = `${D}manifest.json`;
  if (files[mf] !== undefined) {
    const j = readJson(files[mf], mf, problems);
    if (j && typeof j === 'object') design.manifestRaw = j as Record<string, unknown>;
  }
  design.brand = files[`${D}brand.md`] ?? files[`${BRAND_DIR}brand.md`];
  if (files[BRAND_LOCK] !== undefined) {
    const j = readJson(files[BRAND_LOCK], BRAND_LOCK, problems) as Partial<BrandLock> | undefined;
    if (j && typeof j.repo === 'string' && typeof j.sha === 'string' && typeof j.hash === 'string') {
      design.brandLock = { repo: j.repo, ref: String(j.ref ?? 'main'), sha: j.sha, path: String(j.path ?? 'design'), hash: j.hash };
    } else if (j) problems.push({ path: BRAND_LOCK, rule: 'schema', severity: 'error', msg: 'needs repo, ref, sha, path and hash', fix: 'designhub brand pull' });
  }

  const addTokenFile = (path: string, group: string, theme?: string, inherited = false) => {
    const json = readJson(files[path]!, path, problems);
    if (!json || typeof json !== 'object' || Array.isArray(json)) return;
    const entry: TokenFileEntry = { path, group, json: json as Record<string, unknown> };
    if (theme) entry.theme = theme;
    if (inherited) entry.inherited = true;
    const ext = (json as { $extensions?: { designhub?: unknown } }).$extensions?.designhub;
    const r = FileMeta.safeParse(ext);
    if (r.success) entry.meta = r.data;
    else if (ext === undefined) problems.push({ path, rule: 'status', severity: 'error', msg: 'missing $extensions.designhub', fix: 'add {"status":"draft","by":"agent"}' });
    else problems.push({ path, rule: 'status', severity: 'error', msg: `invalid $extensions.designhub: ${r.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}` });
    design.tokenFiles.push(entry);
  };
  // the brand's tokens load first; a local token with the same name overrides it
  for (const p of inDir(files, 'brand/tokens', '.tokens.json')) addTokenFile(p, `brand/${fileName(p).replace('.tokens.json', '')}`, undefined, true);
  for (const p of inDir(files, 'brand/tokens/themes', '.tokens.json')) {
    const t = fileName(p).replace('.tokens.json', '');
    design.themes.push(t);
    addTokenFile(p, `brand/themes/${t}`, t, true);
  }
  for (const p of inDir(files, 'tokens', '.tokens.json')) addTokenFile(p, fileName(p).replace('.tokens.json', ''));
  for (const p of inDir(files, 'tokens/themes', '.tokens.json')) {
    const t = fileName(p).replace('.tokens.json', '');
    if (!design.themes.includes(t)) design.themes.push(t);
    addTokenFile(p, `themes/${t}`, t);
  }
  design.themes = themeOrder(design.themes);

  const localContracts = new Set(inDir(files, 'components', '.contract.json').map((p) => fileName(p)));
  const brandContracts = inDir(files, 'brand/components', '.contract.json').filter((p) => !localContracts.has(fileName(p)));
  for (const path of [...brandContracts, ...inDir(files, 'components', '.contract.json')]) {
    const json = readJson(files[path]!, path, problems);
    const entry: ContractEntry = { path, name: fileName(path).replace('.contract.json', ''), json, ...(path.startsWith(BRAND_DIR) ? { inherited: true } : {}) };
    if (json !== undefined) {
      const r = Contract.safeParse(json);
      if (r.success) entry.data = r.data;
      else zodProblems(path, r.error, problems);
    }
    design.contracts.push(entry);
  }
  for (const path of inDir(files, 'flows', '.flow.json')) {
    const json = readJson(files[path]!, path, problems);
    const entry: FlowEntry = { path, name: fileName(path).replace('.flow.json', ''), json };
    if (json !== undefined) {
      const r = Flow.safeParse(json);
      if (r.success) entry.data = r.data;
      else zodProblems(path, r.error, problems);
    }
    design.flows.push(entry);
  }
  const localIcons = new Set(inDir(files, 'icons', '.svg').map((p) => fileName(p)));
  for (const path of [...inDir(files, 'brand/icons', '.svg').filter((p) => !localIcons.has(fileName(p))), ...inDir(files, 'icons', '.svg')]) {
    const svg = files[path]!;
    const entry: IconEntry = { path, name: fileName(path).replace('.svg', ''), svg, ...(path.startsWith(BRAND_DIR) ? { inherited: true } : {}) };
    const { meta } = parseIconMeta(svg);
    if (meta) entry.meta = meta;
    design.icons.push(entry);
  }
  for (const path of inDir(files, 'reviews', '.md')) design.reviews.set(path.slice(D.length), files[path]!);
  return design;
}

/** Every reviewable item with its status, for counts and listings. */
export interface Item { kind: 'tokens' | 'token' | 'component' | 'flow' | 'icon'; name: string; path: string; meta: Meta }

export function items(design: Design): Item[] {
  const out: Item[] = [];
  for (const f of design.tokenFiles) {
    if (f.meta && !f.inherited) out.push({ kind: 'tokens', name: f.group, path: f.path, meta: f.meta });
  }
  for (const c of design.contracts) if (c.data && !c.inherited) out.push({ kind: 'component', name: c.name, path: c.path, meta: c.data.$extensions.designhub });
  for (const f of design.flows) if (f.data) out.push({ kind: 'flow', name: f.name, path: f.path, meta: f.data.$extensions.designhub });
  for (const i of design.icons) if (i.meta && !i.inherited) out.push({ kind: 'icon', name: i.name, path: i.path, meta: i.meta.designhub });
  return out;
}
