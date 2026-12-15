// A small in-memory GitHub: just the REST calls the review server makes, with real fast-forward rules.
import { createHash } from 'node:crypto';

type Files = Record<string, string>;
interface Commit { sha: string; tree: string; parents: string[]; message: string }
interface Run { head_sha: string; name: string; app: { id: number }; conclusion: string; output: { title: string; summary: string; text: string } }

const sha1 = (s: string) => createHash('sha1').update(s).digest('hex');

export class FakeGitHub {
  trees = new Map<string, Files>();
  blobs = new Map<string, string>();
  commits = new Map<string, Commit>();
  branches: Record<string, string> = {};
  prs: Record<number, { head: string; base: string; title: string }> = {};
  runs: Run[] = [];
  calls: string[] = [];
  readonly appId = 42;
  private n = 0;

  constructor(readonly owner = 'o', readonly repo = 'r') {}

  tree(files: Files): string {
    const id = `tree${++this.n}`;
    this.trees.set(id, { ...files });
    return id;
  }
  commit(files: Files, parents: string[], message: string): string {
    const sha = sha1(`${++this.n}:${message}`);
    this.commits.set(sha, { sha, tree: this.tree(files), parents, message });
    return sha;
  }
  /** Push files on top of a branch, as an agent would. */
  push(branch: string, changes: Files, message = 'agent change'): string {
    const parent = this.branches[branch]!;
    const files = { ...this.filesAt(parent), ...changes };
    this.branches[branch] = this.commit(files, [parent], message);
    return this.branches[branch]!;
  }
  filesAt(sha: string): Files { return this.trees.get(this.commits.get(sha)!.tree)!; }
  head(branch: string) { return this.branches[branch]!; }

  fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const p = url.pathname.replace(`/repos/${this.owner}/${this.repo}`, '');
    this.calls.push(`${method} ${p}`);
    const ok = (v: unknown, status = 200) => Response.json(v, { status });
    const no = (status: number, message: string) => Response.json({ message }, { status });
    let m: RegExpExecArray | null;

    if (method === 'GET' && p === '/installation') return ok({ id: 1 });
    if (method === 'POST' && url.pathname === '/app/installations/1/access_tokens') return ok({ token: 'ghs_app', expires_at: new Date(Date.now() + 3600e3).toISOString() });
    if (method === 'GET' && p === '') return ok({ default_branch: 'main' });
    if (method === 'GET' && (m = /^\/git\/ref\/heads\/(.+)$/.exec(p))) {
      const b = decodeURIComponent(m[1]!);
      return this.branches[b] ? ok({ object: { sha: this.branches[b] } }) : no(404, 'Not Found');
    }
    if (method === 'GET' && (m = /^\/git\/trees\/([0-9a-f]{40})$/.exec(p))) {
      const files = this.filesAt(m[1]!);
      return ok({ truncated: false, tree: Object.entries(files).map(([path, c]) => { const s = sha1(c); this.blobs.set(s, c); return { path, type: 'blob', sha: s }; }) });
    }
    if (method === 'GET' && (m = /^\/contents\/(.+)$/.exec(p))) {
      const ref = url.searchParams.get('ref') ?? 'main';
      const sha = this.branches[ref] ?? ref;
      const c = this.commits.has(sha) ? this.filesAt(sha)[decodeURIComponent(m[1]!)] : undefined;
      return c === undefined ? no(404, 'Not Found') : ok({ encoding: 'base64', content: Buffer.from(c).toString('base64') });
    }
    if (method === 'GET' && (m = /^\/git\/blobs\/(\w+)$/.exec(p))) return ok({ encoding: 'base64', content: Buffer.from(this.blobs.get(m[1]!)!).toString('base64') });
    if (method === 'GET' && (m = /^\/git\/commits\/(\w+)$/.exec(p))) return ok({ tree: { sha: this.commits.get(m[1]!)!.tree } });
    if (method === 'POST' && p === '/git/trees') {
      const files = { ...this.trees.get(body.base_tree)! };
      for (const t of body.tree as { path: string; content?: string; sha?: null }[]) if (t.sha === null) delete files[t.path]; else files[t.path] = t.content!;
      return ok({ sha: this.tree(files) });
    }
    if (method === 'POST' && p === '/git/commits') {
      const sha = sha1(`${++this.n}:${body.message}`);
      this.commits.set(sha, { sha, tree: body.tree, parents: body.parents, message: body.message });
      return ok({ sha });
    }
    if (method === 'POST' && p === '/git/refs') { this.branches[body.ref.replace('refs/heads/', '')] = body.sha; return ok({}); }
    if (method === 'PATCH' && (m = /^\/git\/refs\/heads\/(.+)$/.exec(p))) {
      const b = decodeURIComponent(m[1]!);
      const c = this.commits.get(body.sha)!;
      if (!body.force && !c.parents.includes(this.branches[b]!)) return no(422, 'Update is not a fast forward');
      this.branches[b] = body.sha;
      return ok({});
    }
    if (method === 'POST' && p === '/pulls') {
      const n = Math.max(0, ...Object.keys(this.prs).map(Number)) + 1;
      this.prs[n] = { head: body.head, base: body.base, title: body.title };
      return ok({ number: n, html_url: `https://github.com/o/r/pull/${n}`, title: body.title, updated_at: 'now' });
    }
    if (method === 'GET' && (m = /^\/pulls\/(\d+)$/.exec(p))) {
      const pr = this.prs[Number(m[1])]!;
      return ok({ number: Number(m[1]), state: 'open', title: pr.title, html_url: 'u', head: { ref: pr.head, sha: this.branches[pr.head], repo: { full_name: `${this.owner}/${this.repo}` } }, base: { ref: pr.base, sha: this.branches[pr.base] } });
    }
    if (method === 'GET' && (m = /^\/pulls\/(\d+)\/commits$/.exec(p))) {
      const pr = this.prs[Number(m[1])]!;
      const stop = this.branches[pr.base];
      const out: { sha: string; commit: { message: string } }[] = [];
      for (let s = this.branches[pr.head]; s && s !== stop; s = this.commits.get(s)!.parents[0]) out.unshift({ sha: s, commit: { message: this.commits.get(s)!.message } });
      return ok(url.searchParams.get('page') === '1' ? out : []);
    }
    if (method === 'GET' && (m = /^\/commits\/(\w+)\/check-runs$/.exec(p))) {
      const runs = this.runs.filter((r) => r.head_sha === m![1] && r.name === url.searchParams.get('check_name'));
      return ok({ total_count: runs.length, check_runs: runs });
    }
    if (method === 'POST' && p === '/check-runs') {
      const auth = new Headers(init.headers).get('Authorization');
      if (auth !== 'Bearer ghs_app') return no(403, 'only GitHub Apps can create check runs');
      this.runs.push({ head_sha: body.head_sha, name: body.name, app: { id: this.appId }, conclusion: body.conclusion, output: body.output });
      return ok({ id: this.runs.length }, 201);
    }
    return no(404, `fake: no route ${method} ${p}`);
  }) as typeof fetch;
}
