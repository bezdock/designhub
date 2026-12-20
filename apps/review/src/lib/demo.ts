import { asImportedFile, IMPORT_PATH } from './importLink';
import { type DecisionInput, prepareReview, type SubmitResult } from './review';
import { applyChanges, type Changes } from '@designhub/format/core';
import type { CommitResult, RepoRef, Snapshot, Source, Target } from './source';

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

/** A pull request an agent might open: the balance label named per review, new badge, card fixed per review, a moss tweak, a new icon. */
function demoHead(base: Record<string, string>): Record<string, string> {
  const files = { ...base };
  files['design/screens/ledger.screen'] = files['design/screens/ledger.screen']!.replace('color.text.muted "You are owed"', 'color.text.muted {.owed}');
  const ledger = JSON.parse(files['design/fixtures/ledger.json']!);
  ledger.default.owed = 'Ben and Chloe owe you';
  ledger.empty.owed = 'Nothing owed yet';
  files['design/fixtures/ledger.json'] = j(ledger);
  const card = JSON.parse(files['design/components/card.contract.json']!);
  card.tokens['root.border'] = '{color.border.default}';
  card.$extensions.designhub = { status: 'in_review', by: 'agent', note: card.$extensions.designhub.note };
  files['design/components/card.contract.json'] = j(card);
  files['design/components/badge.contract.json'] = j({
    name: 'badge',
    description: 'Short status label on a ledger row.',
    anatomy: ['root', 'label'],
    props: { tone: ['neutral', 'danger'] },
    states: ['default'],
    tokens: {
      'root.bg': '{color.surface.raised}', 'neutral.label.fg': '{color.text.muted}', 'danger.label.fg': '{color.danger}',
      'label.type': '{type.label.md}', 'root.radius': '{radius.control}', 'root.padding-x': '{space.inset.control}',
    },
    rules: ['Text only, no icons', 'Never more than one badge per row'],
    $extensions: { designhub: { status: 'in_review', by: 'agent' } },
  });
  const color = JSON.parse(files['design/tokens/color.tokens.json']!);
  color.color.moss['600'] = {
    $value: { colorSpace: 'oklch', components: [0.46, 0.105, 162] },
    $description: 'Slightly deeper so white labels clear APCA 75.',
    $extensions: { designhub: { status: 'in_review', by: 'agent' } },
  };
  files['design/tokens/color.tokens.json'] = j(color);
  files['design/icons/minus.svg'] =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><metadata>{"designhub":{"status":"in_review","by":"agent"},"tags":["collapse","remove"]}</metadata><path d="M5 12h14"/></svg>\n';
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

  /** `imported`: a token file handed over from one of the free tools; it joins the sample pull request. */
  constructor(opts: { imported?: Record<string, unknown> } = {}) {
    const { files, paths } = fixtureFiles();
    this.paths = paths;
    const head = demoHead(files);
    if (opts.imported) head[IMPORT_PATH] = `${JSON.stringify(asImportedFile(opts.imported), null, 2)}\n`;
    this.branches = { main: files, 'agent/ledger-badges': head };
  }

  async user() { return { login: 'reviewer' }; }
  async repos() { return [this.repo]; }
  async targets(): Promise<Target[]> {
    return [
      { repo: this.repo, kind: 'pr', ref: 'agent/ledger-badges', number: 12, title: 'Name who owes you, add a badge, fix the card border', baseRef: 'main', writable: true, updatedAt: new Date(Date.now() - 12 * 60000).toISOString() },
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
