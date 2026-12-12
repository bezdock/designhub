import { generateKeyPairSync, createVerify } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { onRequestGet as cfCallback } from '../functions/api/auth/callback';
import { onRequestGet as cfLogin } from '../functions/api/auth/login';
import { onRequestPost as cfLogout } from '../functions/api/auth/logout';
import { onRequestPost as cfConvert } from '../functions/api/setup/convert';
import { onRequestGet as cfSession } from '../functions/api/session';
import { onRequest as cfProxy } from '../functions/api/github/[[path]]';
import { onRequest as middleware } from '../functions/_middleware';
import { appJwt, pkcs1To8, resetInstallUrlCache } from '../server/app';
import { SESSION_COOKIE, seal, unseal } from '../server/session';

const env = { GITHUB_CLIENT_ID: 'Iv1.abc', GITHUB_CLIENT_SECRET: 's3cret', SESSION_SECRET: 'x'.repeat(40) };
type Ctx = Parameters<typeof cfLogin>[0];
const ctx = (url: string, init: RequestInit & { cookie?: string } = {}, e: object = env, params: object = {}) =>
  ({ request: new Request(url, { ...init, headers: { ...(init.cookie ? { Cookie: init.cookie } : {}), ...(init.headers as object) } }), env: e, params }) as unknown as Ctx;
const call = async (f: unknown, c: Ctx) => (await (f as (c: Ctx) => Response | Promise<Response>)(c));
const cookies = (r: Response) => r.headers.getSetCookie();
const sessionFrom = (r: Response) => cookies(r).find((c) => c.startsWith(`${SESSION_COOKIE}=`))!.split(';')[0]!.slice(SESSION_COOKIE.length + 1);

afterEach(() => vi.restoreAllMocks());

