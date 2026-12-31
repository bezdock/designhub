import { asImportedFile, IMPORT_PATH } from './importLink';
import { type DecisionInput, prepareReview, type SubmitResult } from './review';
import { applyChanges, type Changes } from '@designhub/format/core';
import type { Access, CommitResult, RepoRef, Snapshot, Source, Target } from './source';

const raw = import.meta.glob('../../../../fixtures/sample/**/*', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const PREFIX = '../../../../fixtures/sample/';

/** The sample fixture as the base branch. */
export function fixtureFiles(): { files: Record<string, string>; paths: Set<string> } {
  const files: Record<string, string> = {};
  const paths = new Set<string>();
  for (const [k, v] of Object.entries(raw)) {
    const p = k.slice(PREFIX.length);
    paths.add(p);
    if (p.startsWith('design/')) files[p] = v;
  }
  return { files, paths };
}

/** A stable, git-looking short sha for a demo commit (FNV-1a, not a real git hash). */
function shortSha(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0').slice(0, 7);
}

const j = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;

/** What main holds in the demo: the sample with every proposal and draft already approved, so the pull request is the only thing waiting. */
function demoBase(files: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [p, t] of Object.entries(files)) {
    out[p] = t.replace(/^(\s*status) (?:in_review|draft) by=\S+/m, '$1 approved by=reviewer')
      .replace(/"status": "(?:in_review|draft)",(\s*)"by": "[^"]*"/g, '"status": "approved",$1"by": "reviewer"')
      .replace(/"status": ?"(?:in_review|draft)"/g, '"status": "approved"')
      .replace(/^status: (?:in_review|draft)$/m, 'status: approved');
  }
  return out;
}

/** The six items the agent's pull request puts up for review: five app screens and the cta, with the balance label named per the review comment. */
const PROPOSED = ['welcome', 'ledger', 'add-entry', 'settings', 'new-ledger'];

function demoHead(base: Record<string, string>): Record<string, string> {
  const files = { ...base };
  for (const id of PROPOSED) {
    const p = `design/screens/${id}.screen`;
    files[p] = files[p]!.replace(/^(\s*status) \S+ by=\S+/m, '$1 in_review by=agent');
  }
  files['design/screens/ledger.screen'] = files['design/screens/ledger.screen']!.replace('color.text.muted "You are owed"', 'color.text.muted {.owed}');
  const ledger = JSON.parse(files['design/fixtures/ledger.json']!);
  ledger.default.owed = 'Ben and Chloe owe you';
  ledger.empty.owed = 'Nothing owed yet';
  files['design/fixtures/ledger.json'] = j(ledger);
  const cta = JSON.parse(files['design/components/cta.contract.json']!);
  cta.$extensions.designhub = { ...cta.$extensions.designhub, status: 'in_review', by: 'agent' };
  files['design/components/cta.contract.json'] = j(cta);
  return files;
}

export interface DemoCommit { sha: string; branch: string; message: string; paths: string[] }

/** In-memory source for trying the app and for e2e tests. Commits are kept in memory. */
export class DemoSource implements Source {
  readonly mode = 'demo' as const;
  readonly repo: RepoRef = { owner: 'demo', repo: 'ledgerline', defaultBranch: 'main' };
  readonly commits: DemoCommit[] = [];
  private branches: Record<string, Record<string, string>>;
  private paths: Set<string>;
  private seq = 0;
  private heads: Record<string, string> = {};

  /**
   * `imported`: a token file handed over from one of the free tools; it joins the sample pull request.
   * `all`: main keeps every proposal the sample has in review (variants, icons, tokens), for trying those flows.
   */
  constructor(opts: { imported?: Record<string, unknown>; all?: boolean } = {}) {
    const { files, paths } = fixtureFiles();
    this.paths = paths;
    const main = opts.all ? files : demoBase(files);
    const head = demoHead(main);
    if (opts.imported) head[IMPORT_PATH] = `${JSON.stringify(asImportedFile(opts.imported), null, 2)}\n`;
    this.branches = { main, 'agent/ledger-owed': head };
  }

  async user() { return { login: 'reviewer' }; }
  async access(): Promise<Access> { return { repos: [{ name: 'demo/ledgerline', defaultBranch: 'main', systems: [this.repo] }] }; }
  async targets(): Promise<Target[]> {
    return [
      { repo: this.repo, kind: 'pr', ref: 'agent/ledger-owed', number: 12, title: 'Name who owes you, and the screens around it', baseRef: 'main', writable: true, updatedAt: new Date(Date.now() - 12 * 60000).toISOString() },
      { repo: this.repo, kind: 'branch', ref: 'main', title: 'main', writable: true },
    ];
  }
  async snapshot(_repo: RepoRef, ref: string): Promise<Snapshot> {
    const files = this.branches[ref];
    if (!files) throw new Error(`no branch ${ref}`);
    return { sha: this.heads[ref] ?? 'demo', files: { ...files }, paths: new Set([...this.paths, ...Object.keys(files)]) };
  }
  /** Same rules as the server: one commit per review, refused if the branch moved since it was read. */
  async submit(target: Target, expectedSha: string, decisions: DecisionInput[]): Promise<SubmitResult> {
    const head = await this.snapshot(target.repo, target.ref);
    if (head.sha !== expectedSha) throw new Error('this branch changed since you opened it; reload');
    const p = prepareReview(head, decisions, (await this.user()).login, new Date().toISOString().slice(0, 10));
    const res = await this.commit(target, p.changes, p.message);
    return { ...res, check: 'demo' };
  }
  async commit(target: Target, changes: Changes, message: string): Promise<CommitResult> {
    let branch = target.ref;
    let opened: Target | undefined;
    if (target.kind === 'branch') {
      branch = `designhub/review-${++this.seq}`;
      this.branches[branch] = { ...this.branches[target.ref]! };
      opened = { repo: target.repo, kind: 'pr', ref: branch, number: 100 + this.seq, title: 'Design review decisions', baseRef: target.ref, writable: true };
    }
    this.branches[branch] = applyChanges(this.branches[branch]!, changes);
    const sha = shortSha(`${branch}\n${message}\n${this.commits.length}`);
    this.heads[branch] = sha;
    this.commits.push({ sha, branch, message, paths: Object.keys(changes).sort() });
    return { sha, ...(opened ? { target: opened } : {}) };
  }
}
