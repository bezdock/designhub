import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequest as middleware } from '../functions/_middleware';
import { onRequestGet as cfHealth } from '../functions/api/health';
import { clientError } from '../server/client-error';
import { ALL_OFF, gate, readFlags, resetFlagCache, withBanner } from '../server/flags';
import { observe, redact } from '../server/log';
import { APP_VERSION } from '../server/version';

const kv = (values: Record<string, string>, fail = false) => ({
  get: vi.fn(async (k: string) => { if (fail) throw new Error('kv down'); return values[k] ?? null; }),
}) as unknown as KVNamespace;
const d1 = (fail = false) => ({ prepare: () => ({ first: async () => { if (fail) throw new Error('d1 down'); return { 1: 1 }; } }) }) as unknown as D1Database;
type MwCtx = Parameters<typeof middleware>[0];
const run = (url: string, init: RequestInit = {}, env: object = {}, next = () => Promise.resolve(new Response('ok'))) =>
  middleware({ request: new Request(url, init), next, env } as unknown as MwCtx) as Promise<Response>;

beforeEach(() => resetFlagCache());
afterEach(() => vi.restoreAllMocks());

describe('kill switches', () => {
  it('are all off without a KV binding or when KV fails', async () => {
    expect(await readFlags(undefined)).toEqual(ALL_OFF);
    expect(await readFlags({ FLAGS: kv({}, true) })).toEqual(ALL_OFF);
  });
  it('read the four keys and cache them for 30 seconds', async () => {
    const ns = kv({ GLOBAL_READ_ONLY: 'true', MAINTENANCE_BANNER: '  Upgrading at 18:00 UTC  ', DISABLE_NEW_SIGNUPS: '0' });
    const f = await readFlags({ FLAGS: ns }, 1000);
    expect(f).toEqual({ readOnly: true, banner: 'Upgrading at 18:00 UTC', noNewSignins: false, noWebhooks: false });
    await readFlags({ FLAGS: ns }, 20_000);
    expect(ns.get).toHaveBeenCalledTimes(4);
    await readFlags({ FLAGS: ns }, 40_000);
    expect(ns.get).toHaveBeenCalledTimes(8);
  });
  it('read-only blocks every write to GitHub and nothing else', async () => {
    const flags = { ...ALL_OFF, readOnly: true };
    for (const path of ['/api/review/submit', '/api/review/check', '/api/setup/convert', '/api/github/repos/a/b/contents/x']) {
      const res = gate(new Request(`https://x${path}`, { method: 'POST' }), flags);
      expect(res?.status, path).toBe(503);
      expect(((await res!.json()) as { code: string }).code).toBe('read_only');
    }
    expect(gate(new Request('https://x/api/github/repos/a/b'), flags)).toBeUndefined();
    expect(gate(new Request('https://x/api/auth/logout', { method: 'POST' }), flags)).toBeUndefined();
  });
  it('paused sign-ups send new sign-ins back with a message', () => {
    const res = gate(new Request('https://x/api/auth/login'), { ...ALL_OFF, noNewSignins: true });
    expect(res?.headers.get('Location')).toBe('https://x/?signin#auth_error=signins_paused');
    expect(gate(new Request('https://x/api/session'), { ...ALL_OFF, noNewSignins: true })).toBeUndefined();
  });
  it('are enforced by the middleware before the function runs', async () => {
    const next = vi.fn(() => Promise.resolve(new Response('ok')));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const res = await run('https://designhub.bezdock.com/api/review/submit', { method: 'POST' }, { FLAGS: kv({ GLOBAL_READ_ONLY: '1' }) }, next);
    expect(res.status).toBe(503);
    expect(next).not.toHaveBeenCalled();
  });
  it('the maintenance banner is rendered into every HTML page, escaped', async () => {
    const page = () => Promise.resolve(new Response('<html><body class="x"><div id="root"></div></body></html>', { headers: { 'Content-Type': 'text/html', 'Content-Length': '60' } }));
    const env = { FLAGS: kv({ MAINTENANCE_BANNER: 'Back at <b>18:00</b> & soon' }) };
    const res = await run('https://designhub.bezdock.com/', {}, env, page);
    const html = await res.text();
    expect(html).toContain('<body class="x"><div id="dh-banner" role="status"');
    expect(html).toContain('Back at &#60;b&#62;18:00&#60;/b&#62; &#38; soon</div><div id="root">');
    expect(res.headers.get('Content-Length')).toBeNull();
    const plain = await withBanner(new Response('<body>x</body>'), null);
    expect(await plain.text()).toBe('<body>x</body>');
  });
});

