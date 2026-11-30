import type { CommitResult, RepoRef, Snapshot, Source, Target } from './source';

const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Fetch = typeof fetch;

/** Minimal GitHub REST client: only the calls the review app needs. */
export class GitHubSource implements Source {
  readonly mode = 'github' as const;
  private blobs = new Map<string, string>();
  private login?: string;

  constructor(private token: string, private fetchImpl: Fetch = (...a) => fetch(...a)) {}

  private async req<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await this.fetchImpl(path.startsWith('http') ? path : `${API}${path}`, {
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${this.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    });
    if (!res.ok) {
      let msg = res.statusText;
      try { msg = ((await res.json()) as { message?: string }).message ?? msg; } catch { /* keep statusText */ }
      throw new GitHubError(res.status, `${init.method ?? 'GET'} ${path}: ${res.status} ${msg}`);
    }
    return (res.status === 204 ? undefined : await res.json()) as T;
  }

  async user() {
    const u = await this.req<{ login: string }>('/user');
    this.login = u.login;
    return u;
  }

  /** Repos this token can reach that contain design/manifest.json. */
  async repos(): Promise<RepoRef[]> {
    type Repo = { name: string; owner: { login: string }; default_branch: string; archived?: boolean };
    let all: Repo[] = [];
    try {
      const inst = await this.req<{ installations: { id: number }[] }>('/user/installations?per_page=100');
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
    if (!all.length) all = await this.req<Repo[]>('/user/repos?per_page=100&sort=pushed');
    const live = all.filter((r) => !r.archived);
    const checks = await Promise.all(
      live.map(async (r) => {
        try {
          await this.req(`/repos/${r.owner.login}/${r.name}/contents/design/manifest.json?ref=${encodeURIComponent(r.default_branch)}`);
          return { owner: r.owner.login, repo: r.name, defaultBranch: r.default_branch };
        } catch {
          return undefined;
        }
      }),
    );
    return checks.filter((x): x is RepoRef => !!x).sort((a, b) => `${a.owner}/${a.repo}`.localeCompare(`${b.owner}/${b.repo}`));
  }

  /** Open PRs that touch design/, plus the default branch. */
  async targets(repo: RepoRef): Promise<Target[]> {
    type PR = { number: number; title: string; html_url: string; updated_at: string; head: { ref: string; repo: { full_name: string } | null }; base: { ref: string } };
    const prs = await this.req<PR[]>(`/repos/${repo.owner}/${repo.repo}/pulls?state=open&per_page=50&sort=updated&direction=desc`);
    const out: Target[] = [];
    await Promise.all(
      prs.map(async (pr) => {
        const files = await this.req<{ filename: string }[]>(`/repos/${repo.owner}/${repo.repo}/pulls/${pr.number}/files?per_page=100`);
        if (!files.some((f) => f.filename.startsWith('design/'))) return;
        out.push({
          repo, kind: 'pr', ref: pr.head.ref, number: pr.number, title: pr.title, baseRef: pr.base.ref,
          writable: pr.head.repo?.full_name === `${repo.owner}/${repo.repo}`, url: pr.html_url, updatedAt: pr.updated_at,
        });
      }),
    );
    out.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
    out.push({ repo, kind: 'branch', ref: repo.defaultBranch, title: repo.defaultBranch, writable: true });
    return out;
  }

  async snapshot(repo: RepoRef, ref: string): Promise<Snapshot> {
    const tree = await this.req<{ tree: { path: string; type: string; sha: string }[]; truncated: boolean }>(
      `/repos/${repo.owner}/${repo.repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
    );
    const paths = new Set(tree.tree.map((t) => t.path));
    const blobs = tree.tree.filter((t) => t.type === 'blob' && t.path.startsWith('design/'));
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
    return { files, paths };
  }

  /** One commit with all changes on the target branch. Decisions on the default branch go to a new PR. */
  async commit(target: Target, changes: Record<string, string>, message: string): Promise<CommitResult> {
    if (!target.writable) throw new Error('this pull request comes from a fork; DesignHub cannot commit to it');
    const { owner, repo } = target.repo;
    const base = `/repos/${owner}/${repo}`;
    let branch = target.ref;
    let opened: Target | undefined;
    const head = await this.req<{ object: { sha: string } }>(`${base}/git/ref/heads/${encodeURIComponent(branch)}`);
    if (target.kind === 'branch') {
      branch = `designhub/review-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15).replace('T', '-')}`;
      await this.req(`${base}/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: head.object.sha }) });
    }
    const parent = await this.req<{ tree: { sha: string } }>(`${base}/git/commits/${head.object.sha}`);
    const tree = await this.req<{ sha: string }>(`${base}/git/trees`, {
      method: 'POST',
      body: JSON.stringify({
        base_tree: parent.tree.sha,
        tree: Object.entries(changes).map(([path, content]) => ({ path, mode: '100644', type: 'blob', content })),
      }),
    });
    const commit = await this.req<{ sha: string }>(`${base}/git/commits`, {
      method: 'POST',
      body: JSON.stringify({ message, tree: tree.sha, parents: [head.object.sha] }),
    });
    await this.req(`${base}/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha }) });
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

export function decodeBase64(b64: string): string {
  const bin = atob(b64.replace(/\n/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
