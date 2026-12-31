import type { DecisionInput, SubmitResult } from './review';
import { type Changes, fromSystem, parseWorkspace, WORKSPACE_FILE } from '@designhub/format/core';
import type { Access, CommitResult, ReachedRepo, RepoRef, Snapshot, Source, Target } from './source';

export const API = 'https://api.github.com';
/** In the browser, reads go through the edge proxy, which adds the user's token from the session cookie. */
const PROXY = '/api/github';

export class GitHubError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Fetch = typeof fetch;
interface Pull { number: number; title: string; html_url: string; updated_at: string; head: { ref: string; sha: string; repo: { full_name: string } | null }; base: { ref: string } }

/** Minimal GitHub REST client: only the calls the review app needs. */
export class GitHubSource implements Source {
  readonly mode = 'github' as const;
  private blobs = new Map<string, string>();
  private login?: string;
  private token?: string;
  private base: string;
  private fetchImpl: Fetch;

  /** Server: pass the token and the API base. Browser: no token, the proxy base. */
  constructor(opts: { token?: string; base?: string; fetch?: Fetch; login?: string } = {}) {
    this.token = opts.token;
    this.base = opts.base ?? PROXY;
    this.fetchImpl = opts.fetch ?? ((...a) => fetch(...a));
    this.login = opts.login;
  }

