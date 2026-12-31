// CI gate for a repo's design/ folder and the UI code a PR changes (spec 6.4).
// Usage: node ci.mjs [--base <git ref>] [--root <dir>] [--comment]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { screenViolations } from './screens.js';
import { blastRadius, checkPaths, contrastMargins, listUiFiles, loadWorkspace, usesRef, findIgnores, flattenFile, generatedDrift, isReactNative, isUiFile, itemContent, loadDesign, parseDesign, readDesignFiles, type ReviewItem, reviewItems, type Violation } from '@designhub/format';

export const APPROVAL_TRAILER = (login: string) => `Reviewed in DesignHub by @${login}`;

const git = (root: string, ...a: string[]) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 });

/** design/ files at a git ref, without checking it out. */
function filesAt(root: string, ref: string): Record<string, string> {
  const files: Record<string, string> = {};
  let listing = '';
  try { listing = git(root, 'ls-tree', '-r', '--name-only', ref, '--', 'design'); } catch { return files; }
  for (const p of listing.split('\n').filter(Boolean)) files[p] = git(root, 'show', `${ref}:./${p}`);
  return files;
}

const contentOf = itemContent;

/**
 * Status guard: anything approved in head that is new, newly approved, or changed since base
 * must have been approved through the review app (its commit carries the approval trailer).
 */
export function statusGuard(base: Record<string, string>, head: Record<string, string>, lastMessage: (path: string) => string): Violation[] {
  const out: Violation[] = [];
  const before = new Map(reviewItems(parseDesign(base, { exists: () => true })).map((i) => [i.id, i]));
  for (const it of reviewItems(parseDesign(head, { exists: () => true }))) {
    if (it.status !== 'approved' && it.status !== 'deprecated') continue;
    if (it.by === 'agent') {
      out.push({ path: it.path, rule: 'status-agent-approved', severity: 'error', msg: `${it.token ?? it.name} is ${it.status} by agent` });
      continue;
    }
    const prev = before.get(it.id);
    const contentChanged = contentOf(base, it) !== contentOf(head, it);
    const statusChanged = !prev || prev.status !== it.status || prev.by !== it.by;
    if (!contentChanged && !statusChanged) continue;
    if (contentChanged && !statusChanged) {
      out.push({ path: it.path, rule: 'status-approved-edited', severity: 'error', msg: `${it.token ?? it.name} changed while approved`, fix: 'propose the change (it returns to in_review) and approve it in the review app' });
      continue;
    }
    if (!lastMessage(it.path).includes(APPROVAL_TRAILER(it.by))) {
      out.push({ path: it.path, rule: 'status-unreviewed-approval', severity: 'error', msg: `${it.token ?? it.name} marked ${it.status} by ${it.by} outside the review app`, fix: 'approve in DesignHub Review' });
    }
  }
  return out;
}

/** A file under a folder with its own design/ belongs to that system, which is checked on its own. */
function inNestedSystem(root: string, path: string): boolean {
  const parts = path.split('/');
  for (let i = 1; i < parts.length; i++) if (existsSync(join(root, ...parts.slice(0, i), 'design', 'manifest.json'))) return true;
  return false;
}

/** UI files a PR adds or changes, relative to root. */
export function changedUiFiles(root: string, base: string, reactNative = false): string[] {
  try {
    return git(root, 'diff', '--name-only', '--diff-filter=AMR', '--relative', `${base}...HEAD`).split('\n').filter((p) => p && !p.startsWith('design/') && isUiFile(p, reactNative) && !inNestedSystem(root, p));
  } catch {
    return [];
  }
}

export interface AddedIgnore { path: string; line: number; reason?: string; text: string }

/** designhub-ignore comments a PR adds, so reviewers see every raw-value override. */
export function addedIgnores(root: string, base: string, reactNative = false): AddedIgnore[] {
  let diff = '';
  try { diff = git(root, 'diff', '-U0', '--relative', `${base}...HEAD`); } catch { return []; }
  const out: AddedIgnore[] = [];
  let file = '';
  let line = 0;
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++ ')) { file = l.slice(6); continue; }
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(l);
    if (h) { line = Number(h[1]); continue; }
    if (l.startsWith('+')) {
      const ig = findIgnores(l.slice(1))[0];
      if (ig && isUiFile(file, reactNative)) out.push({ path: file, line, ...(ig.reason ? { reason: ig.reason } : {}), text: ig.text });
      line++;
    }
  }
  return out;
}

