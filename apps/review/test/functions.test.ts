import { afterEach, describe, expect, it, vi } from 'vitest';
import { onRequestGet as cfCallback } from '../functions/api/auth/callback';
import { onRequestGet as cfLogin } from '../functions/api/auth/login';
import { GET as vercelLogin } from '../api/auth/login';
import { onRequest as middleware } from '../functions/_middleware';

const env = { GITHUB_CLIENT_ID: 'Iv1.abc', GITHUB_CLIENT_SECRET: 's3cret' };
const ctx = (url: string, cookie?: string, e: object = env) =>
  ({ request: new Request(url, { headers: cookie ? { Cookie: cookie } : {} }), env: e }) as unknown as Parameters<typeof cfLogin>[0];
const login = (c: ReturnType<typeof ctx>) => cfLogin(c) as Response;
const callback = (c: ReturnType<typeof ctx>) => cfCallback(c) as Promise<Response>;

afterEach(() => vi.restoreAllMocks());

describe('auth functions', () => {
  it('login redirects to GitHub with a state cookie', async () => {
    const res = await login(ctx('https://review.example/api/auth/login'));
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.get('Location')!);
    expect(loc.origin + loc.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(loc.searchParams.get('redirect_uri')).toBe('https://review.example/api/auth/callback');
    expect(res.headers.get('Set-Cookie')).toContain(`dh_state=${loc.searchParams.get('state')}`);
    expect(res.headers.get('Set-Cookie')).toContain('HttpOnly');
  });
  it('login explains when the app is not configured', async () => {
    expect((await login(ctx('https://x/api/auth/login', undefined, {}))).status).toBe(503);
  });
  it('callback rejects a state mismatch without calling GitHub', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const res = await callback(ctx('https://x/api/auth/callback?code=c&state=a', 'dh_state=b'));
    expect(res.headers.get('Location')).toBe('https://x/#auth_error=state');
    expect(spy).not.toHaveBeenCalled();
  });
  it('callback exchanges the code and hands the token back in the fragment', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ access_token: 'ghu_123' }));
    const res = await callback(ctx('https://x/api/auth/callback?code=c&state=a', 'dh_state=a'));
    expect(res.headers.get('Location')).toBe('https://x/#token=ghu_123');
    expect(res.headers.get('Set-Cookie')).toContain('Max-Age=0');
    const body = JSON.parse(String(spy.mock.calls[0]![1]!.body));
    expect(body).toMatchObject({ client_id: 'Iv1.abc', client_secret: 's3cret', code: 'c' });
  });
});

describe('vercel wrapper', () => {
  it('reads env from process.env', async () => {
    vi.stubEnv('GITHUB_CLIENT_ID', 'Iv1.v');
    const res = vercelLogin(new Request('https://v.example/api/auth/login'));
    expect(new URL(res.headers.get('Location')!).searchParams.get('client_id')).toBe('Iv1.v');
    vi.unstubAllEnvs();
  });
});

describe('canonical domain', () => {
  const run = (url: string) => middleware({ request: new Request(url), next: () => new Response('ok') } as unknown as Parameters<typeof middleware>[0]) as Response;
  it('redirects other domains to designhub.bezdock.com, keeping path and query', () => {
    for (const host of ['dh.bezdock.com', 'designhub-7j9.pages.dev']) {
      const res = run(`https://${host}/api/auth/login?x=1`);
      expect(res.status).toBe(301);
      expect(res.headers.get('Location')).toBe('https://designhub.bezdock.com/api/auth/login?x=1');
    }
  });
  it('serves the canonical domain and preview deploys as is', async () => {
    expect(await run('https://designhub.bezdock.com/?demo').text()).toBe('ok');
    expect(await run('https://abc123.designhub-7j9.pages.dev/').text()).toBe('ok');
  });
});
