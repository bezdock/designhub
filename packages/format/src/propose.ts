import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildDesign } from './build.js';
import { GENERATOR_VERSION, PREVIEW_RE } from './manifest.js';
import { loadDesign, recordRev } from './fs.js';
import { parseIconMeta } from './load.js';
import { KEBAB_RE, type Meta } from './schema.js';
import { setIconMeta } from './svg.js';
import { validateDesign } from './validate.js';
import { hasErrors, type Violation } from './violation.js';

export const PROPOSE_KINDS = ['tokens', 'component', 'icon', 'flow', 'brand', 'manifest'] as const;
export type ProposeKind = (typeof PROPOSE_KINDS)[number];

export interface ProposeInput {
  kind: ProposeKind;
  /** tokens: file group ("color", "themes/dark"); others: kebab-case item name */
  name: string;
  /** JSON (object or string) for tokens/component/flow; SVG for icon; markdown for brand. Tokens merge into the file; null deletes. */
  content: unknown;
  reason: string;
  status?: 'draft' | 'in_review';
}

export interface ProposeResult {
  ok: boolean;
  path: string;
  status?: string;
  unchanged?: boolean;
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

/** Strip designhub status from a JSON tree so we can compare content only. */
function withoutMeta(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutMeta);
  if (!isObj(v)) return v;
  const out: Obj = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === '$extensions' && isObj(x)) {
      const { designhub, ...rest } = x as Obj;
      const keep = isObj(designhub) && 'pairs' in designhub ? { designhub: { pairs: designhub.pairs }, ...rest } : rest;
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

/**
 * Merge a token subtree into a file. Returns names of tokens added/changed and removed.
 * `null` deletes a token or group.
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
    if (stable(withoutMeta(before)) !== stable(withoutMeta(v))) {
      if (isObj(v) && '$value' in v) changed.push(p.join('.'));
      else collectTokens(v, p, changed);
      target[k] = v;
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

/**
 * Write a proposal as draft or in_review, validate, rebuild manifest + generated.
 * Never sets approved. Reverts the write if it introduces blocking errors.
 */
export function propose(root: string, input: ProposeInput): ProposeResult {
  const path = proposePath(input.kind, input.name);
  const fail = (msg: string, rule = 'propose'): ProposeResult => ({ ok: false, path: path ?? input.name, violations: [{ path: path ?? input.name, rule, severity: 'error', msg }] });
  if (!path) return fail(`invalid name "${input.name}" for ${input.kind}`);
  const status = input.status ?? 'in_review';
  if ((status as string) === 'approved' || (status as string) === 'deprecated') return fail('agents cannot approve or deprecate; a human does that in the review app', 'status-agent-approved');
  if (!input.reason?.trim()) return fail('reason is required (one line, shown to the reviewer)');

  const abs = join(root, path);
  const prev = existsSync(abs) ? readFileSync(abs, 'utf8') : undefined;
  const meta: Meta = { status, by: 'agent' };
  let next: string;
  let statusOut: string = status;

  try {
    if (input.kind === 'manifest') {
      const c = parseJson(input.content);
      const old: Obj = prev ? parseJson(prev) : {};
      const name = typeof c.name === 'string' && c.name.trim() ? c.name.trim() : old.name;
      const stack = typeof c.stack === 'string' && c.stack.trim() ? c.stack.trim() : old.stack;
      if (typeof name !== 'string' || typeof stack !== 'string') return fail('manifest content needs {"name": "...", "stack": "..."}');
      const { preview: oldPreview, ...rest } = old;
      const preview = c.preview === null ? undefined : typeof c.preview === 'string' ? c.preview.trim() : oldPreview;
      if (preview !== undefined && (typeof preview !== 'string' || !PREVIEW_RE.test(preview))) return fail('preview must be an https URL template using only {pr} {branch} {sha} {path}, e.g. https://pr-{pr}.example.pages.dev/{path}');
      next = `${JSON.stringify({ ...rest, v: 1, gen: GENERATOR_VERSION, name, stack, ...(preview ? { preview } : {}) })}\n`;
      statusOut = 'n/a';
    } else if (input.kind === 'brand') {
      if (typeof input.content !== 'string') return fail('brand content must be markdown');
      next = input.content.trimEnd() + '\n';
      statusOut = 'n/a';
    } else if (input.kind === 'icon') {
      if (typeof input.content !== 'string' || !input.content.includes('<svg')) return fail('icon content must be an SVG string');
      const old = prev ? parseIconMeta(prev).meta : undefined;
      const given = parseIconMeta(input.content).meta;
      const tags = given?.tags ?? old?.tags;
      const body = cleanSvg(input.content);
      if (prev && cleanSvg(prev).replace(/<metadata>[\s\S]*?<\/metadata>/, '') === body.replace(/<metadata>[\s\S]*?<\/metadata>/, '')) {
        return { ok: true, path, unchanged: true, violations: [], status: old?.designhub.status ?? 'unknown' };
      }
      if (old?.designhub.note) meta.note = old.designhub.note;
      next = setIconMeta(body, { designhub: meta, ...(tags ? { tags } : {}) }) + '\n';
    } else if (input.kind === 'tokens') {
      const patch = parseJson(input.content);
      const bad = findAgentApproval(Object.fromEntries(Object.entries(patch).filter(([k]) => k !== '$extensions')));
      if (bad) return fail(`${bad}: agents cannot set approved or deprecated`, 'status-agent-approved');
      const file: Obj = prev ? parseJson(prev) : {};
      const oldMeta = isObj(file.$extensions) && isObj((file.$extensions as Obj).designhub) ? ((file.$extensions as Obj).designhub as Obj) : undefined;
      const changed: string[] = [];
      const removed: string[] = [];
      mergeTokens(file, patch, [], changed, removed);
      const patchPairs = isObj(patch.$extensions) && isObj((patch.$extensions as Obj).designhub) ? ((patch.$extensions as Obj).designhub as Obj).pairs : undefined;
      const pairsChanged = patchPairs !== undefined && stable(patchPairs) !== stable(oldMeta?.pairs);
      if (!changed.length && !removed.length && !pairsChanged) {
        return { ok: true, path, unchanged: true, violations: [], status: String(oldMeta?.status ?? 'unknown') };
      }
      const pairs = patchPairs ?? oldMeta?.pairs;
      if (oldMeta?.status === 'approved' && !removed.length && !pairsChanged) {
        // per-token override: the file stays approved, only changed tokens go back to review
        for (const n of changed) {
          const node = getNode(file, n);
          if (node) node.$extensions = { ...(isObj(node.$extensions) ? node.$extensions : {}), designhub: { status, by: 'agent' } };
        }
        statusOut = `${status} (${changed.length} token${changed.length === 1 ? '' : 's'}; file stays approved)`;
      } else {
        const fm: Obj = { ...meta, ...(oldMeta?.note ? { note: oldMeta.note } : {}), ...(pairs ? { pairs } : {}) };
        file.$extensions = { ...(isObj(file.$extensions) ? file.$extensions : {}), designhub: fm };
        for (const n of changed) {
          const node = getNode(file, n);
          const dh = node && isObj(node.$extensions) ? (node.$extensions as Obj).designhub : undefined;
          if (node && isObj(dh)) node.$extensions = { ...(node.$extensions as Obj), designhub: { ...dh, status, by: 'agent' } };
        }
      }
      next = `${JSON.stringify(file, null, 2)}\n`;
    } else {
      const obj = parseJson(input.content);
      // status is always set here; any $extensions.designhub in the content is ignored
      obj.name ??= input.name;
      if (prev) {
        const old = parseJson(prev);
        if (stable(withoutMeta(old)) === stable(withoutMeta({ ...obj, $schema: old.$schema }))) {
          const s = ((old.$extensions as Obj | undefined)?.designhub as Obj | undefined)?.status;
          return { ok: true, path, unchanged: true, violations: [], status: String(s ?? 'unknown') };
        }
        const note = ((old.$extensions as Obj | undefined)?.designhub as Obj | undefined)?.note;
        if (typeof note === 'string') meta.note = note;
      }
      const { $extensions: _e, ...rest } = obj;
      next = `${JSON.stringify({ ...rest, $extensions: { designhub: meta } }, null, 2)}\n`;
    }
  } catch (e) {
    return fail(`content: ${(e as Error).message}`);
  }

  const before = new Set(validateDesign(loadDesign(root), { drift: false }).map(key));
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, next);
  const after = validateDesign(loadDesign(root), { drift: false });
  // manifest.json is rebuilt right after, so its own findings never block a proposal
  const introduced = after.filter((v) => !before.has(key(v)) && !v.rule.startsWith('manifest'));
  const own = after.filter((v) => v.path === path && before.has(key(v)));
  const violations = [...introduced, ...own];
  if (hasErrors(introduced)) {
    if (prev === undefined) rmSync(abs);
    else writeFileSync(abs, prev);
    return { ok: false, path, violations };
  }
  const { manifest } = buildDesign(root);
  recordRev(root, manifest.rev);
  return { ok: true, path, status: statusOut, violations, rev: manifest.rev };
}
