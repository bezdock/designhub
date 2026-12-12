import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { designPaths, processEvent, slim } from '../server/events';
import { meterRateLimit } from '../server/proxy';
import { ingest, verifySignature } from '../server/webhook';
import { fakeD1 } from './fake-d1';

const SECRET = 'test-webhook-secret';
const sign = (body: string, secret = SECRET) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

let n = 0;
function delivery(event: string, payload: object, opts: { id?: string; sig?: string } = {}) {
  const body = JSON.stringify(payload);
  return new Request('https://designhub.example/api/webhooks/github', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', 'X-GitHub-Event': event, 'X-GitHub-Delivery': opts.id ?? `d-${++n}`,
      'X-Hub-Signature-256': opts.sig ?? sign(body),
    },
    body,
  });
}

const push = {
  ref: 'refs/heads/main', after: 'a'.repeat(40), installation: { id: 7 },
  repository: { id: 1, full_name: 'acme/site', default_branch: 'main', private: true },
  commits: [
    { message: 'secret plans', author: { email: 'x@acme.dev' }, added: ['design/tokens.json'], modified: ['src/app.ts'], removed: [] },
    { added: [], modified: ['packages/ui/design/button.json', 'design/tokens.json'], removed: ['README.md'] },
  ],
};

describe('verifySignature', () => {
  const body = new TextEncoder().encode('{"a":1}');
  it('accepts the right HMAC and rejects anything else', async () => {
    expect(await verifySignature(SECRET, body, sign('{"a":1}'))).toBe(true);
    expect(await verifySignature(SECRET, body, sign('{"a":2}'))).toBe(false);
    expect(await verifySignature(SECRET, body, sign('{"a":1}', 'other'))).toBe(false);
    expect(await verifySignature(SECRET, body, sign('{"a":1}').replace('sha256=', 'sha1='))).toBe(false);
    expect(await verifySignature(SECRET, body, 'sha256=nothex')).toBe(false);
    expect(await verifySignature(SECRET, body, null)).toBe(false);
    expect(await verifySignature('', body, sign('{"a":1}', ''))).toBe(false);
  });
});

describe('slim', () => {
  it('keeps only what DesignHub needs from a push', () => {
    expect(designPaths(push)).toEqual(['design/tokens.json', 'packages/ui/design/button.json']);
    const m = slim('push', 'd1', push, '2026-12-12T00:00:00.000Z');
    expect(m).toEqual({
      delivery: 'd1', event: 'push', receivedAt: '2026-12-12T00:00:00.000Z', installation: 7, repo: 'acme/site',
      data: { ref: 'refs/heads/main', after: 'a'.repeat(40), default_branch: 'main', design_paths: 2 },
    });
    expect(JSON.stringify(m)).not.toMatch(/secret plans|x@acme\.dev/);
  });
});

