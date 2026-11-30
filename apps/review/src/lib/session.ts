const KEY = 'dh.token';

const store = {
  get: () => { try { return sessionStorage.getItem(KEY) ?? localStorage.getItem(KEY); } catch { return null; } },
  set: (t: string, remember: boolean) => { try { (remember ? localStorage : sessionStorage).setItem(KEY, t); } catch { /* private mode */ } },
  clear: () => { try { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); } catch { /* ignore */ } },
};

/** Pick up a token handed back by /api/auth/callback in the URL fragment, then clean the URL. */
export function takeTokenFromUrl(): { token?: string; error?: string } {
  const h = new URLSearchParams(location.hash.slice(1));
  const token = h.get('token') ?? undefined;
  const error = h.get('auth_error') ?? undefined;
  if (token || error) history.replaceState(null, '', location.pathname + location.search);
  if (token) store.set(token, false);
  return { ...(token ? { token } : {}), ...(error ? { error } : {}) };
}

export const getToken = () => store.get();
export const saveToken = (t: string, remember = false) => store.set(t, remember);
export const signOut = () => store.clear();
export const isDemo = () => new URLSearchParams(location.search).has('demo');
