import { buildOutputs } from './generate.js';
import { type Design, parseDesign, parseIconMeta } from './load.js';
import type { Meta, Status } from './schema.js';
import { setIconMeta } from './svg.js';
import { flattenFile } from './tokens.js';

/** A reviewable unit: a whole file, or one token with a per-token status override. */
export interface ReviewItem {
  id: string;
  kind: 'tokens' | 'token' | 'component' | 'flow' | 'icon' | 'screen';
  /** for kind=screen: the screen this one is a variant of (`inbox.b` -> `inbox`) */
  variantOf?: string;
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
  // the brand's files were reviewed in the brand repo; here they are read-only
  for (const f of design.tokenFiles) {
    if (f.inherited) continue;
    if (f.meta) add('tokens', f.group, f.path, f.meta);
    for (const t of flattenFile(f)) if (t.override?.status) add('token', t.name, f.path, { ...t.override, status: t.override.status ?? t.status }, t.name);
  }
  for (const c of design.contracts) if (c.data && !c.inherited) add('component', c.name, c.path, c.data.$extensions.designhub);
  for (const f of design.flows) if (f.data) add('flow', f.name, f.path, f.data.$extensions.designhub);
  for (const i of design.icons) if (i.meta && !i.inherited) add('icon', i.name, i.path, i.meta.designhub);
  for (const [path, src] of Object.entries(design.files).sort(([a], [b]) => a.localeCompare(b))) {
    const m = /^design\/(screens|patterns)\/([^/]+)\.screen$/.exec(path);
    if (!m) continue;
    const st = screenStatus(src);
    const name = m[2]!;
    const dot = m[1] === 'screens' ? name.lastIndexOf('.') : -1;
    out.push({ id: path, kind: 'screen', name, path, status: st.status, by: st.by, ...(st.note ? { note: st.note } : {}), ...(dot > 0 ? { variantOf: name.slice(0, dot) } : {}) });
  }
  return out;
}

const STATUS_LINE = /^([ \t]+)status[ \t]+(draft|in_review|approved|deprecated)\b(.*)$/m;

/** The `status` line under a screen header: `  status in_review by=agent note=reviews/x.md`. */
export function screenStatus(src: string): { status: Status; by: string; note?: string } {
  const m = STATUS_LINE.exec(src);
  const rest = m?.[3] ?? '';
  return { status: (m?.[2] ?? 'draft') as Status, by: /\bby=(\S+)/.exec(rest)?.[1] ?? 'agent', ...(/\bnote=(\S+)/.exec(rest) ? { note: /\bnote=(\S+)/.exec(rest)![1]! } : {}) };
}

function setScreenStatus(src: string, line: string): string {
  if (STATUS_LINE.test(src)) return src.replace(STATUS_LINE, (_m, ind: string) => `${ind}${line}`);
  const nl = src.indexOf('\n');
  return nl < 0 ? `${src}\n  ${line}\n` : `${src.slice(0, nl + 1)}  ${line}\n${src.slice(nl + 1)}`;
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

  if (item.kind === 'screen') {
    if (decision.action === 'reject') {
      out[item.path] = setScreenStatus(src, `status draft by=${screenStatus(src).by} note=${rel!}`);
      return out;
    }
    const base = item.variantOf ?? item.name;
    const dir = item.path.slice(0, item.path.lastIndexOf('/') + 1);
    let body = setScreenStatus(src, `status approved by=${login}`);
    if (item.variantOf) {
      // picking a variant: it becomes the screen, under the screen's id; the other variants go
      body = body.replace(/^(screen|pattern)([ \t]+)\S+/m, `$1$2${base}`);
      delete out[item.path];
    }
    out[`${dir}${base}.screen`] = body;
    for (const p of Object.keys(out)) if (p.startsWith(`${dir}${base}.`) && p.endsWith('.screen') && p !== `${dir}${base}.screen`) delete out[p];
    return out;
  }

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
    const cur = isObj(node.$extensions) && isObj(node.$extensions.designhub) ? node.$extensions.designhub : {};
    const { status: _s, by: _b, note: _n, replacedBy: _r, ...own } = cur; // a motion preset or gradient angle outlives the review
    const next = decision.action === 'reject' ? { status: 'draft' as const, by: 'agent', note: rel! } : fileStatus === 'approved' ? {} : approved;
    setMeta(node, Object.keys({ ...next, ...own }).length ? { ...next, ...own } : undefined);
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
/** Files a review commit writes; `null` deletes the file (picking a screen variant removes the others). */
export type Changes = Record<string, string | null>;

export function applyChanges(files: Record<string, string>, changes: Changes): Record<string, string> {
  const out = { ...files };
  for (const [p, c] of Object.entries(changes)) if (c === null) delete out[p]; else out[p] = c;
  return out;
}

export function decisionChanges(before: Record<string, string>, after: Record<string, string>): Changes {
  const changes: Changes = {};
  for (const [p, c] of Object.entries(after)) if (before[p] !== c && p !== 'design/manifest.json') changes[p] = c;
  for (const p of Object.keys(before)) if (!(p in after) && p.startsWith('design/') && !p.startsWith('design/generated/')) changes[p] = null;
  const { files } = buildOutputs(parseDesign(after));
  for (const [p, c] of Object.entries(files)) if (before[p] !== c) changes[p] = c;
  return changes;
}

/** Where a review comment points: a screen, a node or interaction in it, or a token, component or flow. */
export const COMMENT_ANCHOR_RE = /^(?:[a-z0-9][a-z0-9.-]*(?:#[\w-]+(?::[\w-]+)?)?|(?:token|component|flow) [\w.-]+)$/;

const commentIds = (files: Record<string, string>) =>
  Object.keys(files).map((p) => /^design\/comments\/c-(\d+)\.md$/.exec(p)?.[1]).filter(Boolean).map(Number);

/** A new open comment in design/comments/, the same file `designhub comments add` writes. Returns its id. */
export function addComment(files: Record<string, string>, on: string, text: string, by: string, at: string): { files: Record<string, string>; id: string } {
  const anchor = on.trim();
  if (!COMMENT_ANCHOR_RE.test(anchor)) throw new Error(`"${anchor}" is not a comment anchor (screen, screen#node, screen#node:event, or token/component/flow <name>)`);
  const body = text.trim().replace(/\r\n/g, '\n');
  if (!body) throw new Error('a comment needs text');
  if (/^---$/m.test(body)) throw new Error('a comment cannot contain a line with only ---');
  const id = `c-${String(Math.max(0, ...commentIds(files)) + 1).padStart(4, '0')}`;
  return { id, files: { ...files, [`design/comments/${id}.md`]: `---\non: ${anchor}\nstatus: open\nby: ${by}\nat: ${at}\nfix: null\n---\n${body}\n` } };
}

/** A human closes a comment the agent addressed (or any open one): status resolved, with who resolved it. */
export function resolveComment(files: Record<string, string>, id: string, by: string): Record<string, string> {
  const path = `design/comments/${id}.md`;
  const src = files[path];
  if (src === undefined || !/^c-\d+$/.test(id)) throw new Error(`comment ${id} not found`);
  const st = src.replace(/^status:[ \t]*\S+[ \t]*$/m, 'status: resolved');
  const next = /^resolved_by:/m.test(st) ? st.replace(/^resolved_by:.*$/m, `resolved_by: ${by}`) : st.replace(/^---\n/, `---\nresolved_by: ${by}\n`);
  return { ...files, [path]: next };
}
