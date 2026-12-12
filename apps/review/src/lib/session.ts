// The GitHub token lives only in an HttpOnly cookie set by /api/auth/callback; this file never sees it.
// `dh_in` is a non-secret hint cookie that says a session exists, so the page can skip the landing.

export const hasSessionHint = () => /(?:^|;\s*)dh_in=1/.test(document.cookie);

/** The signed-in login and where to install the GitHub App, or undefined when signed out. */
export async function getSession(): Promise<{ login: string; installUrl?: string | null } | undefined> {
  const r = await fetch('/api/session', { headers: { Accept: 'application/json' } });
  return r.ok ? ((await r.json()) as { login: string; installUrl?: string | null }) : undefined;
}

/** Sign-in errors come back in the URL fragment (never a token). */
export function takeAuthError(): string | undefined {
  const h = new URLSearchParams(location.hash.slice(1));
  const error = h.get('auth_error') ?? undefined;
  if (error) history.replaceState(null, '', location.pathname + location.search);
  return error;
}

export async function signOut(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST', headers: { 'X-DesignHub': '1' } }).catch(() => undefined);
  document.cookie = 'dh_in=; Path=/; Max-Age=0; Secure; SameSite=Lax';
}

export const isDemo = () => new URLSearchParams(location.search).has('demo');
