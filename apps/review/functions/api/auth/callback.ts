interface Env { GITHUB_CLIENT_ID?: string; GITHUB_CLIENT_SECRET?: string }

const back = (origin: string, hash: string) =>
  new Response(null, { status: 302, headers: { Location: `${origin}/#${hash}`, 'Set-Cookie': 'dh_state=; Path=/api/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=0', 'Cache-Control': 'no-store' } });

/** Exchange the OAuth code for a user token and hand it to the SPA in the URL fragment (never logged by servers). */
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const cookie = /(?:^|;\s*)dh_state=([^;]+)/.exec(request.headers.get('Cookie') ?? '')?.[1];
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
};
