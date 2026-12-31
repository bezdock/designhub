import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildDesign } from './build.js';
import { GENERATOR_VERSION, PREVIEW_RE } from './manifest.js';
import { readDesignFiles, recordRev } from './fs.js';
import { parseDesign, parseIconMeta } from './load.js';
import { KEBAB_RE, type Meta } from './schema.js';
import { setIconMeta } from './svg.js';
import { validateDesign } from './validate.js';
import { hasErrors, type Violation } from './violation.js';

export const PROPOSE_KINDS = ['tokens', 'component', 'icon', 'flow', 'brand', 'manifest'] as const;
export type ProposeKind = (typeof PROPOSE_KINDS)[number];

export interface ProposeChange {
  kind: ProposeKind;
  /** tokens: file group ("color", "themes/dark"); others: kebab-case item name */
  name: string;
  /** JSON (object or string) for tokens/component/flow; SVG for icon; markdown for brand. Tokens merge into the file; null deletes. */
  content: unknown;
}

export interface ProposeInput extends ProposeChange {
  reason: string;
  status?: 'draft' | 'in_review';
  /** changes that only hold together with this one, such as a new color in each theme: checked and written as one set */
  also?: ProposeChange[];
}

export interface Proposed { path: string; status: string; unchanged?: boolean }

export interface ProposeResult extends Partial<Proposed> {
  ok: boolean;
  path: string;
  /** what happened to each change in `also`, in order */
  also?: Proposed[];
  violations: Violation[];
  rev?: string;
}

