import { describe, expect, it } from 'vitest';
import { API, GitHubSource, mapLimit } from '../src/lib/github';
import type { Target } from '../src/lib/source';

type Call = { method: string; url: string; body?: unknown };

function mock(routes: Record<string, unknown>) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const path = url.replace('https://api.github.com', '');
    calls.push({ method, url: path, ...(init.body ? { body: JSON.parse(String(init.body)) } : {}) });
    const key = `${method} ${path}`;
    const hit = Object.entries(routes).find(([k]) => key.startsWith(k));
    if (!hit) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    return new Response(JSON.stringify(hit[1]), { status: 200 });
  }) as typeof fetch;
  return { f, calls };
}

const repo = { owner: 'o', repo: 'r', defaultBranch: 'main' };
const b64 = (s: string) => Buffer.from(s).toString('base64');

describe('GitHubSource', () => {
  it('retries a proxied read once after a 401, which a parallel token refresh can cause', async () => {
    let calls = 0;
    const f = (async () => (++calls === 1 ? new Response('{}', { status: 401 }) : Response.json({ login: 'me' }))) as typeof fetch;
    expect(await new GitHubSource({ fetch: f }).user()).toEqual({ login: 'me' });
    expect(calls).toBe(2);
    calls = 0;
    const always = (async () => { calls++; return new Response('{"message":"signed out"}', { status: 401 }); }) as typeof fetch;
    await expect(new GitHubSource({ fetch: always }).user()).rejects.toThrow('401');
    expect(calls).toBe(2);
  });
  it('reads only design/ blobs, decodes UTF-8 and caches by sha', async () => {
    const { f, calls } = mock({
      'GET /repos/o/r/git/ref/heads/main': { object: { sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' } },
      'GET /repos/o/r/git/trees/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa': { tree: [
        { path: 'design/brand.md', type: 'blob', sha: 's1' },
        { path: 'src/App.tsx', type: 'blob', sha: 's2' },
      ], truncated: false },
      'GET /repos/o/r/git/blobs/s1': { content: b64('# Brand \u2014 naïve'), encoding: 'base64' },
    });
    const gh = new GitHubSource({ token: 't', base: API, fetch: f });
    const s = await gh.snapshot(repo, 'main');
    expect(s.files).toEqual({ 'design/brand.md': '# Brand \u2014 naïve' });
    expect(s.sha).toBe('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(s.paths.has('src/App.tsx')).toBe(true);
    await gh.snapshot(repo, 'main');
    expect(calls.filter((c) => c.url.includes('/blobs/')).length).toBe(1);
  });

  it('commits all changes in one commit on the PR branch', async () => {
    const { f, calls } = mock({
      'GET /repos/o/r/git/ref/heads/agent%2Fx': { object: { sha: 'h1' } },
      'GET /repos/o/r/git/commits/h1': { tree: { sha: 't1' } },
      'POST /repos/o/r/git/trees': { sha: 't2' },
      'POST /repos/o/r/git/commits': { sha: 'c2' },
      'PATCH /repos/o/r/git/refs/heads/agent%2Fx': {},
    });
    const target: Target = { repo, kind: 'pr', ref: 'agent/x', number: 3, writable: true };
    const res = await new GitHubSource({ token: 't', base: API, fetch: f }).commit(target, { 'design/a.json': '{}\n', 'design/manifest.json': '{}' }, 'design: approve a');
    expect(res).toEqual({ sha: 'c2' });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET /repos/o/r/git/ref/heads/agent%2Fx',
      'GET /repos/o/r/git/commits/h1',
      'POST /repos/o/r/git/trees',
      'POST /repos/o/r/git/commits',
      'PATCH /repos/o/r/git/refs/heads/agent%2Fx',
    ]);
    expect((calls[2]!.body as { base_tree: string; tree: unknown[] }).tree).toHaveLength(2);
    expect(calls[3]!.body).toEqual({ message: 'design: approve a', tree: 't2', parents: ['h1'] });
  });

  it('commits on top of the reviewed sha without forcing the ref', async () => {
    const { f, calls } = mock({
      'GET /repos/o/r/git/commits/p1': { tree: { sha: 't1' } },
      'POST /repos/o/r/git/trees': { sha: 't2' },
      'POST /repos/o/r/git/commits': { sha: 'c2' },
      'PATCH /repos/o/r/git/refs/heads/x': {},
    });
    await new GitHubSource({ token: 't', base: API, fetch: f }).commit({ repo, kind: 'pr', ref: 'x', number: 1, writable: true }, { 'design/a': 'x' }, 'm', 'p1');
    expect(calls.some((c) => c.url.includes('/git/ref/heads/'))).toBe(false);
    expect(calls.at(-1)!.body).toEqual({ sha: 'c2', force: false });
  });

  it('browser mode reads through the proxy with no token', async () => {
    const seen: { url: string; auth: string | null }[] = [];
    const f = (async (url: string, init: RequestInit = {}) => {
      seen.push({ url, auth: new Headers(init.headers).get('Authorization') });
      return Response.json({ login: 'me' });
    }) as typeof fetch;
    await new GitHubSource({ fetch: f }).user();
    expect(seen).toEqual([{ url: '/api/github/user', auth: null }]);
  });

  it('opens a PR instead of writing to the default branch', async () => {
    const { f, calls } = mock({
      'GET /repos/o/r/git/ref/heads/main': { object: { sha: 'h1' } },
      'POST /repos/o/r/git/refs': {},
      'GET /repos/o/r/git/commits/h1': { tree: { sha: 't1' } },
      'POST /repos/o/r/git/trees': { sha: 't2' },
      'POST /repos/o/r/git/commits': { sha: 'c2' },
      'PATCH /repos/o/r/git/refs/heads/designhub': {},
      'POST /repos/o/r/pulls': { number: 9, html_url: 'u', title: 'Design review decisions', updated_at: 'x' },
    });
    const res = await new GitHubSource({ token: 't', base: API, fetch: f }).commit({ repo, kind: 'branch', ref: 'main', writable: true }, { 'design/a': 'x' }, 'm');
    expect(res.target).toMatchObject({ kind: 'pr', number: 9, baseRef: 'main' });
    expect(calls.some((c) => c.method === 'PATCH' && c.url.includes('/heads/main'))).toBe(false);
    expect((calls.find((c) => c.url === '/repos/o/r/pulls')!.body as { base: string }).base).toBe('main');
  });

  it('refuses fork PRs and surfaces API errors', async () => {
    const gh = new GitHubSource({ token: 't', base: API, fetch: mock({}).f });
    await expect(gh.commit({ repo, kind: 'pr', ref: 'x', writable: false }, {}, 'm')).rejects.toThrow(/fork/);
    await expect(gh.user()).rejects.toThrow(/404 Not Found/);
  });

  it('lists only repos with design/manifest.json and only PRs touching design/', async () => {
    const { f } = mock({
      'GET /user/installations/1/repositories': { repositories: [
        { name: 'r', owner: { login: 'o' }, default_branch: 'main' },
        { name: 'plain', owner: { login: 'o' }, default_branch: 'main' },
      ] },
      'GET /user/installations': { installations: [{ id: 1 }] },
      'GET /repos/o/r/contents/design/manifest.json': {},
      'GET /repos/o/r/pulls/1/files': [{ filename: 'design/tokens/color.tokens.json' }],
      'GET /repos/o/r/pulls/2/files': [{ filename: 'README.md' }],
      'GET /repos/o/r/pulls?': [
        { number: 1, title: 'a', html_url: 'u1', updated_at: '2', head: { ref: 'a', repo: { full_name: 'o/r' } }, base: { ref: 'main' } },
        { number: 2, title: 'b', html_url: 'u2', updated_at: '1', head: { ref: 'b', repo: { full_name: 'o/r' } }, base: { ref: 'main' } },
      ],
    });
    const gh = new GitHubSource({ token: 't', base: API, fetch: f });
    expect((await gh.access()).repos).toEqual([
      { name: 'o/plain', defaultBranch: 'main', systems: [] },
      { name: 'o/r', defaultBranch: 'main', systems: [repo] },
    ]);
    const ts = await gh.targets(repo);
    expect(ts.map((t) => `${t.kind}:${t.number ?? t.ref}`)).toEqual(['pr:1', 'branch:main']);
  });

  it('lists a repo whose design/ is only on an open pull request, without its default branch', async () => {
    const pr = (number: number, ref: string, from = 'o/r') => ({ number, title: ref, html_url: 'u', updated_at: String(number), head: { ref, sha: `sha-${ref}`, repo: { full_name: from } }, base: { ref: 'main' } });
    const { f, calls } = mock({
      'GET /user/installations/1/repositories': { repositories: [
        { name: 'r', owner: { login: 'o' }, default_branch: 'main', open_issues_count: 4 },
        { name: 'old', owner: { login: 'o' }, default_branch: 'main', archived: true, open_issues_count: 1 },
        { name: 'quiet', owner: { login: 'o' }, default_branch: 'main', open_issues_count: 0 },
      ] },
      'GET /user/installations': { installations: [{ id: 1, app_slug: 'designhub-review' }] },
      'GET /repos/o/r/pulls?': [pr(4, 'agent/design'), pr(3, 'fix'), pr(2, 'fork', 'x/r'), pr(1, 'dependabot/npm/a')],
      'GET /repos/o/r/git/trees/sha-agent/design': { tree: [{ path: 'design' }, { path: 'src' }] },
      'GET /repos/o/r/git/trees/sha-fix': { tree: [{ path: 'src' }] },
      'GET /repos/o/r/contents/design/manifest.json?ref=agent%2Fdesign': {},
    });
    const gh = new GitHubSource({ token: 't', base: API, fetch: f });
    const { repos, chooseUrl } = await gh.access();
    expect(chooseUrl).toBe('https://github.com/apps/designhub-review/installations/new');
    expect(repos).toEqual([
      { name: 'o/old', defaultBranch: 'main', systems: [], archived: true },
      { name: 'o/quiet', defaultBranch: 'main', systems: [] },
      { name: 'o/r', defaultBranch: 'main', systems: [{ ...repo, proposed: true }] },
    ]);
    expect(calls.some((c) => c.url.startsWith('/repos/o/quiet/pulls') || c.url.startsWith('/repos/o/old'))).toBe(false);
    expect((await gh.targets(repos[2]!.systems[0]!)).map((t) => `${t.kind}:${t.number ?? t.ref}`)).toEqual(['pr:4']);
    // a re-check reads only repos it hasn't seen
    calls.length = 0;
    expect((await gh.access(repos)).repos).toEqual(repos);
    expect(calls.map((c) => c.url)).toEqual(['/user/installations?per_page=100', '/user/installations/1/repositories?per_page=100&page=1']);
  });
});

describe('mapLimit', () => {
  it('keeps order and never runs more than the limit at once', async () => {
    let running = 0;
    let peak = 0;
    const out = await mapLimit([5, 1, 4, 2, 3, 0], 2, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, n));
      running--;
      return n * 10;
    });
    expect(out).toEqual([50, 10, 40, 20, 30, 0]);
    expect(peak).toBe(2);
  });
});
