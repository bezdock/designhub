import { generateKeyPairSync } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { readDesignFiles } from '@designhub/format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recheck, submit } from '../server/review';
import { SESSION_COOKIE, seal } from '../server/session';
import { FakeGitHub } from './fake-github';

const ROOT = resolve(import.meta.dirname, '../../../fixtures/sample');
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [relative(ROOT, join(d, f))]));
const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
const env = { GITHUB_CLIENT_ID: 'c', GITHUB_CLIENT_SECRET: 's', SESSION_SECRET: 'x'.repeat(40), GITHUB_APP_ID: '42', GITHUB_APP_PRIVATE_KEY: key };

let gh: FakeGitHub;
let cookie: string;
const BADGE = 'design/components/badge.contract.json';
const badge = (status: string, by = 'agent', extra: object = {}) => `${JSON.stringify({
  name: 'badge', anatomy: ['root', 'label'], props: { tone: ['neutral'] }, states: ['default'],
  tokens: { 'root.bg': '{color.surface.raised}', 'label.fg': '{color.text.default}' }, a11y: { role: 'status' }, rules: ['Short labels'],
  ...extra, $extensions: { designhub: { status, by } },
}, null, 2)}\n`;

beforeEach(async () => {
  gh = new FakeGitHub();
  const files = { ...Object.fromEntries(walk(ROOT).filter((p) => !p.startsWith('design/')).map((p) => [p, 'x'])), ...readDesignFiles(ROOT) };
  gh.branches.main = gh.commit(files, [], 'init');
  gh.branches['agent/badge'] = gh.branches.main;
  gh.push('agent/badge', { [BADGE]: badge('in_review') }, 'propose badge');
  gh.prs[7] = { head: 'agent/badge', base: 'main', title: 'Add badge' };
  vi.spyOn(globalThis, 'fetch').mockImplementation(gh.fetch);
  cookie = `${SESSION_COOKIE}=${await seal(env, { t: 'ghu_user', l: 'akhiakl' })}`;
});
afterEach(() => vi.restoreAllMocks());