export function runCi(root: string, base?: string): Violation[] {
  const design = loadDesign(root);
  const vs = [...checkPaths(root, undefined, { drift: true }), ...screenViolations(root)];
  if (!vs.some((v) => v.rule.endsWith('drift'))) vs.push(...generatedDrift(design).filter((v) => !vs.some((x) => x.path === v.path)));
  if (base) {
    const head = readDesignFiles(root);
    vs.push(...statusGuard(filesAt(root, base), head, (p) => { try { return git(root, 'log', '-1', '--format=%B', '--', p); } catch { return ''; } }));
    // the same checks the local hooks run, so skipping a hook (Bash edits, the Stop cap) does not get raw values merged
    const native = isReactNative(design);
    const ui = changedUiFiles(root, base, native);
    if (ui.length) vs.push(...checkPaths(root, ui));
    for (const ig of addedIgnores(root, base, native)) {
      vs.push({ path: ig.path, line: ig.line, rule: 'ignore-added', severity: 'warn', msg: ig.reason ? `raw value allowed: ${ig.reason}` : 'designhub-ignore without a reason' });
    }
  }
  return vs;
}

/** Items the PR changed that still wait for a human, for the PR comment. */
export function pendingChanges(base: Record<string, string>, head: Record<string, string>): ReviewItem[] {
  const before = new Map(reviewItems(parseDesign(base, { exists: () => true })).map((i) => [i.id, i]));
  return reviewItems(parseDesign(head, { exists: () => true })).filter((it) => {
    if (it.status !== 'in_review' && it.status !== 'draft') return false;
    const prev = before.get(it.id);
    return !prev || prev.status !== it.status || contentOf(base, prev) !== contentOf(head, it);
  });
}

/** What a PR changed in the inherited brand, for the PR comment: one line, or undefined. */
export function brandChange(base: Record<string, string>, head: Record<string, string>): string | undefined {
  const a = parseDesign(base, { exists: () => true }).brandLock;
  const b = parseDesign(head, { exists: () => true }).brandLock;
  if (!a && !b) return undefined;
  if (!b) return `Stops inheriting the brand ${a!.repo}.`;
  const tokens = (f: Record<string, string>) => new Map(parseDesign(f, { exists: () => true }).tokenFiles.filter((x) => x.inherited).flatMap((x) => flattenFile(x).map((t) => [`${t.name}${t.theme ? `@${t.theme}` : ''}`, JSON.stringify(t.value)] as const)));
  const ta = tokens(base);
  const tb = tokens(head);
  const changed = [...tb].filter(([k, v]) => ta.get(k) !== v).length + [...ta.keys()].filter((k) => !tb.has(k)).length;
  if (!a) return `Inherits the brand ${b.repo}@${b.sha.slice(0, 7)} (${tb.size} tokens).`;
  if (a.sha === b.sha && a.repo === b.repo) return undefined;
  return `Brand ${b.repo} updated ${a.sha.slice(0, 7)} to ${b.sha.slice(0, 7)}: ${changed} token${changed === 1 ? '' : 's'} changed.`;
}

export type PendingItem = ReviewItem & { usedIn?: number; reaches?: number };

/** Blast radius per pending item: UI files that use it (directly or through aliases) and tokens/components it reaches. */
export function withUsage(root: string, items: ReviewItem[]): PendingItem[] {
  if (!items.length) return [];
  const design = loadDesign(root);
  const texts = listUiFiles(root, isReactNative(design)).map((p) => { try { return readFileSync(join(root, p), 'utf8'); } catch { return ''; } });
  return items.map((it) => {
    const b = blastRadius(design, it);
    if (!b.codeRefs.length) return it;
    return { ...it, usedIn: texts.filter((t) => usesRef(t, b.codeRefs)).length, reaches: b.dependents.length + b.components.length };
  });
}

export const COMMENT_MARK = '<!-- designhub-pr-comment -->';

export function commentBody(o: { repo: string; pr: number; reviewUrl: string; pending: PendingItem[]; vs: Violation[]; ignores: AddedIgnore[]; brand?: string[] }): string {
  const link = `${o.reviewUrl.replace(/\/$/, '')}/app?repo=${encodeURIComponent(o.repo)}&pr=${o.pr}`;
  const errors = o.vs.filter((v) => v.severity === 'error');
  const margins = o.vs.filter((v) => v.rule === 'contrast-margin');
  const reach = (i: PendingItem) => (i.usedIn === undefined ? '' : `${i.usedIn} file${i.usedIn === 1 ? '' : 's'}${i.reaches ? `, ${i.reaches} linked token${i.reaches === 1 ? '' : 's'}/components` : ''}`);
  const row = (i: PendingItem) => `| ${i.kind} | \`${i.token ?? i.name}\` | ${i.status === 'draft' ? 'rejected, waiting for the agent' : 'to review'} | ${reach(i)} |`;
  const lines = [
    COMMENT_MARK,
    '### DesignHub',
    o.pending.length ? `**${o.pending.length} design change${o.pending.length === 1 ? '' : 's'} waiting for review.** [Review in DesignHub](${link})` : `Nothing waiting for review. [Open in DesignHub](${link})`,
    '',
  ];
  for (const b of o.brand ?? []) lines.push(`**${b}**`, '');
  if (o.pending.length) lines.push('| Kind | Item | State | Used in |', '| --- | --- | --- | --- |', ...o.pending.slice(0, 30).map(row), ...(o.pending.length > 30 ? [`| | and ${o.pending.length - 30} more | | |`] : []), '');
  if (errors.length) lines.push(`**${errors.length} blocking problem${errors.length === 1 ? '' : 's'}** (see the check's annotations).`, '');
  if (o.ignores.length) lines.push(`**Raw-value overrides added (${o.ignores.length})**`, ...o.ignores.slice(0, 20).map((i) => `- \`${i.path}:${i.line}\` ${i.reason ?? '(no reason)'}`), '');
  if (margins.length) lines.push('**Contrast close to the limit**', ...margins.slice(0, 10).map((v) => `- ${v.msg}`), '');
  return lines.join('\n').trim();
}

