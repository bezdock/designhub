/** The signed-out landing: no demo, no sign-in in progress, no token. index.html inlines the same check. */
export function isLandingRoute(): boolean {
  const q = new URLSearchParams(location.search);
  const h = new URLSearchParams(location.hash.slice(1));
  let token: string | null = null;
  try { token = sessionStorage.getItem('dh.token') ?? localStorage.getItem('dh.token'); } catch { /* private mode */ }
  return location.pathname === '/' && !q.has('demo') && !q.has('signin') && !h.has('token') && !h.has('auth_error') && !token;
}
