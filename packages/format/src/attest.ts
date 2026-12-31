// Approval attestations. The review app's server records, in a GitHub App check run, the content hash of every item a
// human approved. A PR passes only when every approved item it changes matches such an attestation. Agents cannot
// create check runs under the app's identity, so they cannot forge approval, even with the developer's git credentials.
import { parseDesign } from './load.js';
import { type ReviewItem, reviewItems } from './review.js';
import { fromSystem, systemFiles } from './workspace.js';

export type Attestations = Record<string, string>;
export const CHECK_NAME = 'DesignHub review';
const MARK = 'designhub-attest';

type Files = Record<string, string>;

/** An item's content with every designhub status stripped (contrast pairs and font names kept), so status-only edits compare equal. */
export function itemContent(files: Files, it: Pick<ReviewItem, 'path' | 'token'>): string | undefined {
  const raw = files[it.path];
  if (raw === undefined) return undefined;
  if (it.path.endsWith('.svg')) return raw.replace(/<metadata>[\s\S]*?<\/metadata>/, '').trim();
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(strip);
    if (!v || typeof v !== 'object') return v;
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (k === '$extensions' && x && typeof x === 'object') {
        const { designhub, ...rest } = x as Record<string, unknown>;
        const { pairs, faces } = (designhub && typeof designhub === 'object' ? designhub : {}) as { pairs?: unknown; faces?: unknown };
        const keep = { ...rest, ...(pairs ? { pairs } : {}), ...(faces ? { faces } : {}) };
        if (Object.keys(keep).length) o[k] = strip(keep);
      } else o[k] = strip(x);
    }
    return o;
  };
  try {
    const doc = strip(JSON.parse(raw)) as Record<string, unknown>;
    if (!it.token) return JSON.stringify(doc);
    let node: unknown = doc;
    for (const seg of it.token.split('.')) node = node && typeof node === 'object' ? (node as Record<string, unknown>)[seg] : undefined;
    return JSON.stringify(node);
  } catch {
    return raw;
  }
}