/** Create or update the one DesignHub comment on the PR. Best effort: forks get a read-only token. */
export async function upsertComment(repo: string, pr: number, body: string, token: string, f: typeof fetch = fetch): Promise<string> {
  const api = `https://api.github.com/repos/${repo}/issues`;
  const h = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'designhub-check', 'Content-Type': 'application/json' };
  const list = await f(`${api}/${pr}/comments?per_page=100`, { headers: h });
  if (!list.ok) return `could not read comments (${list.status})`;
  const mine = ((await list.json()) as { id: number; body?: string }[]).find((c) => c.body?.startsWith(COMMENT_MARK));
  const res = mine
    ? await f(`${api}/comments/${mine.id}`, { method: 'PATCH', headers: h, body: JSON.stringify({ body }) })
    : await f(`${api}/${pr}/comments`, { method: 'POST', headers: h, body: JSON.stringify({ body }) });
  return res.ok ? (mine ? 'updated' : 'created') : `could not write the comment (${res.status}); give the workflow pull-requests: write`;
}

function annotate(v: Violation) {
  const esc = (s: string) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  const level = v.severity === 'error' ? 'error' : 'warning';
  return `::${level} file=${v.path}${v.line ? `,line=${v.line}` : ''},title=${v.rule}::${esc(`${v.msg}${v.fix ? ` -> ${v.fix}` : ''}`)}`;
}

const argv = process.argv.slice(2);
const arg = (n: string) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
if (process.argv[1] && /ci\.(mjs|ts|js)$/.test(process.argv[1])) {
  const project = resolve(arg('--root') ?? '.');
  const base = arg('--base');
  let dirs: string[] = [''];
  let bad: Violation | undefined;
  try { dirs = loadWorkspace(project); } catch (e) { bad = { path: 'designhub.json', rule: 'workspace', severity: 'error', msg: (e as Error).message.split('\n')[0]! }; }
  if (!dirs.length) dirs = [''];
  // monorepo: every system in designhub.json is checked; paths are shown from the repo root
  const at = (d: string, p: string) => (d ? `${d}/${p}` : p);
  const vs: Violation[] = [...(bad ? [bad] : []), ...dirs.flatMap((d) => runCi(join(project, d), base).map((v) => ({ ...v, path: at(d, v.path) })))];
  const gh = !!process.env.GITHUB_ACTIONS;
  for (const v of vs) console.log(gh ? annotate(v) : `${v.path}${v.line ? `:${v.line}` : ''} ${v.rule}: ${v.msg}`);
  const errors = vs.filter((v) => v.severity === 'error').length;
  console.log(errors ? `designhub: ${errors} errors` : 'designhub: ok');
  process.exitCode = errors ? 1 : 0;
  const pr = Number(process.env.DESIGNHUB_PR);
  const repo = process.env.GITHUB_REPOSITORY;
  if (argv.includes('--comment') && base && pr && repo && process.env.GITHUB_TOKEN) {
    const pending: PendingItem[] = [];
    const extra: Violation[] = [];
    const brand: string[] = [];
    for (const d of dirs) {
      const root = join(project, d);
      const b = brandChange(filesAt(root, base), readDesignFiles(root));
      if (b) brand.push(d ? `${d}: ${b}` : b);
      const items = withUsage(root, pendingChanges(filesAt(root, base), readDesignFiles(root)));
      pending.push(...items.map((it) => (d ? { ...it, name: `${d}: ${it.name}`, ...(it.token ? { token: `${d}: ${it.token}` } : {}) } : it)));
      try { extra.push(...contrastMargins(loadDesign(root))); } catch { /* reported above */ }
    }
    const ignores = dirs.flatMap((d) => addedIgnores(join(project, d), base, isReactNative(loadDesign(join(project, d)))).map((ig) => ({ ...ig, path: at(d, ig.path) })));
    const body = commentBody({ repo, pr, reviewUrl: process.env.DESIGNHUB_REVIEW_URL || 'https://designhub.bezdock.com', pending, vs: [...vs, ...extra], ignores, brand });
    try { console.log(`designhub: PR comment ${await upsertComment(repo, pr, body, process.env.GITHUB_TOKEN)}`); } catch (e) { console.log(`designhub: PR comment skipped (${(e as Error).message})`); }
  }
}