describe('sign-in', () => {
  it('login redirects to GitHub with a state cookie', async () => {
    const res = await call(cfLogin, ctx('https://review.example/api/auth/login'));
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.get('Location')!);
    expect(loc.origin + loc.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(loc.searchParams.get('redirect_uri')).toBe('https://review.example/api/auth/callback');
    expect(res.headers.get('Set-Cookie')).toContain(`dh_state=${loc.searchParams.get('state')}`);
    expect(res.headers.get('Set-Cookie')).toContain('HttpOnly');
  });
  it('login explains when the app is not configured', async () => {
    expect((await call(cfLogin, ctx('https://x/api/auth/login', {}, {}))).status).toBe(503);
  });
  it('login stops before GitHub when SESSION_SECRET is missing or too short', async () => {
    for (const SESSION_SECRET of [undefined, 'x'.repeat(30)]) {
      const res = await call(cfLogin, ctx('https://x/api/auth/login', {}, { ...env, SESSION_SECRET }));
      expect(res.headers.get('Location')).toBe('https://x/app?signin#auth_error=session_secret');
    }
  });
  it('callback explains a short SESSION_SECRET instead of failing with a server error', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const res = await call(cfCallback, ctx('https://x/api/auth/callback?code=c&state=a', { cookie: 'dh_state=a' }, { ...env, SESSION_SECRET: 'x'.repeat(30) }));
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('https://x/app?signin#auth_error=session_secret');
    expect(spy).not.toHaveBeenCalled();
  });
  it('callback reports a token exchange that does not return JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('<html>bad gateway</html>', { status: 502 }));
    const res = await call(cfCallback, ctx('https://x/api/auth/callback?code=c&state=a', { cookie: 'dh_state=a' }));
    expect(res.headers.get('Location')).toBe('https://x/app?signin#auth_error=exchange_failed');
  });
  it('callback rejects a state mismatch without calling GitHub', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const res = await call(cfCallback, ctx('https://x/api/auth/callback?code=c&state=a', { cookie: 'dh_state=b' }));
    expect(res.headers.get('Location')).toBe('https://x/app?signin#auth_error=state');
    expect(spy).not.toHaveBeenCalled();
  });
  it('callback keeps the token in a sealed HttpOnly cookie, never in the URL', async () => {
    const spy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ access_token: 'ghu_123', refresh_token: 'ghr_1', expires_in: 28800 }))
      .mockResolvedValueOnce(Response.json({ login: 'akhiakl' }));
    const res = await call(cfCallback, ctx('https://x/api/auth/callback?code=c&state=a', { cookie: 'dh_state=a' }));
    expect(res.headers.get('Location')).toBe('https://x/app');
    expect(res.headers.get('Location')).not.toContain('ghu_');
    const sc = cookies(res).find((c) => c.startsWith(SESSION_COOKIE))!;
    expect(sc).toMatch(/HttpOnly; Secure; SameSite=Lax/);
    expect(sc).not.toContain('ghu_123');
    expect(await unseal(env, sessionFrom(res))).toMatchObject({ t: 'ghu_123', r: 'ghr_1', l: 'akhiakl' });
    expect(cookies(res).some((c) => c.startsWith('dh_in=1') && !c.includes('HttpOnly'))).toBe(true);
    expect(JSON.parse(String(spy.mock.calls[0]![1]!.body))).toMatchObject({ client_id: 'Iv1.abc', client_secret: 's3cret', code: 'c' });
  });
  it('a cookie sealed with another secret is not a session', async () => {
    const v = await seal({ SESSION_SECRET: 'y'.repeat(40) }, { t: 't', l: 'x' });
    expect(await unseal(env, v)).toBeUndefined();
    const res = await call(cfSession, ctx('https://x/api/session', { cookie: `${SESSION_COOKIE}=${v}` }));
    expect(res.status).toBe(401);
  });
  it('session reports the login, and refreshes an expired token', async () => {
    const v = await seal(env, { t: 'old', r: 'ghr_1', e: Date.now() - 1000, l: 'akhiakl' });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ access_token: 'new', refresh_token: 'ghr_2', expires_in: 28800 }));
    const res = await call(cfSession, ctx('https://x/api/session', { cookie: `${SESSION_COOKIE}=${v}` }));
    expect(await res.json()).toEqual({ login: 'akhiakl', installUrl: null });
    expect(await unseal(env, sessionFrom(res))).toMatchObject({ t: 'new', r: 'ghr_2' });
  });
  it('a failed refresh keeps the cookie, since a parallel request may already have replaced it', async () => {
    const v = await seal(env, { t: 'old', r: 'ghr_used', e: Date.now() - 1000, l: 'akhiakl' });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ error: 'bad_refresh_token' }));
    const res = await call(cfSession, ctx('https://x/api/session', { cookie: `${SESSION_COOKIE}=${v}` }));
    expect(res.status).toBe(401);
    expect(cookies(res)).toEqual([]);
  });
  it('session links to the app install page when the app key is set', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const appEnv = { ...env, GITHUB_APP_ID: '1', GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
    resetInstallUrlCache();
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ html_url: 'https://github.com/apps/designhub-review' }));
    const v = await seal(env, { t: 'ghu_1', l: 'me' });
    const res = await call(cfSession, ctx('https://x/api/session', { cookie: `${SESSION_COOKIE}=${v}` }, appEnv));
    expect(await res.json()).toEqual({ login: 'me', installUrl: 'https://github.com/apps/designhub-review/installations/new' });
    await call(cfSession, ctx('https://x/api/session', { cookie: `${SESSION_COOKIE}=${v}` }, appEnv));
    expect(spy).toHaveBeenCalledTimes(1);
    resetInstallUrlCache();
  });
  it('logout needs a same-origin request', async () => {
    expect((await call(cfLogout, ctx('https://x/api/auth/logout', { method: 'POST' }))).status).toBe(403);
    const res = await call(cfLogout, ctx('https://x/api/auth/logout', { method: 'POST', headers: { Origin: 'https://x', 'X-DesignHub': '1' } }));
    expect(cookies(res).every((c) => c.includes('Max-Age=0'))).toBe(true);
  });
  it('setup conversion closes once the app is configured', async () => {
    expect((await call(cfConvert, ctx('https://x/api/setup/convert', { method: 'POST', headers: { Origin: 'https://x', 'X-DesignHub': '1' } }))).status).toBe(410);
    expect((await call(cfConvert, ctx('https://x/api/setup/convert', { method: 'POST' }, {}))).status).toBe(403);
  });
});

