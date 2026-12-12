/** The landing: / with no demo, sign-in or deep link. On an app-only install (the server marks <html data-dh-app-root>),
 *  / is the app, and a signed-out visitor there is sent to ?signin before the page loads. public/route-guard.js applies the same rule before first paint. */
export function isLandingRoute(): boolean {
  const q = new URLSearchParams(location.search);
  const h = new URLSearchParams(location.hash.slice(1));
  return location.pathname === '/' && !document.documentElement.hasAttribute('data-dh-app-root')
    && !q.has('demo') && !q.has('signin') && !q.has('repo') && !h.has('auth_error');
}

/** Whether this browser has a session (the readable dh_in cookie). */
export const signedIn = () => /(?:^|;\s*)dh_in=1/.test(document.cookie);
