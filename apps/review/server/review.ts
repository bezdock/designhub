// POST /api/review/submit: commit a batch of review decisions as the signed-in user, then attest the approvals
// in a check run as the GitHub App. POST /api/review/check: re-evaluate a PR (after an agent pushed).
import { attestKey, type Attestations, itemHash } from '@designhub/format/core';
import { API, GitHubError, GitHubSource } from '../src/lib/github';
import { type DecisionInput, prepareReview, ReviewError } from '../src/lib/review';
import type { RepoRef, Target } from '../src/lib/source';
import type { AppEnv } from './app';
import { postReviewCheck } from './check';
import type { SiteEnv } from './site';
import { currentSession, json, sameOrigin, type SessionEnv } from './session';

export type ReviewEnv = SessionEnv & AppEnv & SiteEnv;
const NAME = /^[\w.-]{1,100}$/;

interface SubmitBody { target?: Partial<Target> & { repo?: Partial<RepoRef> }; expectedSha?: string; decisions?: DecisionInput[] }

const DIR = /^[\w.@-]+(?:\/[\w.@-]+)*$/;
function parseRepo(r: Partial<RepoRef> | undefined): RepoRef {
  if (!r || !NAME.test(String(r.owner)) || !NAME.test(String(r.repo))) throw new ReviewError(400, 'bad repo');
  if (r.dir !== undefined && r.dir !== '' && (!DIR.test(String(r.dir)) || String(r.dir).split('/').some((s) => s === '.' || s === '..'))) throw new ReviewError(400, 'bad system folder');
  return { owner: r.owner!, repo: r.repo!, defaultBranch: String(r.defaultBranch ?? ''), ...(r.dir ? { dir: r.dir } : {}) };
}

async function guard(request: Request, env: ReviewEnv) {
  if (request.method !== 'POST') throw new ReviewError(405, 'POST only');
  if (!sameOrigin(request)) throw new ReviewError(403, 'forbidden');
  const { session, cookies = [] } = await currentSession(request, env);
  if (!session) throw Object.assign(new ReviewError(401, 'signed out'), { cookies });
  return { session, cookies };
}

const fail = (e: unknown) => {
  const cookies = (e as { cookies?: string[] }).cookies ?? [];
  if (e instanceof ReviewError || e instanceof GitHubError) return json({ error: e.message }, e.status, cookies);
  return json({ error: (e as Error).message ?? 'failed' }, 500, cookies);
};

export async function submit(request: Request, env: ReviewEnv): Promise<Response> {
  try {
    const { session, cookies } = await guard(request, env);
    const body = (await request.json().catch(() => ({}))) as SubmitBody;
    const repo = parseRepo(body.target?.repo);
    const expected = String(body.expectedSha ?? '');
    if (!/^[0-9a-f]{40}$/.test(expected)) throw new ReviewError(400, 'expectedSha must be a commit sha');
    const user = new GitHubSource({ token: session.t, base: API, login: session.l });
    const base = `/repos/${repo.owner}/${repo.repo}`;

    // Re-derive the target from GitHub; never trust the client's idea of it.
    let target: Target;
    if (body.target?.kind === 'pr') {
      const n = Number(body.target.number);
      const pr = await user.req<{ state: string; head: { ref: string; repo: { full_name: string } | null }; base: { ref: string }; title: string; html_url: string }>(`${base}/pulls/${n}`);
      if (pr.state !== 'open') throw new ReviewError(409, `PR #${n} is ${pr.state}`);
      target = { repo, kind: 'pr', ref: pr.head.ref, number: n, baseRef: pr.base.ref, title: pr.title, url: pr.html_url, writable: pr.head.repo?.full_name === `${repo.owner}/${repo.repo}` };
    } else {
      const r = await user.req<{ default_branch: string }>(base);
      target = { repo: { ...repo, defaultBranch: r.default_branch }, kind: 'branch', ref: r.default_branch, writable: true };
    }
    if (!target.writable) throw new ReviewError(409, 'this pull request comes from a fork; DesignHub cannot commit to it');

    const current = await user.resolve(repo, target.ref);
    if (current !== expected) throw new ReviewError(409, 'the branch changed since you opened it; reload to see the new commits');
    if (repo.dir && !(await user.systems(repo, expected)).includes(repo.dir)) throw new ReviewError(400, `${repo.dir} is not listed in designhub.json`);
    const head = await user.snapshot(repo, expected);
    const prepared = prepareReview(head, body.decisions ?? [], session.l, new Date().toISOString().slice(0, 10));
    let res;
    try {
      res = await user.commit(target, prepared.changes, prepared.message, expected);
    } catch (e) {
      if (e instanceof GitHubError && e.status === 422) throw new ReviewError(409, 'the branch changed while saving; reload and submit again');
      throw e;
    }
    const fresh: Attestations = {};
    for (const it of prepared.approved) fresh[attestKey(repo.dir ?? '', it.id)] = await itemHash(prepared.files, it);
    const prNumber = res.target?.number ?? target.number!;
    let check: string;
    try {
      check = await postReviewCheck(env, repo, prNumber, { sha: res.sha, fresh, reviewer: session.l });
    } catch (e) {
      check = `error: ${(e as Error).message}`;
    }
    return json({ sha: res.sha, ...(res.target ? { target: res.target } : {}), check }, 200, cookies);
  } catch (e) {
    return fail(e);
  }
}

/** Re-run the check at a PR's current head. Any signed-in user who can read the PR may ask; the result is computed, not asserted. */
export async function recheck(request: Request, env: ReviewEnv): Promise<Response> {
  try {
    const { session, cookies } = await guard(request, env);
    const body = (await request.json().catch(() => ({}))) as { repo?: Partial<RepoRef>; number?: number };
    const repo = parseRepo(body.repo);
    const n = Number(body.number);
    if (!Number.isInteger(n) || n < 1) throw new ReviewError(400, 'bad PR number');
    // the user must be able to see the PR
    await new GitHubSource({ token: session.t, base: API }).req(`/repos/${repo.owner}/${repo.repo}/pulls/${n}`);
    return json({ check: await postReviewCheck(env, repo, n) }, 200, cookies);
  } catch (e) {
    return fail(e);
  }
}