export function proposePath(kind: ProposeKind, name: string): string | undefined {
  switch (kind) {
    case 'tokens': return /^(themes\/)?[a-z0-9]+(-[a-z0-9]+)*$/.test(name) ? `design/tokens/${name}.tokens.json` : undefined;
    case 'brand': return 'design/brand.md';
    case 'manifest': return 'design/manifest.json';
    default: {
      if (!KEBAB_RE.test(name)) return undefined;
      const dir = { component: 'components', icon: 'icons', flow: 'flows' }[kind];
      const ext = { component: '.contract.json', icon: '.svg', flow: '.flow.json' }[kind];
      return `design/${dir}/${name}${ext}`;
    }
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const stable = (v: unknown): string => JSON.stringify(v, (_, x: unknown) => (isObj(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

function parseJson(content: unknown): Obj {
  const v = typeof content === 'string' ? JSON.parse(content) : content;
  if (!isObj(v)) throw new Error('content must be a JSON object');
  return v;
}

/** The fields of a $extensions.designhub block that describe the item itself, without its review status. */
function ownFields(dh: unknown): Obj {
  if (!isObj(dh)) return {};
  const { status: _s, by: _b, note: _n, replacedBy: _r, ...own } = dh;
  return own;
}

/** Strip designhub status from a JSON tree so we can compare content only. */
function withoutMeta(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutMeta);
  if (!isObj(v)) return v;
  const out: Obj = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === '$extensions' && isObj(x)) {
      const { designhub, ...rest } = x;
      const own = ownFields(designhub);
      const keep = Object.keys(own).length ? { designhub: own, ...rest } : rest;
      if (Object.keys(keep).length) out[k] = keep;
      continue;
    }
    out[k] = withoutMeta(x);
  }
  return out;
}

function findAgentApproval(v: unknown, path: string[] = []): string | undefined {
  if (!isObj(v)) return undefined;
  const dh = isObj(v.$extensions) ? (v.$extensions as Obj).designhub : undefined;
  if (isObj(dh) && (dh.status === 'approved' || dh.status === 'deprecated')) return path.join('.') || '(root)';
  for (const [k, x] of Object.entries(v)) {
    if (k.startsWith('$')) continue;
    const r = findAgentApproval(x, [...path, k]);
    if (r) return r;
  }
  return undefined;
}

/** Merge fields of a token, such as $description or $extensions.designhub.preset. `null` removes a field. */
function mergeFields(target: Obj, patch: Obj): Obj {
  const out = { ...target };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete out[k];
    else out[k] = isObj(v) && k !== '$value' ? mergeFields(isObj(out[k]) ? out[k] : {}, v) : v;
  }
  return out;
}

/**
 * Merge a token subtree into a file. Returns names of tokens added/changed and removed.
 * `null` deletes a token, a group or a token's field.
 */
function mergeTokens(target: Obj, patch: Obj, path: string[], changed: string[], removed: string[]) {
  for (const [k, v] of Object.entries(patch)) {
    if (k === '$extensions' && path.length === 0) continue; // file meta handled separately
    const p = [...path, k];
    if (v === null) {
      if (k in target) { removed.push(p.join('.')); delete target[k]; }
      continue;
    }
    if (isObj(v) && !('$value' in v) && isObj(target[k]) && !('$value' in (target[k] as Obj))) {
      mergeTokens(target[k] as Obj, v, p, changed, removed);
      continue;
    }
    if (k.startsWith('$')) { target[k] = v; continue; }
    const before = target[k];
    // only fields of an existing token: keep its value and the fields the patch does not name
    const fields = isObj(v) && isObj(before) && '$value' in before && Object.keys(v).every((x) => x.startsWith('$') && x !== '$value');
    const next = fields ? mergeFields(before as Obj, v as Obj) : isObj(v) && '$value' in v ? mergeFields({}, v) : v;
    if (stable(withoutMeta(before)) !== stable(withoutMeta(next))) {
      if (isObj(next) && '$value' in next) changed.push(p.join('.'));
      else collectTokens(next, p, changed);
      target[k] = next;
    }
  }
}
function collectTokens(v: unknown, path: string[], out: string[]) {
  if (!isObj(v)) return;
  if ('$value' in v) { out.push(path.join('.')); return; }
  for (const [k, x] of Object.entries(v)) if (!k.startsWith('$')) collectTokens(x, [...path, k], out);
}
function getNode(root: Obj, name: string): Obj | undefined {
  let n: unknown = root;
  for (const seg of name.split('.')) n = isObj(n) ? n[seg] : undefined;
  return isObj(n) ? n : undefined;
}

function cleanSvg(svg: string): string {
  return svg
    .replace(/<\?xml[^>]*\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(<svg\b[^>]*?)\s(?:width|height)="[^"]*"/g, '$1')
    .replace(/(<svg\b[^>]*?)\s(?:width|height)="[^"]*"/g, '$1')
    .replace(/>\s+</g, '><')
    .trim();
}

const key = (v: Violation) => `${v.path}|${v.rule}|${v.msg}`;

/** Why a change cannot be written, before any validation of the system. */
class Refused extends Error {
  constructor(message: string, readonly rule = 'propose') { super(message); }
}

/** The new text of a change's file, given its current text. Never sets approved. */
function draft({ kind, name, content }: ProposeChange, path: string, status: 'draft' | 'in_review', prev?: string): Proposed & { next?: string } {
  const meta: Meta = { status, by: 'agent' };
  if (kind === 'manifest') {
    const c = parseJson(content);
    const old: Obj = prev ? parseJson(prev) : {};
    const product = typeof c.name === 'string' && c.name.trim() ? c.name.trim() : old.name;
    const stack = typeof c.stack === 'string' && c.stack.trim() ? c.stack.trim() : old.stack;
    if (typeof product !== 'string' || typeof stack !== 'string') throw new Refused('manifest content needs {"name": "...", "stack": "..."}');
    if (c.target != null && c.target !== 'react-native') throw new Refused('target must be "react-native", or null for CSS');
    const { preview: oldPreview, target: oldTarget, ...rest } = old;
    const target = c.target === null ? undefined : (c.target ?? oldTarget);
    const preview = c.preview === null ? undefined : typeof c.preview === 'string' ? c.preview.trim() : oldPreview;
    if (preview !== undefined && (typeof preview !== 'string' || !PREVIEW_RE.test(preview))) throw new Refused('preview must be an https URL template using only {pr} {branch} {sha} {path}, e.g. https://pr-{pr}.example.pages.dev/{path}');
    return { path, status: 'n/a', next: `${JSON.stringify({ ...rest, v: 1, gen: GENERATOR_VERSION, name: product, stack, ...(target ? { target } : {}), ...(preview ? { preview } : {}) })}\n` };
  }
  if (kind === 'brand') {
    if (typeof content !== 'string') throw new Refused('brand content must be markdown');
    return { path, status: 'n/a', next: `${content.trimEnd()}\n` };
  }
  if (kind === 'icon') {
    if (typeof content !== 'string' || !content.includes('<svg')) throw new Refused('icon content must be an SVG string');
    const old = prev ? parseIconMeta(prev).meta : undefined;
    const tags = parseIconMeta(content).meta?.tags ?? old?.tags;
    const body = cleanSvg(content);
    const drawing = (svg: string) => svg.replace(/<metadata>[\s\S]*?<\/metadata>/, '');
    if (prev && drawing(cleanSvg(prev)) === drawing(body)) return { path, status: old?.designhub.status ?? 'unknown', unchanged: true };
    if (old?.designhub.note) meta.note = old.designhub.note;
    return { path, status, next: `${setIconMeta(body, { designhub: meta, ...(tags ? { tags } : {}) })}\n` };
  }
  if (kind === 'tokens') return draftTokens(parseJson(content), path, meta, prev);

  const obj = parseJson(content);
  // status is always set here; any $extensions.designhub in the content is ignored
  obj.name ??= name;
  if (prev) {
    const old = parseJson(prev);
    const dh = (old.$extensions as Obj | undefined)?.designhub as Obj | undefined;
    if (stable(withoutMeta(old)) === stable(withoutMeta({ ...obj, $schema: old.$schema }))) return { path, status: String(dh?.status ?? 'unknown'), unchanged: true };
    if (typeof dh?.note === 'string') meta.note = dh.note;
  }
  const { $extensions: _e, ...rest } = obj;
  return { path, status, next: `${JSON.stringify({ ...rest, $extensions: { designhub: meta } }, null, 2)}\n` };
}

function draftTokens(patch: Obj, path: string, meta: Meta, prev?: string): Proposed & { next?: string } {
  const { status } = meta;
  const bad = findAgentApproval(Object.fromEntries(Object.entries(patch).filter(([k]) => k !== '$extensions')));
  if (bad) throw new Refused(`${bad}: agents cannot set approved or deprecated`, 'status-agent-approved');
  const file: Obj = prev ? parseJson(prev) : {};
  const designhubOf = (o: Obj) => (isObj(o.$extensions) && isObj(o.$extensions.designhub) ? o.$extensions.designhub : undefined);
  const oldMeta = designhubOf(file);
  const changed: string[] = [];
  const removed: string[] = [];
  mergeTokens(file, patch, [], changed, removed);
  // `pairs` is the only setting an agent owns here: a list replaces it, null removes it
  const patchPairs = designhubOf(patch)?.pairs;
  const pairs = patchPairs === undefined ? oldMeta?.pairs : (patchPairs ?? undefined);
  const pairsChanged = stable(pairs) !== stable(oldMeta?.pairs);
  if (!changed.length && !removed.length && !pairsChanged) return { path, status: String(oldMeta?.status ?? 'unknown'), unchanged: true };
  const mark = (name: string, always: boolean) => {
    const node = getNode(file, name);
    const dh = node && designhubOf(node);
    if (node && (always || dh?.status)) node.$extensions = { ...(isObj(node.$extensions) ? node.$extensions : {}), designhub: { ...ownFields(dh), status, by: 'agent' } };
  };
  let statusOut: string = status;
  if (oldMeta?.status === 'approved' && !removed.length && !pairsChanged) {
    // per-token override: the file stays approved, only changed tokens go back to review
    for (const n of changed) mark(n, true);
    statusOut = `${status} (${changed.length} token${changed.length === 1 ? '' : 's'}; file stays approved)`;
  } else {
    file.$extensions = { ...(isObj(file.$extensions) ? file.$extensions : {}), designhub: { ...meta, ...(oldMeta?.note ? { note: oldMeta.note } : {}), ...(pairs ? { pairs } : {}) } };
    for (const n of changed) mark(n, false);
  }
  return { path, status: statusOut, next: `${JSON.stringify(file, null, 2)}\n` };
}

/**
 * Validate a proposal as draft or in_review, then write it and rebuild manifest + generated.
 * A set (`also`) is validated as a whole. Nothing is written when it introduces blocking errors.
 */
export function propose(root: string, input: ProposeInput): ProposeResult {
  const changes = [input, ...(input.also ?? [])];
  const first = proposePath(input.kind, input.name) ?? input.name;
  const fail = (path: string, msg: string, rule = 'propose'): ProposeResult => ({ ok: false, path: first, violations: [{ path, rule, severity: 'error', msg }] });
  const status = input.status ?? 'in_review';
  if ((status as string) === 'approved' || (status as string) === 'deprecated') return fail(first, 'agents cannot approve or deprecate; a human does that in the review app', 'status-agent-approved');
  if (!input.reason?.trim()) return fail(first, 'reason is required (one line, shown to the reviewer)');

  const files = readDesignFiles(root);
  const next = { ...files };
  const done: Proposed[] = [];
  for (const c of changes) {
    const path = proposePath(c.kind, c.name);
    if (!path) return fail(c.name, `invalid name "${c.name}" for ${c.kind}`);
    try {
      const { next: text, ...d } = draft(c, path, status, next[path]);
      if (text !== undefined) next[path] = text;
      done.push(d);
    } catch (e) {
      return e instanceof Refused ? fail(path, e.message, e.rule) : fail(path, `content: ${(e as Error).message}`);
    }
  }
  const [head, ...also] = done as [Proposed, ...Proposed[]];
  const result = { ...head, ...(also.length ? { also } : {}) };
  if (done.every((d) => d.unchanged)) return { ok: true, ...result, violations: [] };

  const validate = (f: Record<string, string>) => validateDesign(parseDesign(f, { root, exists: (p) => existsSync(join(root, p)) }), { drift: false });
  const before = new Set(validate(files).map(key));
  const after = validate(next);
  // manifest.json is rebuilt right after, so its own findings never block a proposal
  const introduced = after.filter((v) => !before.has(key(v)) && !v.rule.startsWith('manifest'));
  const paths = new Set(done.map((d) => d.path));
  const violations = [...introduced, ...after.filter((v) => paths.has(v.path) && before.has(key(v)))];
  if (hasErrors(introduced)) return { ok: false, ...result, violations };
  for (const p of paths) {
    if (next[p] === files[p]) continue;
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), next[p]!);
  }
  const { manifest } = buildDesign(root);
  recordRev(root, manifest.rev);
  return { ok: true, ...result, violations, rev: manifest.rev };
}
