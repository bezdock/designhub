// GitHub sign-in and app setup, as Cloudflare Pages Functions handlers.
import { appPath, type SiteEnv } from './site';
import { clearCookies, fromToken, json, sameOrigin, type SessionEnv, sessionCookies, sessionSecretOk, type TokenResponse } from './session';

export type AuthEnv = SessionEnv & SiteEnv;

const STATE = 'dh_state';
const stateAttrs = 'Path=/api/auth; HttpOnly; Secure; SameSite=Lax';

/** Start the GitHub App user sign-in. A random state is pinned in a short-lived cookie. */
export function login(request: Request, env: AuthEnv): Response {
  if (!env.GITHUB_CLIENT_ID) return new Response('GitHub App not configured yet. Open /setup to create it.', { status: 503 });
  const url = new URL(request.url);
  // Without a usable SESSION_SECRET the callback could not keep the session, so say so before the GitHub round trip.
  if (!sessionSecretOk(env)) return failed(url.origin, 'session_secret', env);
  const state = crypto.randomUUID();
  const auth = new URL('https://github.com/login/oauth/authorize');
  auth.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
  auth.searchParams.set('redirect_uri', `${url.origin}/api/auth/callback`);
  auth.searchParams.set('state', state);
  return new Response(null, { status: 302, headers: { Location: auth.toString(), 'Set-Cookie': `${STATE}=${state}; ${stateAttrs}; Max-Age=600` } });
}

function redirect(location: string, cookies: string[]): Response {
  const h = new Headers({ Location: location, 'Cache-Control': 'no-store' });
  for (const c of [`${STATE}=; ${stateAttrs}; Max-Age=0`, ...cookies]) h.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers: h });
}
const failed = (origin: string, why: string, env?: SiteEnv) => redirect(`${origin}${appPath(env)}?signin#auth_error=${encodeURIComponent(why)}`, []);

/** Exchange the OAuth code for a user token, look up the login, and keep both only in the sealed session cookie. */
export async function callback(request: Request, env: AuthEnv): Promise<Response> {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const cookie = new RegExp(`(?:^|;\\s*)${STATE}=([^;]+)`).exec(request.headers.get('Cookie') ?? '')?.[1];
  if (!code || !state || state !== cookie) return failed(url.origin, 'state', env);
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return failed(url.origin, 'not_configured', env);
  if (!sessionSecretOk(env)) return failed(url.origin, 'session_secret', env);
  const res = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'designhub-review' },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: `${url.origin}/api/auth/callback` }),
  });
  const data = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!data.access_token) return failed(url.origin, data.error ?? 'exchange_failed', env);
  const user = await fetch('https://api.github.com/user', { headers: { Authorization: `Bearer ${data.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'designhub-review' } });
  if (!user.ok) return failed(url.origin, 'user_lookup', env);
  const { login: who } = (await user.json()) as { login: string };
  return redirect(`${url.origin}${appPath(env)}`, await sessionCookies(env, fromToken(data, who)));
}

/** Sign out: drop the session cookie. */
export function logout(request: Request): Response {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  return json({ ok: true }, 200, clearCookies());
}

/**
 * Finish the GitHub App manifest flow: trade the one-time code for the new app's credentials.
 * Closed once the app is configured, so it cannot be used against a live install.
 */
export async function convert(request: Request, env: AuthEnv): Promise<Response> {
  if (env.GITHUB_CLIENT_ID) return json({ error: 'sign-in is already set up for this deployment' }, 410);
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const { code } = (await request.json().catch(() => ({}))) as { code?: string };
  if (!code || !/^[\w-]+$/.test(code)) return json({ error: 'missing code' }, 400);
  const res = await fetch(`https://api.github.com/app-manifests/${code}/conversions`, {
    method: 'POST',
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'designhub-review' },
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) return json({ error: data.message ?? 'conversion failed' }, res.status);
  const { id, slug, html_url, client_id, client_secret, pem, webhook_secret } = data;
  return json({ id, slug, html_url, client_id, client_secret, pem, webhook_secret: webhook_secret ?? null });
}