  async req<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res = await this.send(path, init);
    // Through the proxy, a 401 can be a lost race to refresh an expired token: a parallel request already saved the new
    // session cookie. One retry picks it up.
    if (res.status === 401 && !this.token && (init.method ?? 'GET') === 'GET') res = await this.send(path, init);
    if (!res.ok) {
      let msg = res.statusText;
      try { msg = ((await res.json()) as { message?: string }).message ?? msg; } catch { /* keep statusText */ }
      throw new GitHubError(res.status, `${init.method ?? 'GET'} ${path}: ${res.status} ${msg}`);
    }
    return (res.status === 204 ? undefined : await res.json()) as T;
  }

  private send(path: string, init: RequestInit): Promise<Response> {
    return this.fetchImpl(path.startsWith('http') ? path : `${this.base}${path}`, {
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        ...(this.token ? { Authorization: `Bearer ${this.token}`, 'User-Agent': 'designhub-review' } : {}),
        'X-GitHub-Api-Version': '2022-11-28',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    });
  }

  async user() {
    const u = await this.req<{ login: string }>('/user');
    this.login = u.login;
    return u;
  }

  /** Repos this token can reach, and the design systems in each: on the default branch, else on its open pull requests. */
  async access(known: ReachedRepo[] = []): Promise<Access> {
    type Repo = { name: string; owner: { login: string }; default_branch: string; archived?: boolean; open_issues_count?: number };
    let all: Repo[] = [];
    let slug: string | undefined;
    try {
      const inst = await this.req<{ installations: { id: number; app_slug?: string }[] }>('/user/installations?per_page=100');
      slug = inst.installations[0]?.app_slug;
      for (const i of inst.installations) {
        for (let page = 1; page < 10; page++) {
          const r = await this.req<{ repositories: Repo[] }>(`/user/installations/${i.id}/repositories?per_page=100&page=${page}`);
          all.push(...r.repositories);
          if (r.repositories.length < 100) break;
        }
      }
    } catch (e) {
      // personal access tokens can't list installations
      if (!(e instanceof GitHubError) || (e.status !== 403 && e.status !== 401 && e.status !== 404)) throw e;
    }
    // without an installation this is a guess at what the person works on, so only the repos with a design system count
    const chosen = all.length > 0;
    if (!chosen) all = await this.req<Repo[]>('/user/repos?per_page=100&sort=pushed');
    // a few at a time: an account with hundreds of repos would otherwise fire hundreds of requests at once
    const repos = await mapLimit(all, 8, async (r): Promise<ReachedRepo> => {
      const name = `${r.owner.login}/${r.name}`;
      const before = known.find((k) => k.name === name);
      if (before) return before;
      const reached = { name, defaultBranch: r.default_branch };
      if (r.archived) return { ...reached, systems: [], archived: true };
      const ref: RepoRef = { owner: r.owner.login, repo: r.name, defaultBranch: r.default_branch };
      const systems = (dirs: string[], proposed = false) => dirs.toSorted().map((dir) => ({ ...ref, ...(dir ? { dir } : {}), ...(proposed ? { proposed } : {}) }));
      const dirs = await this.designDirs(ref, r.default_branch);
      // GitHub counts pull requests as issues, so 0 means there is none to look in
      if (dirs.length || !r.open_issues_count) return { ...reached, systems: systems(dirs) };
      return { ...reached, systems: systems(await this.proposedDirs(ref).catch(() => []), true) };
    });
    return {
      repos: repos.filter((r) => chosen || r.systems.length).toSorted((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
      ...(slug && /^[\w-]+$/.test(slug) ? { chooseUrl: `https://github.com/apps/${slug}/installations/new` } : {}),
    };
  }

  /** Design system folders that exist at a ref: [] when there is no design/ yet. */
  private async designDirs(repo: RepoRef, ref: string): Promise<string[]> {
    const dirs = await this.systems(repo, ref);
    if (dirs.length > 1 || dirs[0]) return dirs;
    try {
      await this.req(`/repos/${repo.owner}/${repo.repo}/contents/design/manifest.json?ref=${encodeURIComponent(ref)}`);
      return [''];
    } catch {
      return [];
    }
  }

  /** The pull requests that could bring a repo its first design/. Each takes a request to rule out, so only the latest few. */
  private async firstPulls(repo: RepoRef): Promise<Pull[]> {
    const prs = await this.pulls(repo);
    return prs.filter((pr) => pr.head.repo?.full_name === `${repo.owner}/${repo.repo}` && !/^(?:dependabot|renovate)\//.test(pr.head.ref)).slice(0, 5);
  }

  private async proposedDirs(repo: RepoRef): Promise<string[]> {
    const found = await Promise.all((await this.firstPulls(repo)).map((pr) => this.dirsInPull(repo, pr)));
    return [...new Set(found.flat())];
  }

  private async dirsInPull(repo: RepoRef, pr: Pull): Promise<string[]> {
    const root = await this.req<{ tree: { path: string }[] }>(`/repos/${repo.owner}/${repo.repo}/git/trees/${pr.head.sha}`);
    return root.tree.some((t) => t.path === 'design' || t.path === WORKSPACE_FILE) ? this.designDirs(repo, pr.head.ref) : [];
  }

  private pulls(repo: RepoRef): Promise<Pull[]> {
    return this.req<Pull[]>(`/repos/${repo.owner}/${repo.repo}/pulls?state=open&per_page=50&sort=updated&direction=desc`);
  }

  /** Design system folders at a ref: designhub.json's list in a monorepo, else [''] (the repo root). */
  async systems(repo: Pick<RepoRef, 'owner' | 'repo'>, ref: string): Promise<string[]> {
    try {
      const f = await this.req<{ content: string; encoding: string }>(`/repos/${repo.owner}/${repo.repo}/contents/${WORKSPACE_FILE}?ref=${encodeURIComponent(ref)}`);
      return parseWorkspace(f.encoding === 'base64' ? decodeBase64(f.content) : f.content);
    } catch {
      return [''];
    }
  }

  /** Open PRs that touch design/, plus the default branch when it has one. */
  async targets(repo: RepoRef): Promise<Target[]> {
    const prs = await (repo.proposed ? this.firstPulls(repo) : this.pulls(repo));
    const prefix = repo.dir ? `${repo.dir}/` : '';
    const touches = async (pr: Pull) => {
      // a first design pull request can add more files than one page lists, so look for the system itself
      if (repo.proposed) return (await this.dirsInPull(repo, pr)).includes(repo.dir ?? '');
      const files = await this.req<{ filename: string }[]>(`/repos/${repo.owner}/${repo.repo}/pulls/${pr.number}/files?per_page=100`);
      return files.some((f) => f.filename.startsWith(`${prefix}design/`));
    };
    const out: Target[] = [];
    await Promise.all(
      prs.map(async (pr) => {
        if (!(await touches(pr))) return;
        out.push({
          repo, kind: 'pr', ref: pr.head.ref, number: pr.number, title: pr.title, baseRef: pr.base.ref,
          writable: pr.head.repo?.full_name === `${repo.owner}/${repo.repo}`, url: pr.html_url, updatedAt: pr.updated_at, headSha: pr.head.sha,
        });
      }),
    );
    out.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
    if (!repo.proposed) out.push({ repo, kind: 'branch', ref: repo.defaultBranch, title: repo.defaultBranch, writable: true });
    return out;
  }

  /** Commit sha a branch points at. A full sha is returned as is. */
  async resolve(repo: RepoRef, ref: string): Promise<string> {
    if (/^[0-9a-f]{40}$/.test(ref)) return ref;
    const r = await this.req<{ object: { sha: string } }>(`/repos/${repo.owner}/${repo.repo}/git/ref/heads/${encodeURIComponent(ref)}`);
    return r.object.sha;
  }

  async snapshot(repo: RepoRef, ref: string): Promise<Snapshot> {
    const sha = await this.resolve(repo, ref);
    const tree = await this.req<{ tree: { path: string; type: string; sha: string }[]; truncated: boolean }>(
      `/repos/${repo.owner}/${repo.repo}/git/trees/${sha}?recursive=1`,
    );
    // monorepo: read the system's folder as if it were the repo root
    const prefix = repo.dir ? `${repo.dir}/` : '';
    const inDir = tree.tree.filter((t) => t.path.startsWith(prefix)).map((t) => ({ ...t, path: t.path.slice(prefix.length) }));
    const paths = new Set(inDir.map((t) => t.path));
    const blobs = inDir.filter((t) => t.type === 'blob' && t.path.startsWith('design/'));
    const files: Record<string, string> = {};
    await Promise.all(
      blobs.map(async (b) => {
        let text = this.blobs.get(b.sha);
        if (text === undefined) {
          const blob = await this.req<{ content: string; encoding: string }>(`/repos/${repo.owner}/${repo.repo}/git/blobs/${b.sha}`);
          text = blob.encoding === 'base64' ? decodeBase64(blob.content) : blob.content;
          this.blobs.set(b.sha, text);
        }
        files[b.path] = text;
      }),
    );
    return { files, paths, sha };
  }

  /** Browser: if a PR head has no DesignHub check yet (an agent pushed since the last review), ask the server to compute one. */
  async ensureCheck(target: Target): Promise<void> {
    if (target.kind !== 'pr' || !target.headSha || !target.number) return;
    const { owner, repo } = target.repo;
    const runs = await this.req<{ total_count: number }>(`/repos/${owner}/${repo}/commits/${target.headSha}/check-runs?check_name=${encodeURIComponent('DesignHub review')}`);
    if (runs.total_count) return;
    await this.fetchImpl('/api/review/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-DesignHub': '1' },
      body: JSON.stringify({ repo: { owner, repo }, number: target.number }),
    });
  }

  /** Browser: send the queued decisions; the server commits them as one commit and records the approval check. */
  async submit(target: Target, expectedSha: string, decisions: DecisionInput[]): Promise<SubmitResult> {
    const res = await this.fetchImpl('/api/review/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-DesignHub': '1' },
      body: JSON.stringify({ target: { ...target, repo: target.repo }, expectedSha, decisions }),
    });
    const data = (await res.json().catch(() => ({}))) as SubmitResult & { error?: string };
    if (!res.ok) throw new GitHubError(res.status, data.error ?? `submit failed (${res.status})`);
    return data;
  }

  /**
   * Server: one commit with all changes on the target branch, on top of `parent`. The ref update is not forced,
   * so if anyone pushed meanwhile GitHub refuses it and nothing is lost. Decisions on the default branch go to a new PR.
   */
  async commit(target: Target, changes: Changes, message: string, parentSha?: string): Promise<CommitResult> {
    if (!target.writable) throw new Error('this pull request comes from a fork; DesignHub cannot commit to it');
    const { owner, repo } = target.repo;
    const base = `/repos/${owner}/${repo}`;
    let branch = target.ref;
    let opened: Target | undefined;
    const head = parentSha ? { object: { sha: parentSha } } : await this.req<{ object: { sha: string } }>(`${base}/git/ref/heads/${encodeURIComponent(branch)}`);
    if (target.kind === 'branch') {
      branch = `designhub/review-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15).replace('T', '-')}`;
      await this.req(`${base}/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: head.object.sha }) });
    }
    const parent = await this.req<{ tree: { sha: string } }>(`${base}/git/commits/${head.object.sha}`);
    const tree = await this.req<{ sha: string }>(`${base}/git/trees`, {
      method: 'POST',
      body: JSON.stringify({
        base_tree: parent.tree.sha,
        // sha null deletes the path
        tree: Object.entries(changes).map(([path, content]) => ({ path: fromSystem(target.repo.dir ?? '', path), mode: '100644', type: 'blob', ...(content === null ? { sha: null } : { content }) })),
      }),
    });
    const commit = await this.req<{ sha: string }>(`${base}/git/commits`, {
      method: 'POST',
      body: JSON.stringify({ message, tree: tree.sha, parents: [head.object.sha] }),
    });
    await this.req(`${base}/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha, force: false }) });
    if (target.kind === 'branch') {
      const pr = await this.req<{ number: number; html_url: string; title: string; updated_at: string }>(`${base}/pulls`, {
        method: 'POST',
        body: JSON.stringify({ title: 'Design review decisions', head: branch, base: target.ref, body: `Decisions made in DesignHub Review by @${this.login ?? 'reviewer'}.` }),
      });
      opened = { repo: target.repo, kind: 'pr', ref: branch, number: pr.number, title: pr.title, baseRef: target.ref, writable: true, url: pr.html_url, updatedAt: pr.updated_at };
    }
    return { sha: commit.sha, ...(opened ? { target: opened } : {}) };
  }
}

function decodeBase64(b64: string): string {
  const bin = atob(b64.replace(/\n/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** Runs fn over items with at most `limit` calls in flight, keeping the input order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
