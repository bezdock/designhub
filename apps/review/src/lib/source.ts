import type { DecisionInput, SubmitResult } from './review';

/** Where design files come from and where decisions are committed. GitHub in production, in-memory in demo mode. */

export interface RepoRef {
  owner: string;
  repo: string;
  defaultBranch: string;
  /** monorepo: the folder (from designhub.json) whose design/ this is; absent for a repo-root design/ */
  dir?: string;
  /** design/ exists only on open pull requests so far, as in a repo's first design pull request */
  proposed?: boolean;
}

/** One repo DesignHub can read, with the design systems found in it. */
export interface ReachedRepo {
  /** owner/name */
  name: string;
  defaultBranch: string;
  systems: RepoRef[];
  archived?: boolean;
}

export interface Access {
  repos: ReachedRepo[];
  /** the page on GitHub where a person chooses which repos the app can read, when GitHub names the app */
  chooseUrl?: string;
}

export interface Target {
  repo: RepoRef;
  kind: 'pr' | 'branch';
  /** branch name to read and commit to */
  ref: string;
  number?: number;
  title?: string;
  /** base branch for diffs (PRs only) */
  baseRef?: string;
  /** false for PRs from forks: we cannot commit there */
  writable: boolean;
  url?: string;
  updatedAt?: string;
  /** PR head commit, when listed */
  headSha?: string;
}

export interface CommitResult {
  sha: string;
  /** set when the commit had to open a new PR (decisions on the default branch) */
  target?: Target;
}

export interface Snapshot {
  /** commit sha the snapshot was read at (GitHub only) */
  sha?: string;
  files: Record<string, string>;
  /** every path in the repo at that ref, to check impl/screen links */
  paths: Set<string>;
}

export interface Source {
  readonly mode: 'github' | 'demo';
  user(): Promise<{ login: string }>;
  /** Every repo in reach. Repos in `known` are returned as they are, so a re-check only reads the new ones. */
  access(known?: ReachedRepo[]): Promise<Access>;
  targets(repo: RepoRef): Promise<Target[]>;
  snapshot(repo: RepoRef, ref: string): Promise<Snapshot>;
  /** Submit a batch of decisions made on the snapshot read at `expectedSha`, as one commit. */
  submit(target: Target, expectedSha: string, decisions: DecisionInput[]): Promise<SubmitResult>;
  /** Make sure the PR head carries a DesignHub review check (GitHub only). */
  ensureCheck?(target: Target): Promise<void>;
}

export const targetKey = (t: Pick<Target, 'kind' | 'ref' | 'number'>) => (t.kind === 'pr' ? `pr-${t.number}` : `branch-${t.ref}`);
export const repoKey = (r: Pick<RepoRef, 'owner' | 'repo' | 'dir'>) => `${r.owner}/${r.repo}${r.dir ? `/${r.dir}` : ''}`;