describe('ingest', () => {
  it('queues a signed delivery once and answers 202', async () => {
    const { d1, rows } = fakeD1();
    const send = vi.fn(async () => {});
    const env = { GITHUB_WEBHOOK_SECRET: SECRET, DB: d1, WEBHOOKS: { send } as unknown as Queue };
    const first = await ingest(delivery('push', push, { id: 'same' }), env);
    expect(first.status).toBe(202);
    expect(await first.json()).toEqual({ status: 'queued' });
    const again = await ingest(delivery('push', push, { id: 'same' }), env);
    expect(await again.json()).toEqual({ status: 'duplicate' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toMatchObject({ delivery: 'same', event: 'push', repo: 'acme/site' });
    expect(rows('SELECT delivery_id, status FROM webhook_deliveries')).toEqual([{ delivery_id: 'same', status: 'received' }]);
  });

  it('forgets a delivery it could not queue, so GitHub can redeliver it', async () => {
    const { d1, rows } = fakeD1();
    const send = vi.fn().mockRejectedValueOnce(new Error('queue down')).mockResolvedValue(undefined);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const env = { GITHUB_WEBHOOK_SECRET: SECRET, DB: d1, WEBHOOKS: { send } as unknown as Queue };
    expect((await ingest(delivery('push', push, { id: 'retry' }), env)).status).toBe(503);
    expect(rows('SELECT delivery_id FROM webhook_deliveries')).toEqual([]);
    expect(await (await ingest(delivery('push', push, { id: 'retry' }), env)).json()).toEqual({ status: 'queued' });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('refuses a bad signature, and anything without the secret', async () => {
    const env = { GITHUB_WEBHOOK_SECRET: SECRET };
    expect((await ingest(delivery('push', push, { sig: sign('{}') }), env)).status).toBe(401);
    expect((await ingest(delivery('push', push), {})).status).toBe(503);
  });

  it('answers ping, ignores other events and drops everything when switched off', async () => {
    const env = { GITHUB_WEBHOOK_SECRET: SECRET };
    expect((await ingest(delivery('ping', { zen: 'hi' }), env)).status).toBe(200);
    expect(await (await ingest(delivery('issues', {}), env)).json()).toEqual({ status: 'ignored' });
    const off = { ...env, FLAGS: { get: async (k: string) => (k === 'DISABLE_WEBHOOK_INGEST' ? '1' : null) } as unknown as KVNamespace };
    const { resetFlagCache } = await import('../server/flags');
    resetFlagCache();
    expect(await (await ingest(delivery('push', push), off)).json()).toEqual({ status: 'dropped' });
    resetFlagCache();
  });

  it('processes inline after the response when no queue is bound', async () => {
    const { d1, rows } = fakeD1();
    const pending: Promise<unknown>[] = [];
    const res = await ingest(delivery('push', push, { id: 'inline' }), { GITHUB_WEBHOOK_SECRET: SECRET, DB: d1 }, (p) => pending.push(p));
    expect(res.status).toBe(202);
    await Promise.all(pending);
    expect(rows('SELECT status FROM webhook_deliveries')).toEqual([{ status: 'processed' }]);
    expect(rows('SELECT repo, changed_paths FROM design_pushes')).toEqual([{ repo: 'acme/site', changed_paths: 2 }]);
  });

  it('still accepts deliveries when the D1 tables are missing', async () => {
    const broken = { prepare: () => ({ bind: () => ({ run: async () => { throw new Error('no such table: webhook_deliveries'); } }) }) } as unknown as D1Database;
    const send = vi.fn(async () => {});
    const res = await ingest(delivery('push', push), { GITHUB_WEBHOOK_SECRET: SECRET, DB: broken, WEBHOOKS: { send } as unknown as Queue });
    expect(await res.json()).toEqual({ status: 'queued' });
  });
});

describe('processEvent', () => {
  const install = (action: string, extra: object = {}) => slim('installation', `i-${action}-${++n}`, {
    action, installation: { id: 9, account: { login: 'acme', type: 'Organization' }, repository_selection: 'selected' },
    repositories: [{ id: 1, full_name: 'acme/site', private: true }, { id: 2, full_name: 'acme/docs', private: false }], ...extra,
  });

  it('tracks installations and their repos, and is safe to replay', async () => {
    const { d1, rows } = fakeD1();
    const env = { DB: d1 };
    const created = install('created');
    await processEvent(env, created);
    await processEvent(env, created);
    expect(rows('SELECT id, account_login, deleted_at FROM installations')).toEqual([{ id: 9, account_login: 'acme', deleted_at: null }]);
    expect(rows('SELECT full_name FROM installation_repos ORDER BY repo_id')).toEqual([{ full_name: 'acme/site' }, { full_name: 'acme/docs' }]);

    await processEvent(env, slim('installation_repositories', 'r1', {
      action: 'removed', installation: { id: 9 }, repositories_added: [{ id: 3, full_name: 'acme/app' }], repositories_removed: [{ id: 2, full_name: 'acme/docs' }],
    }));
    expect(rows('SELECT full_name FROM installation_repos ORDER BY repo_id')).toEqual([{ full_name: 'acme/site' }, { full_name: 'acme/app' }]);

    await processEvent(env, install('suspend'));
    expect(rows('SELECT suspended_at IS NOT NULL AS s FROM installations')).toEqual([{ s: 1 }]);
    await processEvent(env, install('deleted'));
    expect(rows('SELECT deleted_at IS NOT NULL AS d FROM installations')).toEqual([{ d: 1 }]);
    expect(rows('SELECT COUNT(*) AS c FROM installation_repos')).toEqual([{ c: 0 }]);
  });

  it('skips pushes that change nothing under design/', async () => {
    const { d1, rows } = fakeD1();
    await processEvent({ DB: d1 }, slim('push', 'p', { ...push, commits: [{ added: ['src/a.ts'], modified: [], removed: [] }] }));
    expect(rows('SELECT COUNT(*) AS c FROM design_pushes')).toEqual([{ c: 0 }]);
  });
});

describe('meterRateLimit', () => {
  const res = (limit: string, remaining: string) => new Response(null, { headers: { 'x-ratelimit-limit': limit, 'x-ratelimit-remaining': remaining } });
  it('warns only below 15% of the budget', () => {
    const lines: string[] = [];
    meterRateLimit(res('5000', '800'), 'repos/acme/site/pulls', (l) => lines.push(l));
    expect(lines).toEqual([]);
    meterRateLimit(res('5000', '700'), 'repos/acme/site/pulls', (l) => lines.push(l));
    expect(JSON.parse(lines[0]!)).toMatchObject({ level: 'warn', errorCode: 'github_rate_limit_low', rateRemaining: 700, resource: 'repos' });
    meterRateLimit(new Response(null), 'user', (l) => lines.push(l));
    expect(lines).toHaveLength(1);
  });
});
