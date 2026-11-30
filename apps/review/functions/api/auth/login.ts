interface Env { GITHUB_CLIENT_ID?: string }

/** Start the GitHub App user sign-in. A random state is pinned in a short-lived cookie. */
export const onRequestGet: PagesFunction<Env> = ({ request, env }) => {
  if (!env.GITHUB_CLIENT_ID) return new Response('GitHub App not configured yet. Open /setup to create it.', { status: 503 });
  const url = new URL(request.url);
  const state = crypto.randomUUID();
  const auth = new URL('https://github.com/login/oauth/authorize');
  auth.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
  auth.searchParams.set('redirect_uri', `${url.origin}/api/auth/callback`);
  auth.searchParams.set('state', state);
  return new Response(null, {
    status: 302,
    headers: { Location: auth.toString(), 'Set-Cookie': `dh_state=${state}; Path=/api/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=600` },
  });
};
