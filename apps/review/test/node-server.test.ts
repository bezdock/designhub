import { mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHandler, envFrom, ROUTES } from '../node/handler';
import { listen } from '../node/server';
import { parseHeaders, parseRedirects } from '../node/static';
import { resetFlagCache } from '../server/flags';
import { siteUrl } from '../server/site';

let dist: string;
beforeEach(() => {
  resetFlagCache();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  dist = mkdtempSync(join(tmpdir(), 'dh-dist-'));
  const put = (p: string, body: string) => { mkdirSync(join(dist, p, '..'), { recursive: true }); writeFileSync(join(dist, p), body); };
  put('index.html', '<html><head><script src="/route-guard.js"></script></head><body>app</body></html>');
  put('docs/index.html', '<html><body>docs home</body></html>');
  put('docs/self-hosting.html', '<html><body>self-hosting</body></html>');
  put('assets/app.js', 'console.log(1)');
  put('version.json', JSON.stringify({ version: '0.1.0', commit: 'abc', branch: 'main', builtAt: 'now' }));
  put('_headers', '/*\n  X-Content-Type-Options: nosniff\n\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n');
  put('_redirects', '/tools /tools/contrast 302\n');
  writeFileSync(join(dist, '..', 'secret.txt'), 'outside');
});
afterEach(() => vi.restoreAllMocks());

const app = async (vars: Record<string, string> = {}) => {
  const handle = await createHandler({ dist, env: envFrom(vars, dist) });
  return (path: string, init?: RequestInit) => handle(new Request(`https://review.example.com${path}`, init));
};

