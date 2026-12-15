// designhub brand: inherit a shared brand from its own repo. No server: the brand's approved files are
// copied into design/brand/ at a pinned commit, and local tokens and components override them by name.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const HELP = `Inherit a shared brand from its own repo.

Usage:
  designhub brand add <owner/repo>[@ref] [--path design] [--from <dir>]
  designhub brand pull [--from <dir>]     update design/brand/ to the newest commit of the pinned ref
  designhub brand status                  the pinned commit, whether it is behind, and local overrides

The brand repo is a normal DesignHub repo. Only what its reviewers approved is copied, into
design/brand/, with the commit in design/brand.lock.json. To change the brand, change it in its repo.
To differ from it here, define a token or component of the same name in design/: yours wins.
Private brand repos need GITHUB_TOKEN, GH_TOKEN or a signed-in gh CLI. --from reads a local checkout.
`;

const say = (s: string) => process.stdout.write(`${s}\n`);
const opt = (args: string[], n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const WANTED = /^(brand\.md|tokens\/(themes\/)?[^/]+\.tokens\.json|components\/[^/]+\.contract\.json|icons\/[^/]+\.svg|assets\/[^/]+\.svg)$/;

function token(): string | undefined {
  if (process.env.GITHUB_TOKEN || process.env.GH_TOKEN) return process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  try { return execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || undefined; } catch { return undefined; }
}

async function gh<T>(path: string): Promise<T> {
  const t = token();
  const res = await fetch(`https://api.github.com${path}`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'designhub-cli', ...(t ? { authorization: `Bearer ${t}` } : {}) } });
  if (!res.ok) throw new Error(`GitHub ${res.status} for ${path}${res.status === 404 ? ' (private repo? set GITHUB_TOKEN or sign in with gh)' : ''}`);
  return res.json() as Promise<T>;
}

/** Files under <path>/ of the brand at ref, relative to that folder, and the commit they came from. */
async function fetchBrand(repo: string, ref: string, path: string, from?: string): Promise<{ sha: string; files: Record<string, string> }> {
  const files: Record<string, string> = {};
  if (from) {
    const base = resolve(from, path);
    if (!existsSync(base)) throw new Error(`${base} not found`);
    const walk = (abs: string, rel: string) => {
      for (const f of readdirSync(abs)) {
        const a = join(abs, f);
        const r = rel ? `${rel}/${f}` : f;
        if (statSync(a).isDirectory()) walk(a, r);
        else if (WANTED.test(r)) files[r] = readFileSync(a, 'utf8');
      }
    };
    walk(base, '');
    let sha = 'local';
    try { sha = execFileSync('git', ['-C', resolve(from), 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* not a git checkout */ }
    return { sha, files };
  }
  const { sha } = await gh<{ sha: string }>(`/repos/${repo}/commits/${encodeURIComponent(ref)}`);
  const tree = await gh<{ tree: { path: string; type: string; sha: string }[]; truncated: boolean }>(`/repos/${repo}/git/trees/${sha}?recursive=1`);
  if (tree.truncated) throw new Error(`${repo} is too large to list; use --from with a local checkout`);
  const prefix = path ? `${path.replace(/\/$/, '')}/` : '';
  for (const e of tree.tree) {
    if (e.type !== 'blob' || !e.path.startsWith(prefix)) continue;
    const rel = e.path.slice(prefix.length);
    if (!WANTED.test(rel)) continue;
    const b = await gh<{ content: string }>(`/repos/${repo}/git/blobs/${e.sha}`);
    files[rel] = Buffer.from(b.content, 'base64').toString('utf8');
  }
  return { sha, files };
}

export async function brand(args: string[]): Promise<void> {
  const [sub, target] = args;
  if (!sub || args.includes('--help') || args.includes('-h')) return void process.stdout.write(HELP);
  const { brandFiles, brandHash, brandLockJson, buildDesign, BRAND_DIR, BRAND_LOCK, flattenFile, loadDesign } = await import('@designhub/format');
  const root = resolve(opt(args, '--root') ?? '.');
  if (!existsSync(join(root, 'design'))) throw new Error(`no design/ in ${root}`);
  const lockPath = join(root, BRAND_LOCK);
  const lock = existsSync(lockPath) ? (JSON.parse(readFileSync(lockPath, 'utf8')) as { repo: string; ref: string; sha: string; path: string; hash: string }) : undefined;

  if (sub === 'status') {
    if (!lock) return say('no brand: this design system stands alone. designhub brand add <owner/repo> to inherit one');
    say(`brand ${lock.repo}@${lock.ref} at ${lock.sha.slice(0, 7)} (${lock.path}/)`);
    const d = loadDesign(root);
    const names = (inherited: boolean) => new Set(d.tokenFiles.filter((f) => !!f.inherited === inherited).flatMap((f) => flattenFile(f).map((t) => `${t.name}${t.theme ? ` [${t.theme}]` : ''}`)));
    const mine = names(false);
    const overrides = [...names(true)].filter((n) => mine.has(n));
    say(overrides.length ? `local overrides (${overrides.length}): ${overrides.join(', ')}` : 'no local overrides');
    if (lock.sha === 'local') return;
    try {
      const { sha } = await gh<{ sha: string }>(`/repos/${lock.repo}/commits/${encodeURIComponent(lock.ref)}`);
      say(sha === lock.sha ? 'up to date' : `behind: ${lock.ref} is at ${sha.slice(0, 7)}. designhub brand pull`);
    } catch (e) { say(`could not check for updates: ${(e as Error).message}`); }
    return;
  }

  let repo: string, ref: string, path: string;
  if (sub === 'add') {
    if (!target || !/^[\w.-]+\/[\w.-]+(@\S+)?$/.test(target)) throw new Error('usage: designhub brand add <owner/repo>[@ref]');
    [repo, ref = 'main'] = target.split('@') as [string, string?] as [string, string];
    path = opt(args, '--path') ?? 'design';
  } else if (sub === 'pull') {
    if (!lock) throw new Error('no design/brand.lock.json. designhub brand add <owner/repo> first');
    ({ repo, ref, path } = lock);
  } else throw new Error(`unknown brand command ${sub}. designhub brand --help`);

  const got = await fetchBrand(repo, ref, path, opt(args, '--from'));
  const files = brandFiles(got.files);
  if (!Object.keys(files).some((p) => p.includes('/tokens/'))) throw new Error(`${repo}/${path} has no approved token files to inherit`);
  rmSync(join(root, BRAND_DIR), { recursive: true, force: true });
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), c);
  }
  const next = { repo, ref, sha: got.sha, path, hash: brandHash(files) };
  writeFileSync(lockPath, brandLockJson(next));
  const { changed } = buildDesign(root);
  const n = Object.keys(files).length;
  say(lock && lock.sha === next.sha && sub === 'pull' ? `brand ${repo} already at ${next.sha.slice(0, 7)}` : `brand ${repo}@${ref} at ${next.sha.slice(0, 7)}: ${n} files in design/brand/`);
  if (changed.length) say(`updated ${changed.join(', ')}`);
  say('Commit design/brand/ and design/brand.lock.json on a branch; the PR shows what the brand changed.');
}
