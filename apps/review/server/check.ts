// The "DesignHub review" check run: computed from the PR's design/ files and the attestations in earlier
// DesignHub check runs, posted under the GitHub App's identity. Make it a required check on main.
import { type Attestations, CHECK_NAME, checkOutput, evaluateSystems, fromSystem, parseAttestations } from '@designhub/format/core';
import { API, GitHubSource } from '../src/lib/github';
import type { RepoRef } from '../src/lib/source';
import { appPath, siteUrl, type SiteEnv } from './site';
import { type AppEnv, appConfigured, installationToken } from './app';

type Fetch = typeof fetch;
interface PR { number: number; state: string; head: { sha: string; ref: string }; base: { sha: string; ref: string } }
interface CheckRun { app: { id: number } | null; output: { text: string | null } }

/** Attestations from DesignHub check runs on the PR's review commits (the ones whose message carries the review trailer). */
async function collect(gh: GitHubSource, repo: RepoRef, number: number, appId: string): Promise<Attestations> {
  const base = `/repos/${repo.owner}/${repo.repo}`;
  const commits: { sha: string; commit: { message: string } }[] = [];
  for (let page = 1; page <= 3; page++) {
    const batch = await gh.req<typeof commits>(`${base}/pulls/${number}/commits?per_page=100&page=${page}`);
    commits.push(...batch);
    if (batch.length < 100) break;
  }
  const out: Attestations = {};
  for (const c of commits.filter((x) => x.commit.message.includes('Reviewed in DesignHub by @'))) {
    const runs = await gh.req<{ check_runs: CheckRun[] }>(`${base}/commits/${c.sha}/check-runs?check_name=${encodeURIComponent(CHECK_NAME)}&filter=all&app_id=${appId}`);
    // only runs created by this app count; anything else could have been written by anyone
    for (const r of runs.check_runs) if (String(r.app?.id) === String(appId)) Object.assign(out, parseAttestations(r.output.text));
  }
  return out;
}

/**
 * Evaluate the PR at its current head (or at `sha`, a commit DesignHub just created) and post the check run.
 * `fresh` are attestations for approvals made in this request, keyed by item id, hashed at `sha`.
 */
export async function postReviewCheck(env: AppEnv & SiteEnv, repo: RepoRef, number: number, opts: { sha?: string; fresh?: Attestations; reviewer?: string; fetch?: Fetch } = {}): Promise<string> {
  if (!appConfigured(env)) return 'not_configured';
  const token = await installationToken(env, repo.owner, repo.repo, opts.fetch);
  const gh = new GitHubSource({ token, base: API, ...(opts.fetch ? { fetch: opts.fetch } : {}) });
  const pr = await gh.req<PR>(`/repos/${repo.owner}/${repo.repo}/pulls/${number}`);
  const sha = opts.sha ?? pr.head.sha;
  // every design system in the repo (designhub.json at head), read with repo-relative paths
  const root = { owner: repo.owner, repo: repo.repo, defaultBranch: repo.defaultBranch };
  const dirs = await gh.systems(root, sha);
  const read = async (ref: string) => {
    const files: Record<string, string> = {};
    for (const dir of dirs) {
      const snap = await gh.snapshot({ ...root, ...(dir ? { dir } : {}) }, ref);
      for (const [p, v] of Object.entries(snap.files)) files[fromSystem(dir, p)] = v;
    }
    return files;
  };
  const [head, base, attest] = await Promise.all([read(sha), read(pr.base.sha), collect(gh, repo, number, env.GITHUB_APP_ID!)]);
  const result = await evaluateSystems(dirs, base, head, { ...attest, ...opts.fresh });
  await gh.req(`/repos/${repo.owner}/${repo.repo}/check-runs`, {
    method: 'POST',
    body: JSON.stringify({
      name: CHECK_NAME, head_sha: sha, status: 'completed', conclusion: result.conclusion,
      details_url: `${siteUrl(env)}${appPath(env)}?repo=${encodeURIComponent(`${repo.owner}/${repo.repo}`)}&pr=${number}`,
      output: checkOutput(result, opts.reviewer),
    }),
  });
  return result.conclusion;
}
