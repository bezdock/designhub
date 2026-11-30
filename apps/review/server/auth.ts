// Host-neutral handlers for GitHub sign-in and app setup. Cloudflare (functions/) and Vercel (api/) wrap these.
export interface AuthEnv { GITHUB_CLIENT_ID?: string; GITHUB_CLIENT_SECRET?: string }

const COOKIE = 'dh_state';
const cookieAttrs = 'Path=/api/auth; HttpOnly; Secure; SameSite=Lax';

/** Start the GitHub App user sign-in. A random state is pinned in a short-lived cookie. */
export function login(request: Request, env: AuthEnv): Response {
  if (!env.GITHUB_CLIENT_ID) return new Response('GitHub App not configured yet. Open /setup to create it.', { status: 503 });
  const url = new URL(request.url);
  const state = crypto.randomUUID();
  const auth = new URL('https://github.com/login/oauth/authorize');
  auth.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
  auth.searchParams.set('redirect_uri', `${url.origin}/api/auth/callback`);
  auth.searchParams.set('state', state);
  return new Response(null, { status: 302, headers: { Location: auth.toString(), 'Set-Cookie': `${COOKIE}=${state}; ${cookieAttrs}; Max-Age=600` } });
}

const back = (origin: string, hash: string) =>
  new Response(null, { status: 302, headers: { Location: `${origin}/#${hash}`, 'Set-Cookie': `${COOKIE}=; ${cookieAttrs}; Max-Age=0`, 'Cache-Control': 'no-store' } });

/** Exchange the OAuth code for a user token and hand it to the SPA in the URL fragment (never sent to servers). */
export async function callback(request: Request, env: AuthEnv): Promise<Response> {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const cookie = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(request.headers.get('Cookie') ?? '')?.[1];
  if (!code || !state || state !== cookie) return back(url.origin, 'auth_error=state');
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return back(url.origin, 'auth_error=not_configured');
  const res = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'designhub-review' },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: `${url.origin}/api/auth/callback` }),
  });
  const data = (await res.json()) as { access_token?: string; error?: string };
  if (!data.access_token) return back(url.origin, `auth_error=${encodeURIComponent(data.error ?? 'exchange_failed')}`);
  return back(url.origin, `token=${encodeURIComponent(data.access_token)}`);
}

/** Finish the GitHub App manifest flow: trade the one-time code for the new app's credentials. */
export async function convert(request: Request): Promise<Response> {
  const { code } = (await request.json().catch(() => ({}))) as { code?: string };
  if (!code || !/^[\w-]+$/.test(code)) return Response.json({ error: 'missing code' }, { status: 400 });
  const res = await fetch(`https://api.github.com/app-manifests/${code}/conversions`, {
    method: 'POST',
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'designhub-review' },
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) return Response.json({ error: data.message ?? 'conversion failed' }, { status: res.status });
  const { slug, html_url, client_id, client_secret } = data;
  return Response.json({ slug, html_url, client_id, client_secret }, { headers: { 'Cache-Control': 'no-store' } });
}
