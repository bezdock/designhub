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

export type View = 'inbox' | 'repos' | 'screens' | 'tokens' | 'icons' | 'components' | 'flows' | 'code' | 'start';
/** Where the app is in its own address: /app/<view>, /app/review/<kind>/<name> and /app/screens/<screen> on the website, the same without /app on an app-only install. */
/** item is `<kind>/<name>`, such as component/cta. */
export interface AppRoute { view: View; item?: string; screen?: string }
const VIEW_PATHS: View[] = ['repos', 'screens', 'tokens', 'icons', 'components', 'flows', 'code', 'start'];

const appBase = () => (document.documentElement.hasAttribute('data-dh-app-root') ? '' : '/app');

export function readRoute(path = location.pathname): AppRoute {
  const rest = path.startsWith(appBase()) ? path.slice(appBase().length) : path;
  const [head = '', id, name] = rest.split('/').filter(Boolean).map(decodeURIComponent);
  if (head === 'review' && id && name) return { view: 'inbox', item: `${id}/${name}` };
  if (VIEW_PATHS.includes(head as View)) return { view: head as View, ...(head === 'screens' && id ? { screen: id } : {}) };
  return { view: 'inbox' };
}

/** The path for a route. The query (?demo) is kept, so the demo stays the demo. */
export function routePath(r: AppRoute): string {
  const tail = r.item ? `/review/${r.item.split('/').map(encodeURIComponent).join('/')}` : r.screen ? `/screens/${encodeURIComponent(r.screen)}` : r.view === 'inbox' ? '' : `/${r.view}`;
  return (appBase() + tail) || '/';
}