/** SHA-256 of an item's content, hex. Cryptographic, so changed content cannot keep an old attestation. */
export async function itemHash(files: Files, it: Pick<ReviewItem, 'path' | 'token'>): Promise<string> {
  const data = new TextEncoder().encode(`${it.path}#${it.token ?? ''}\n${itemContent(files, it) ?? ''}`);
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface ApprovalResult {
  conclusion: 'success' | 'action_required' | 'failure';
  /** changed items still waiting for a human (in_review, or draft after a rejection) */
  pending: ReviewItem[];
  /** changed items marked approved or deprecated without a matching attestation */
  unattested: ReviewItem[];
  /** changed items whose approval is attested */
  approved: ReviewItem[];
  /** approved items removed by the PR */
  removed: ReviewItem[];
  /** attestations still valid at head, to carry forward */
  attest: Attestations;
}

const live = (s: string) => s === 'approved' || s === 'deprecated';

/** Decide whether a PR's design/ changes are fully reviewed, given the attestations collected so far. */
export async function evaluateApproval(base: Files, head: Files, attest: Attestations): Promise<ApprovalResult> {
  const opts = { exists: () => true };
  const before = new Map(reviewItems(parseDesign(base, opts)).map((i) => [i.id, i]));
  const after = reviewItems(parseDesign(head, opts));
  const out: ApprovalResult = { conclusion: 'success', pending: [], unattested: [], approved: [], removed: [], attest: {} };
  const ids = new Set(after.map((i) => i.id));
  for (const it of after) {
    const prev = before.get(it.id);
    const h = await itemHash(head, it);
    const changed = !prev || prev.status !== it.status || prev.by !== it.by || (await itemHash(base, prev)) !== h;
    if (attest[it.id] === h && live(it.status)) out.attest[it.id] = h;
    if (!changed) continue;
    if (!live(it.status)) out.pending.push(it);
    else if (it.by !== 'agent' && attest[it.id] === h) out.approved.push(it);
    else out.unattested.push(it);
  }
  for (const [id, it] of before) if (!ids.has(id) && live(it.status) && !it.token) out.removed.push(it);
  out.conclusion = out.unattested.length ? 'failure' : out.pending.length ? 'action_required' : 'success';
  return out;
}

/** Attestation key for an item: its id, prefixed with the system folder in a monorepo. */
export const attestKey = (dir: string, id: string) => (dir ? `${dir}/${id}` : id);

/**
 * evaluateApproval over every design system in a repo (designhub.json). Items come back with repo-relative paths;
 * attestations are keyed with attestKey.
 */
export async function evaluateSystems(dirs: string[], base: Files, head: Files, attest: Attestations): Promise<ApprovalResult> {
  const out: ApprovalResult = { conclusion: 'success', pending: [], unattested: [], approved: [], removed: [], attest: {} };
  for (const dir of dirs.length ? dirs : ['']) {
    const sub = (f: Files) => systemFiles(f, dir);
    const own: Attestations = {};
    for (const [k, v] of Object.entries(attest)) if (!dir || k.startsWith(`${dir}/`)) own[dir ? k.slice(dir.length + 1) : k] = v;
    const r = await evaluateApproval(sub(base), sub(head), own);
    const fix = (i: ReviewItem): ReviewItem => (dir ? { ...i, id: attestKey(dir, i.id), path: fromSystem(dir, i.path) } : i);
    out.pending.push(...r.pending.map(fix));
    out.unattested.push(...r.unattested.map(fix));
    out.approved.push(...r.approved.map(fix));
    out.removed.push(...r.removed.map(fix));
    for (const [k, v] of Object.entries(r.attest)) out.attest[attestKey(dir, k)] = v;
  }
  out.conclusion = out.unattested.length ? 'failure' : out.pending.length ? 'action_required' : 'success';
  return out;
}

/** Check run output: a readable summary plus the attestations in a machine-readable comment. */
export function checkOutput(r: ApprovalResult, reviewer?: string): { title: string; summary: string; text: string } {
  const name = (i: ReviewItem) => `\`${i.token ?? i.name}\` (${i.kind}, ${i.path})`;
  const list = (h: string, xs: ReviewItem[]) => (xs.length ? [`**${h}**`, ...xs.slice(0, 50).map((i) => `- ${name(i)}`), ...(xs.length > 50 ? [`- and ${xs.length - 50} more`] : []), ''] : []);
  const title = r.conclusion === 'success'
    ? (r.approved.length ? `${r.approved.length} design change${r.approved.length === 1 ? '' : 's'} approved` : 'No design changes need review')
    : r.conclusion === 'failure' ? `${r.unattested.length} approval${r.unattested.length === 1 ? '' : 's'} not made in DesignHub Review` : `${r.pending.length} design change${r.pending.length === 1 ? '' : 's'} to review`;
  const summary = [
    ...list('Approved outside DesignHub Review (forged or hand-edited)', r.unattested),
    ...list('Waiting for review', r.pending),
    ...list('Approved', r.approved),
    ...list('Approved items removed by this PR (check the diff)', r.removed),
    reviewer ? `Last review by @${reviewer}.` : '',
  ].join('\n').trim() || 'Nothing in design/ changed.';
  return { title, summary, text: `<!-- ${MARK} ${JSON.stringify(r.attest)} -->` };
}

export function parseAttestations(text: string | null | undefined): Attestations {
  const m = new RegExp(`<!-- ${MARK} (\\{[\\s\\S]*?\\}) -->`).exec(text ?? '');
  if (!m) return {};
  try {
    const o = JSON.parse(m[1]!) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => typeof e[1] === 'string' && /^[0-9a-f]{64}$/.test(e[1])));
  } catch {
    return {};
  }
}