const post = (path: string, body: object, headers: Record<string, string> = { Origin: 'https://x', 'X-DesignHub': '1' }) =>
  new Request(`https://x${path}`, { method: 'POST', headers: { ...headers, Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const repo = { owner: 'o', repo: 'r', defaultBranch: 'main' };
const pr = { repo, kind: 'pr', ref: 'agent/badge', number: 7 };
const lastRun = () => gh.runs.at(-1)!;

describe('review submit', () => {
  it('commits all decisions as one commit by the user and attests approvals in an app check run', async () => {
    const before = gh.head('agent/badge');
    const res = await submit(post('/api/review/submit', { target: pr, expectedSha: before, decisions: [{ id: BADGE, action: 'approve' }] }), env);
    const out = (await res.json()) as { sha: string; check: string };
    expect(res.status, JSON.stringify(out)).toBe(200);
    expect(gh.head('agent/badge')).toBe(out.sha);
    const c = gh.commits.get(out.sha)!;
    expect(c.parents).toEqual([before]);
    expect(c.message).toContain('Approved: component badge');
    expect(c.message).toContain('Reviewed in DesignHub by @akhiakl.');
    expect(JSON.parse(gh.filesAt(out.sha)[BADGE]!).$extensions.designhub).toEqual({ status: 'approved', by: 'akhiakl' });
    expect(out.check).toBe('success');
    expect(lastRun()).toMatchObject({ head_sha: out.sha, name: 'DesignHub review', conclusion: 'success' });
    expect(lastRun().output.text).toMatch(/designhub-attest .*badge\.contract\.json/);
  });

  it('refuses a stale review, a cross-site request, and an unknown item', async () => {
    const seen = gh.head('agent/badge');
    gh.push('agent/badge', { 'design/brand.md': '# changed\n' });
    let res = await submit(post('/api/review/submit', { target: pr, expectedSha: seen, decisions: [{ id: BADGE, action: 'approve' }] }), env);
    expect(res.status).toBe(409);
    res = await submit(post('/api/review/submit', { target: pr, expectedSha: gh.head('agent/badge'), decisions: [{ id: BADGE, action: 'approve' }] }, { Origin: 'https://evil' }), env);
    expect(res.status).toBe(403);
    res = await submit(post('/api/review/submit', { target: pr, expectedSha: gh.head('agent/badge'), decisions: [{ id: 'design/nope.json', action: 'approve' }] }), env);
    expect(res.status).toBe(409);
    expect(gh.runs).toEqual([]);
  });

  it('rejects with a note the agent can read, and the PR still needs review', async () => {
    const res = await submit(post('/api/review/submit', { target: pr, expectedSha: gh.head('agent/badge'), decisions: [{ id: BADGE, action: 'reject', note: 'Use a pill radius' }] }), env);
    const out = (await res.json()) as { sha: string; check: string };
    const files = gh.filesAt(out.sha);
    const note = Object.keys(files).find((p) => p.startsWith('design/reviews/') && p.endsWith('-badge.md'))!;
    expect(files[note]).toContain('Use a pill radius');
    expect(out.check).toBe('action_required');
  });
});

describe('team comments', () => {
  it('a teammate comments and resolves in the same review commit, under their own login', async () => {
    const res = await submit(post('/api/review/submit', { target: pr, expectedSha: gh.head('agent/badge'), decisions: [
      { id: 'comment:1', action: 'comment', on: 'ledger#balance', note: 'Make the balance the largest thing.' },
      { id: 'c-0002', action: 'resolve' },
    ] }), env);
    const out = (await res.json()) as { sha: string };
    expect(res.status, JSON.stringify(out)).toBe(200);
    const files = gh.filesAt(out.sha);
    expect(files['design/comments/c-0004.md']).toContain('on: ledger#balance\nstatus: open\nby: akhiakl');
    expect(files['design/comments/c-0002.md']).toMatch(/^status: resolved$/m);
    expect(gh.commits.get(out.sha)!.message).toContain('Commented: c-0004 on ledger#balance');
    const bad = await submit(post('/api/review/submit', { target: pr, expectedSha: gh.head('agent/badge'), decisions: [{ id: 'comment:2', action: 'comment', on: '<script>', note: 'x' }] }), env);
    expect(bad.status).toBe(400);
  });
});

describe('approval check', () => {
  it('fails an approval an agent wrote with the developer\'s identity', async () => {
    gh.push('agent/badge', { [BADGE]: badge('approved', 'akhiakl') }, 'approve badge\n\nReviewed in DesignHub by @akhiakl.');
    const res = await recheck(post('/api/review/check', { repo, number: 7 }), env);
    expect(await res.json()).toEqual({ check: 'failure' });
    expect(lastRun().output.summary).toContain('badge');
  });

  it('keeps earlier approvals across agent pushes, and catches edits to approved content', async () => {
    await submit(post('/api/review/submit', { target: pr, expectedSha: gh.head('agent/badge'), decisions: [{ id: BADGE, action: 'approve' }] }), env);
    // unrelated agent change: the badge approval still holds
    gh.push('agent/badge', { 'design/brand.md': `${gh.filesAt(gh.head('agent/badge'))['design/brand.md']}\nMore voice notes.\n` });
    expect(await (await recheck(post('/api/review/check', { repo, number: 7 }), env)).json()).toEqual({ check: 'success' });
    // the agent edits the approved badge but keeps its approved status
    gh.push('agent/badge', { [BADGE]: badge('approved', 'akhiakl', { rules: ['Short labels', 'sneaky'] }) });
    expect(await (await recheck(post('/api/review/check', { repo, number: 7 }), env)).json()).toEqual({ check: 'failure' });
  });

  it('only the app can post the check: a user token is refused by GitHub', async () => {
    const res = await gh.fetch('https://api.github.com/repos/o/r/check-runs', { method: 'POST', headers: { Authorization: 'Bearer ghu_user' }, body: JSON.stringify({ name: 'DesignHub review', head_sha: 'x' }) });
    expect(res.status).toBe(403);
  });
});

describe('review in a monorepo', () => {
  it('reads, commits and attests inside the system folder named in designhub.json', async () => {
    const mono = new FakeGitHub();
    const design = readDesignFiles(ROOT);
    const files: Record<string, string> = { 'designhub.json': JSON.stringify({ systems: ['apps/web', 'apps/admin'] }) };
    for (const d of ['apps/web', 'apps/admin']) for (const [p, v] of Object.entries(design)) files[`${d}/${p}`] = v;
    mono.branches.main = mono.commit(files, [], 'init');
    mono.branches['agent/badge'] = mono.branches.main;
    mono.push('agent/badge', { [`apps/admin/${BADGE}`]: badge('in_review') }, 'propose badge');
    mono.prs[7] = { head: 'agent/badge', base: 'main', title: 'Add badge' };
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(mono.fetch);
    const target = { ...pr, repo: { ...repo, dir: 'apps/admin' } };
    const before = mono.head('agent/badge');
    // the web system has no such item
    const wrong = await submit(post('/api/review/submit', { target: { ...pr, repo: { ...repo, dir: 'apps/web' } }, expectedSha: before, decisions: [{ id: BADGE, action: 'approve' }] }), env);
    expect(wrong.status).toBeGreaterThanOrEqual(400);
    const outside = await submit(post('/api/review/submit', { target: { ...pr, repo: { ...repo, dir: 'apps/other' } }, expectedSha: before, decisions: [{ id: BADGE, action: 'approve' }] }), env);
    expect(outside.status).toBe(400);
    const res = await submit(post('/api/review/submit', { target, expectedSha: before, decisions: [{ id: BADGE, action: 'approve' }] }), env);
    const out = (await res.json()) as { sha: string; check: string };
    expect(res.status, JSON.stringify(out)).toBe(200);
    expect(JSON.parse(mono.filesAt(out.sha)[`apps/admin/${BADGE}`]!).$extensions.designhub).toMatchObject({ status: 'approved' });
    expect(mono.filesAt(out.sha)[BADGE]).toBeUndefined();
    expect(out.check).toBe('success');
    expect(mono.runs.at(-1)!.output.text).toContain(`apps/admin/${BADGE}`);
    // a forged approval in the other system fails the check
    mono.push('agent/badge', { [`apps/web/${BADGE}`]: badge('approved', 'akhiakl') }, 'sneak');
    expect(await (await recheck(post('/api/review/check', { repo, number: 7 }), env)).json()).toEqual({ check: 'failure' });
  });
});