describe('github proxy', () => {
  const proxy = async (path: string, init: RequestInit & { cookie?: string } = {}) =>
    call(cfProxy, ctx(`https://x/api/github/${path}`, init, env, { path: path.split('?')[0]!.split('/') }));
  it('adds the token from the session and passes ETags through', async () => {
    const v = await seal(env, { t: 'ghu_9', l: 'me' });
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { headers: { ETag: '"e1"', 'Content-Type': 'application/json' } }));
    const res = await proxy('repos/o/r/pulls?state=open', { cookie: `${SESSION_COOKIE}=${v}`, headers: { 'If-None-Match': '"e0"' } });
    expect(res.headers.get('ETag')).toBe('"e1"');
    expect(res.headers.get('Vary')).toBe('Cookie');
    const [url, init] = spy.mock.calls[0]! as [string, RequestInit];
    expect(url).toBe('https://api.github.com/repos/o/r/pulls?state=open');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer ghu_9');
    expect((init.headers as Record<string, string>)['If-None-Match']).toBe('"e0"');
  });
  it('is read only, allowlisted, and needs a session', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const v = await seal(env, { t: 'ghu_9', l: 'me' });
    expect((await proxy('repos/o/r/pulls', { method: 'POST', cookie: `${SESSION_COOKIE}=${v}` })).status).toBe(405);
    expect((await proxy('repos/o/r/contents/.env', { cookie: `${SESSION_COOKIE}=${v}` })).status).toBe(403);
    expect((await proxy('user/emails', { cookie: `${SESSION_COOKIE}=${v}` })).status).toBe(403);
    expect((await proxy('repos/o/r/git/ref/heads/../../../../user/emails', { cookie: `${SESSION_COOKIE}=${v}` })).status).toBe(403);
    expect((await proxy('user')).status).toBe(401);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('github app identity', () => {
  it('signs an RS256 app JWT from a PKCS#1 key as GitHub issues it', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
    const jwt = await appJwt({ GITHUB_APP_ID: '42', GITHUB_APP_PRIVATE_KEY: pem.replace(/\n/g, '\\n') }, 1000);
    const [h, b, sig] = jwt.split('.');
    expect(JSON.parse(Buffer.from(b!, 'base64url').toString())).toEqual({ iat: 970, exp: 1540, iss: '42' });
    expect(createVerify('RSA-SHA256').update(`${h}.${b}`).verify(publicKey, Buffer.from(sig!, 'base64url'))).toBe(true);
  });
  it('wraps PKCS#1 into PKCS#8 byte for byte like OpenSSL', () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const p1 = privateKey.export({ type: 'pkcs1', format: 'der' });
    const p8 = privateKey.export({ type: 'pkcs8', format: 'der' });
    expect(Buffer.from(pkcs1To8(new Uint8Array(p1)))).toEqual(p8);
  });
});

describe('canonical domain', () => {
  const html = () => new Response('ok', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  const run = (url: string, next = html) => middleware({ request: new Request(url), next } as unknown as Parameters<typeof middleware>[0]) as Promise<Response>;
  it('redirects other domains to designhub.bezdock.com, keeping path and query', async () => {
    for (const host of ['dh.bezdock.com', 'designhub-7j9.pages.dev']) {
      const res = await run(`https://${host}/api/auth/login?x=1`);
      expect(res.status).toBe(301);
      expect(res.headers.get('Location')).toBe('https://designhub.bezdock.com/api/auth/login?x=1');
    }
  });
  it('serves the canonical domain and preview deploys as is', async () => {
    expect(await (await run('https://designhub.bezdock.com/app?demo')).text()).toBe('ok');
    expect(await (await run('https://abc123.designhub-7j9.pages.dev/')).text()).toBe('ok');
  });
  it('lets search engines index only the landing on the canonical domain', async () => {
    const robots = async (url: string, next?: () => Response) => (await run(url, next)).headers.get('X-Robots-Tag');
    expect(await robots('https://designhub.bezdock.com/')).toBeNull();
    expect(await robots('https://designhub.bezdock.com/?utm_source=x')).toBeNull();
    for (const url of ['https://designhub.bezdock.com/app?demo', 'https://designhub.bezdock.com/app?signin', 'https://designhub.bezdock.com/setup', 'https://abc123.designhub-7j9.pages.dev/']) {
      expect(await robots(url)).toBe('noindex');
    }
    expect(await robots('https://designhub.bezdock.com/og.png?demo', () => new Response('png', { headers: { 'Content-Type': 'image/png' } }))).toBeNull();
  });
});