describe('static files like Cloudflare Pages', () => {
  it('finds pages without .html and redirects to that form', async () => {
    const get = await app();
    expect(await (await get('/docs/self-hosting')).text()).toContain('self-hosting');
    expect(await (await get('/docs/')).text()).toContain('docs home');
    const html = await get('/docs/self-hosting.html');
    expect([html.status, html.headers.get('Location')]).toEqual([308, '/docs/self-hosting']);
    expect((await get('/docs')).headers.get('Location')).toBe('/docs/');
    expect((await get('/index.html')).headers.get('Location')).toBe('/');
  });
  it('gives the app shell for any other path, so the app can route it', async () => {
    const get = await app();
    for (const p of ['/', '/app?demo', '/setup', '/anything/else']) expect(await (await get(p)).text(), p).toContain('app');
  });
  it('never serves a file outside dist', async () => {
    const get = await app();
    for (const p of ['/%2e%2e%2fsecret.txt', '/..%2fsecret.txt', '/assets/%2e%2e/%2e%2e/secret.txt']) {
      expect(await (await get(p)).text(), p).not.toContain('outside');
    }
  });
  it('applies _headers and _redirects', async () => {
    const get = await app();
    const js = await get('/assets/app.js');
    expect(js.headers.get('Content-Type')).toContain('text/javascript');
    expect(js.headers.get('Cache-Control')).toContain('immutable');
    expect(js.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const r = await get('/tools?x=1');
    expect([r.status, r.headers.get('Location')]).toEqual([302, 'https://review.example.com/tools/contrast?x=1']);
    expect(parseHeaders('# c\n/a\n  K: v: w\n')).toEqual([{ pattern: /^\/a$/, headers: [['K', 'v: w']] }]);
    expect(parseRedirects('/a /b\n/c /d 301')).toEqual([{ from: '/a', to: '/b', status: 302 }, { from: '/c', to: '/d', status: 301 }]);
  });
  it('answers unknown pages with a 404 page instead of the app', async () => {
    const get = await app();
    for (const p of ['/nope', '/docs/nope', '/app/extra', '/app/review/token', '/app/screens/a/b']) {
      const r = await get(p);
      expect(r.status, p).toBe(404);
      expect(await r.text()).toContain('Page not found');
    }
    for (const p of ['/', '/app?demo', '/setup', '/docs/self-hosting', '/app/tokens?demo', '/app/repos?demo', '/app/code?demo', '/app/start', '/app/screens/landing.b', '/app/review/component/cta']) expect((await get(p)).status, p).toBe(200);
  });
  it('refuses writes to static paths', async () => {
    expect((await (await app())('/docs/', { method: 'POST' })).status).toBe(405);
  });
});

describe('routes', () => {
  it('match every Pages Function, so the two hosts never drift apart', () => {
    const dir = resolve(__dirname, '../functions/api');
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
    const routes = walk(dir).map((f) => `/api/${relative(dir, f).replace(/\.ts$/, '')}`).filter((r) => !r.includes('[[')).sort();
    expect(Object.keys(ROUTES).sort()).toEqual(routes);
  });
  it('answer health from dist/version.json, and unknown API paths with 404', async () => {
    const get = await app();
    const h = (await (await get('/api/health')).json()) as Record<string, unknown>;
    expect([h.status, h.commit]).toEqual(['ok', 'abc']);
    expect((await get('/api/nope')).status).toBe(404);
    expect((await get('/api/auth/login', { method: 'POST' })).status).toBe(405);
  });
  it('stop sign-in before GitHub when SESSION_SECRET is missing', async () => {
    const res = await (await app({ GITHUB_CLIENT_ID: 'Iv23x' }))('/api/auth/login');
    expect(res.headers.get('Location')).toBe('https://review.example.com/app?signin#auth_error=session_secret');
  });
});

describe('environment', () => {
  it('passes on only the known secrets and settings', () => {
    const env = envFrom({ SESSION_SECRET: 's'.repeat(40), HOME: '/root', AWS_SECRET_ACCESS_KEY: 'x' }, dist) as unknown as Record<string, unknown>;
    expect(env.SESSION_SECRET).toBe('s'.repeat(40));
    expect(env.HOME).toBeUndefined();
    expect(env.AWS_SECRET_ACCESS_KEY).toBeUndefined();
  });
  it('reads the kill switches from environment variables', async () => {
    const get = await app({ GLOBAL_READ_ONLY: '1', MAINTENANCE_BANNER: 'Back at 6' });
    expect((await get('/api/review/submit', { method: 'POST' })).status).toBe(503);
    expect(await (await get('/')).text()).toContain('Back at 6');
  });
  it('uses DESIGNHUB_URL as the canonical domain and skips the hosted aliases', async () => {
    expect(siteUrl({})).toBe('https://designhub.bezdock.com');
    expect(siteUrl({ DESIGNHUB_URL: 'https://review.example.com/' })).toBe('https://review.example.com');
    const get = await app({ DESIGNHUB_URL: 'https://review.example.com' });
    expect((await get('/')).headers.get('X-Robots-Tag')).toBeNull();
    expect((await get('/app?demo')).headers.get('X-Robots-Tag')).toBe('noindex');
    const handle = await createHandler({ dist, env: envFrom({ DESIGNHUB_URL: 'https://review.example.com' }, dist) });
    expect((await handle(new Request('https://designhub-7j9.pages.dev/'))).status).toBe(200);
  });
  it('serves only the review app when DESIGNHUB_MODE is app', async () => {
    const get = await app({ DESIGNHUB_URL: 'https://review.example.com', DESIGNHUB_MODE: 'app' });
    const home = await get('/');
    expect(home.status).toBe(302);
    expect(home.headers.get('Location')).toBe('/?signin');
    expect((await get('/', { headers: { Cookie: 'dh_in=1' } })).status).toBe(200);
    expect((await get('/?demo')).status).toBe(200);
    for (const p of ['/screens?demo', '/review/token/color.moss.600']) expect((await get(p, { headers: { Cookie: 'dh_in=1' } })).status, p).toBe(200);
    expect((await get('/app/flows')).status).toBe(404);
    for (const p of ['/privacy', '/terms.html', '/security', '/tools', '/tools/contrast', '/sitemap.xml', '/llms.txt']) expect((await get(p)).status, p).toBe(404);
    expect(await (await get('/robots.txt')).text()).toContain('Disallow: /');
    const docs = await get('/docs/self-hosting');
    expect(docs.status).toBe(200);
    expect(docs.headers.get('X-Robots-Tag')).toBe('noindex');
    expect((await get('/api/health')).status).toBe(200);
    // The app lives at / here: /app goes back to it, and the page is marked so a signed-in visitor gets the app, not the landing.
    const moved = await get('/app?repo=a/b&pr=1');
    expect([moved.status, moved.headers.get('Location')]).toEqual([302, '/?repo=a/b&pr=1']);
    expect(await (await get('/?demo')).text()).toContain('<html data-dh-app-root>');
  });
  it('keeps the review app at /app on the public site, and sends old app links there', async () => {
    const get = await app({ DESIGNHUB_URL: 'https://review.example.com' });
    for (const [from, to] of [['/?demo', '/app?demo'], ['/?signin', '/app?signin'], ['/?repo=a/b&pr=3', '/app?repo=a/b&pr=3'], ['/app', '/app?signin']]) {
      const res = await get(from);
      expect([res.status, res.headers.get('Location')], from).toEqual([302, to]);
    }
    expect((await get('/?utm_source=x')).status).toBe(200);
    expect((await get('/?demo_mode=x')).status).toBe(200);
    const signedIn = await get('/app', { headers: { Cookie: 'dh_in=1' } });
    expect(signedIn.status).toBe(200);
    expect(await signedIn.text()).not.toContain('data-dh-app-root');
  });
});

describe('http server', () => {
  it('keeps every Set-Cookie header and passes request bodies through', async () => {
    const server = await listen(await createHandler({ dist, env: envFrom({}, dist) }), { port: 0, host: '127.0.0.1' });
    try {
      const { port } = server.address() as { port: number };
      const base = `http://127.0.0.1:${port}`;
      const out = await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { Origin: base, 'X-DesignHub': '1' } });
      expect(out.status).toBe(200);
      expect(out.headers.getSetCookie()).toHaveLength(2);
      const err = await fetch(`${base}/api/client-error`, { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'boom' }) });
      expect(err.status).toBeLessThan(300);
      const head = await fetch(`${base}/docs/`, { method: 'HEAD' });
      expect([head.status, await head.text()]).toEqual([200, '']);
    } finally {
      server.close();
    }
  });
});
