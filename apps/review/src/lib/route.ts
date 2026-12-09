/** The signed-out landing: no demo, no sign-in in progress, no session. public/route-guard.js applies the same rule before first paint. */
export function isLandingRoute(): boolean {
  const q = new URLSearchParams(location.search);
  const h = new URLSearchParams(location.hash.slice(1));
  const signedIn = /(?:^|;\s*)dh_in=1/.test(document.cookie);
  return location.pathname === '/' && !q.has('demo') && !q.has('signin') && !q.has('repo') && !h.has('auth_error') && !signedIn;
}
