// CI gate for a repo's design/ folder (spec 6.4). Usage: node ci.mjs [--base <git ref>] [--root <dir>]
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { checkPaths, generatedDrift, loadDesign, parseDesign, readDesignFiles, type ReviewItem, reviewItems, type Violation } from '@designhub/format';

export const APPROVAL_TRAILER = (login: string) => `Reviewed in DesignHub by @${login}`;

const git = (root: string, ...a: string[]) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 });

/** design/ files at a git ref, without checking it out. */
export function filesAt(root: string, ref: string): Record<string, string> {
  const files: Record<string, string> = {};
  let listing = '';
  try { listing = git(root, 'ls-tree', '-r', '--name-only', ref, '--', 'design'); } catch { return files; }
  for (const p of listing.split('\n').filter(Boolean)) files[p] = git(root, 'show', `${ref}:./${p}`);
  return files;
}

/** Item content with its designhub status stripped, so meta-only changes compare equal. */
function contentOf(files: Record<string, string>, it: ReviewItem): string | undefined {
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
        const pairs = designhub && typeof designhub === 'object' ? (designhub as { pairs?: unknown }).pairs : undefined;
        const keep = { ...rest, ...(pairs ? { pairs } : {}) };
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

export function runCi(root: string, base?: string): Violation[] {
  const design = loadDesign(root);
  const vs = [...checkPaths(root, undefined, { drift: true })];
  if (!vs.some((v) => v.rule.endsWith('drift'))) vs.push(...generatedDrift(design).filter((v) => !vs.some((x) => x.path === v.path)));
  if (base) {
    const head = readDesignFiles(root);
    vs.push(...statusGuard(filesAt(root, base), head, (p) => { try { return git(root, 'log', '-1', '--format=%B', '--', p); } catch { return ''; } }));
  }
  return vs;
}

function annotate(v: Violation) {
  const esc = (s: string) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  const level = v.severity === 'error' ? 'error' : 'warning';
  return `::${level} file=${v.path}${v.line ? `,line=${v.line}` : ''},title=${v.rule}::${esc(`${v.msg}${v.fix ? ` -> ${v.fix}` : ''}`)}`;
}

const argv = process.argv.slice(2);
const arg = (n: string) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
if (process.argv[1] && /ci\.(mjs|ts|js)$/.test(process.argv[1])) {
  const root = resolve(arg('--root') ?? '.');
  const vs = runCi(root, arg('--base'));
  const gh = !!process.env.GITHUB_ACTIONS;
  for (const v of vs) console.log(gh ? annotate(v) : `${v.path}${v.line ? `:${v.line}` : ''} ${v.rule}: ${v.msg}`);
  const errors = vs.filter((v) => v.severity === 'error').length;
  console.log(errors ? `designhub: ${errors} errors` : 'designhub: ok');
  process.exitCode = errors ? 1 : 0;
}
