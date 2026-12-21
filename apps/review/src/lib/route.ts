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

export type View = 'screens' | 'components' | 'tokens' | 'brand' | 'review' | 'start';
/** Where the app is in its own address: /app/<view>, /app/screens/<screen>, /app/components/<name> and /app/review/<kind>/<name>
 *  on the website, the same without /app on an app-only install. */
export interface AppRoute { view: View; screen?: string; name?: string }
const VIEWS: View[] = ['screens', 'components', 'tokens', 'brand', 'review', 'start'];

const appBase = () => (document.documentElement.hasAttribute('data-dh-app-root') ? '' : '/app');

export function readRoute(path = location.pathname): AppRoute {
  const rest = path.startsWith(appBase()) ? path.slice(appBase().length) : path;
  const [head = '', a, b] = rest.split('/').filter(Boolean).map(decodeURIComponent);
  // a review link from a check run or PR comment names the item: open the space it lives in
  if (head === 'review' && a && b) {
    if (a === 'screen') return { view: 'screens', screen: b };
    if (a === 'component') return { view: 'components', name: b };
    if (a === 'token' || a === 'tokens') return { view: 'tokens' };
    if (a === 'icon') return { view: 'tokens', name: b };
    return { view: 'screens' };
  }
  if (head === 'screens' && a) return { view: 'screens', screen: a };
  if (head === 'components' && a) return { view: 'components', name: a };
  if (VIEWS.includes(head as View)) return { view: head as View };
  return { view: 'screens' };
}

/** The path for a route. The query (?demo) is kept, so the demo stays the demo. */
export function routePath(r: AppRoute): string {
  const tail = r.view === 'screens' ? (r.screen ? `/screens/${encodeURIComponent(r.screen)}` : '')
    : r.view === 'components' && r.name ? `/components/${encodeURIComponent(r.name)}` : `/${r.view}`;
  return (appBase() + tail) || '/';
}