describe('structured logs', () => {
  it('write one JSON line per API request with no query string, cookie or token', async () => {
    const lines: string[] = [];
    const req = new Request('https://x/api/auth/callback?code=SECRETCODE&state=abc', { headers: { Cookie: '__Host-dh_session=sealed', 'cf-ray': 'ray-1' } });
    const res = await observe(req, async () => new Response(null, { status: 302, headers: { Location: '/' } }), (l) => lines.push(l));
    expect(res.headers.get('X-Request-Id')).toBe('ray-1');
    expect(lines).toHaveLength(1);
    const e = JSON.parse(lines[0]!);
    expect(e).toMatchObject({ requestId: 'ray-1', method: 'GET', route: '/api/auth/callback', httpStatus: 302, level: 'info', version: APP_VERSION });
    expect(typeof e.durationMs).toBe('number');
    expect(lines[0]).not.toMatch(/SECRETCODE|sealed|state=/);
  });
  it('turn a thrown error into a 500 and log it redacted', async () => {
    const lines: string[] = [];
    const res = await observe(new Request('https://x/api/review/submit', { method: 'POST' }), async () => { throw new Error('GitHub said 401 for token ghu_abcdefghijklmnopqrstuvwxyz'); }, (l) => lines.push(l));
    expect(res.status).toBe(500);
    const e = JSON.parse(lines[0]!);
    expect(e).toMatchObject({ level: 'error', errorCode: 'unhandled_exception', httpStatus: 500 });
    expect(e.detail).toContain('[redacted]');
    expect(lines[0]).not.toContain('ghu_');
  });
  it('redact strips keys, tokens and bearer headers', () => {
    const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----';
    expect(redact(`${pem} Bearer abc.def github_pat_1234567890abcdefXYZ code=xyz`)).toBe('[redacted] [redacted] [redacted] [redacted]');
    expect(redact('x'.repeat(400)).length).toBe(301);
  });
  it('client crash reports are logged, capped and same-origin only', async () => {
    const lines: string[] = [];
    const body = JSON.stringify({ kind: 'render', name: 'TypeError', message: 'x is undefined', stack: 'at App', route: '/' });
    const ok = await clientError(new Request('https://x/api/client-error', { method: 'POST', body, headers: { Origin: 'https://x' } }), (l) => lines.push(l));
    expect(ok.status).toBe(204);
    expect(JSON.parse(lines[0]!)).toMatchObject({ errorCode: 'client_error', kind: 'render', message: 'x is undefined' });
    expect((await clientError(new Request('https://x/api/client-error', { method: 'POST', body, headers: { Origin: 'https://evil' } }))).status).toBe(403);
    expect((await clientError(new Request('https://x/api/client-error', { method: 'POST', body: 'x'.repeat(9000) }))).status).toBe(413);
    expect((await clientError(new Request('https://x/api/client-error', { method: 'POST', body: 'not json' }))).status).toBe(400);
  });
});

describe('/api/health', () => {
  const call = (env: object) => cfHealth({ env } as unknown as Parameters<typeof cfHealth>[0]) as Promise<Response>;
  const assets = { fetch: async () => Response.json({ version: '0.1.0', commit: 'abc123', branch: 'main', builtAt: '2026-12-12T00:00:00Z' }) };
  it('reports the deployed build and that KV and D1 answer', async () => {
    const res = await call({ FLAGS: kv({}), DB: d1(), ASSETS: assets });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ status: 'ok', version: '0.1.0', commit: 'abc123', branch: 'main', builtAt: '2026-12-12T00:00:00Z', checks: { kv: 'ok', d1: 'ok', queue: 'unbound' }, readOnly: false });
  });
  it('is 503 when a bound dependency fails, and fine when nothing is bound', async () => {
    const bad = await call({ FLAGS: kv({}), DB: d1(true) });
    expect(bad.status).toBe(503);
    expect(await bad.json()).toMatchObject({ status: 'degraded', checks: { kv: 'ok', d1: 'error' } });
    const bare = await call({});
    expect(bare.status).toBe(200);
    expect(await bare.json()).toMatchObject({ version: APP_VERSION, commit: null, checks: { kv: 'unbound', d1: 'unbound' } });
  });
});

describe('search engines and legal pages', () => {
  it('lets the legal pages be indexed on the canonical domain only', async () => {
    const html = () => Promise.resolve(new Response('ok', { headers: { 'Content-Type': 'text/html' } }));
    for (const p of ['/privacy', '/terms', '/security']) {
      expect((await run(`https://designhub.bezdock.com${p}`, {}, {}, html)).headers.get('X-Robots-Tag')).toBeNull();
      expect((await run(`https://staging.designhub.bezdock.com${p}`, {}, {}, html)).headers.get('X-Robots-Tag')).toBe('noindex');
    }
  });
  it('lists every public page in the sitemap and keeps the version in step', () => {
    const pub = (f: string) => readFileSync(resolve(import.meta.dirname, '../public', f), 'utf8');
    for (const p of ['privacy', 'terms', 'security']) {
      expect(pub('sitemap.xml')).toContain(`https://designhub.bezdock.com/${p}</loc>`);
      expect(pub(`${p}.html`)).toContain(`<link rel="canonical" href="https://designhub.bezdock.com/${p}" />`);
    }
    expect(pub('.well-known/security.txt')).toMatch(/^Contact: https:\/\/github\.com\/bezdock\/designhub\/security\/advisories\/new$/m);
    const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8')) as { version: string };
    expect(APP_VERSION).toBe(pkg.version);
  });
});
