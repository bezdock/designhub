import { buildOutputs } from './generate.js';
import { type Design, parseDesign, parseIconMeta } from './load.js';
import type { Meta, Status } from './schema.js';
import { setIconMeta } from './svg.js';
import { flattenFile } from './tokens.js';

/** A reviewable unit: a whole file, or one token with a per-token status override. */
export interface ReviewItem {
  id: string;
  kind: 'tokens' | 'token' | 'component' | 'flow' | 'icon';
  name: string;
  path: string;
  status: Status;
  by: string;
  note?: string;
  /** for kind=token: dotted token name inside the file */
  token?: string;
}

export function reviewItems(design: Design): ReviewItem[] {
  const out: ReviewItem[] = [];
  const add = (kind: ReviewItem['kind'], name: string, path: string, m: Partial<Meta> & { status: Status }, token?: string) =>
    out.push({ id: token ? `${path}#${token}` : path, kind, name, path, status: m.status, by: m.by ?? 'agent', ...(m.note ? { note: m.note } : {}), ...(token ? { token } : {}) });
  for (const f of design.tokenFiles) {
    if (f.meta) add('tokens', f.group, f.path, f.meta);
    for (const t of flattenFile(f)) if (t.override?.status) add('token', t.name, f.path, { ...t.override, status: t.override.status ?? t.status }, t.name);
  }
  for (const c of design.contracts) if (c.data) add('component', c.name, c.path, c.data.$extensions.designhub);
  for (const f of design.flows) if (f.data) add('flow', f.name, f.path, f.data.$extensions.designhub);
  for (const i of design.icons) if (i.meta) add('icon', i.name, i.path, i.meta.designhub);
  return out;
}

export type Decision = { action: 'approve' } | { action: 'reject'; note: string };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;

function setMeta(target: Obj, next: Partial<Meta> | undefined) {
  const ext = isObj(target.$extensions) ? { ...target.$extensions } : {};
  if (next) ext.designhub = next;
  else delete ext.designhub;
  if (Object.keys(ext).length) target.$extensions = ext;
  else delete target.$extensions;
}

const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();

/**
 * Apply a human decision to an in-memory file map (repo-relative paths under design/).
 * Returns a new map; the input is not mutated.
 */
export function applyDecision(files: Record<string, string>, item: ReviewItem, decision: Decision, login: string, date: string): Record<string, string> {
  if (!login || login === 'agent') throw new Error('a human GitHub login is required');
  const out = { ...files };
  const src = out[item.path];
  if (src === undefined) throw new Error(`${item.path} not found`);

  let notePath: string | undefined;
  if (decision.action === 'reject') {
    if (!decision.note.trim()) throw new Error('a rejection needs a note the agent can act on');
    const base = `design/reviews/${date}-${slug(item.token ?? item.name)}`;
    notePath = `${base}.md`;
    for (let i = 2; notePath in out; i++) notePath = `${base}-${i}.md`;
    out[notePath] = `---\nitem: ${item.id}\nby: ${login}\ndecision: rejected\n---\n${decision.note.trim()}\n`;
  }
  const rel = notePath?.slice('design/'.length);
  const approved: Meta = { status: 'approved', by: login };

  if (item.kind === 'icon') {
    const old = parseIconMeta(src).meta;
    const meta = decision.action === 'approve' ? approved : { status: 'draft' as const, by: old?.designhub.by ?? 'agent', note: rel! };
    out[item.path] = setIconMeta(src, { designhub: meta, ...(old?.tags ? { tags: old.tags } : {}) }).trimEnd() + '\n';
    return out;
  }

  const doc = JSON.parse(src) as Obj;
  if (item.kind === 'token') {
    let node: unknown = doc;
    for (const seg of item.token!.split('.')) node = isObj(node) ? node[seg] : undefined;
    if (!isObj(node)) throw new Error(`token ${item.token} not found in ${item.path}`);
    const fileStatus = (isObj(doc.$extensions) && isObj((doc.$extensions as Obj).designhub) ? ((doc.$extensions as Obj).designhub as Obj).status : undefined) as Status | undefined;
    if (decision.action === 'approve') setMeta(node, fileStatus === 'approved' ? undefined : approved);
    else setMeta(node, { status: 'draft', by: 'agent', note: rel! });
  } else {
    const cur = (isObj(doc.$extensions) && isObj((doc.$extensions as Obj).designhub) ? (doc.$extensions as Obj).designhub : {}) as Obj;
    const { note: _n, status: _s, by, ...keep } = cur; // keep pairs etc.
    const next = decision.action === 'approve' ? { ...approved, ...keep } : { status: 'draft', by: typeof by === 'string' ? by : 'agent', note: rel!, ...keep };
    setMeta(doc, next as Partial<Meta>);
  }
  out[item.path] = json(doc);
  return out;
}

/**
 * Everything a decision commit should write: changed design/ files plus the rebuilt
 * manifest.json and generated/ outputs. Values are file contents.
 */
export function decisionChanges(before: Record<string, string>, after: Record<string, string>): Record<string, string> {
  const changes: Record<string, string> = {};
  for (const [p, c] of Object.entries(after)) if (before[p] !== c && p !== 'design/manifest.json') changes[p] = c;
  const { files } = buildOutputs(parseDesign(after));
  for (const [p, c] of Object.entries(files)) if (before[p] !== c) changes[p] = c;
  return changes;
}
