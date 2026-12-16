// What every request goes through before its route: one canonical domain, the kill switches, one log line per API call,
// the maintenance banner on HTML pages and noindex outside the public pages. Shared by the Pages middleware and the Node server.
import { type FlagsEnv, gate, readFlags, withBanner } from './flags';
import { observe } from './log';

export interface SiteEnv extends FlagsEnv {
  /** The public address of a self-hosted install, such as https://review.example.com. Unset on designhub.bezdock.com. */
  DESIGNHUB_URL?: string;
  /** "app" serves only the review app: no landing page, legal pages, free tools or sitemap, and nothing indexed.
   *  The Docker image sets it. Unset (or "site") on designhub.bezdock.com, which is also the public website. */
  DESIGNHUB_MODE?: string;
}

/** The hosted app's domain. Sign-in only works on the domain the GitHub App's callback URL names. */
const CANONICAL = 'designhub.bezdock.com';
const HOSTED_URL = `https://${CANONICAL}`;
/** Other domains of the hosted app, redirected to CANONICAL instead of each needing its own callback. */
const ALIASES = new Set(['dh.bezdock.com', 'designhub-7j9.pages.dev']);

/** The app's own public address: DESIGNHUB_URL on a self-hosted install, the hosted domain otherwise. */
export const siteUrl = (env?: SiteEnv) => (env?.DESIGNHUB_URL?.trim().replace(/\/+$/, '') || HOSTED_URL);
const siteHost = (env?: SiteEnv) => {
  try { return new URL(siteUrl(env)).hostname; } catch { return CANONICAL; }
};

/** True when this install is only the review app, as a self-hosted one usually is. */
const appOnly = (env?: SiteEnv) => env?.DESIGNHUB_MODE?.trim().toLowerCase() === 'app';

/** Where the review app lives: /app on the public website, where / is the landing page; / on an app-only install. */
export const appPath = (env?: SiteEnv) => (appOnly(env) ? '/' : '/app');

/** App links from before the app moved to /app: /?demo, /?signin, /?repo=… */
const OLD_APP_LINK = /[?&](?:demo|signin|repo)(?:[=&]|$)/;

/** Pages of the public website that a self-hosted, app-only install doesn't serve. */
const SITE_ONLY = /^\/(?:privacy|terms|security)(?:\.html)?$|^\/tools(?:\/.*)?$|^\/(?:sitemap\.xml|llms\.txt|llms-full\.txt)$/;
const moved = (location: string) => new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store' } });
const notFound = () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex' } });

/** Paths the review app's single page answers (src/lib/route.ts): its views, /review/<kind>/<name> and /screens/<id>, under /app on the website.
 *  Any other path that falls back to that page is a 404. */
const APP_VIEW = /^(?:\/(?:repos|screens|tokens|icons|components|flows|code|start)\/?|\/review\/[^/]+\/[^/]+|\/screens\/[^/]+)$/;
const isAppRoute = (app: boolean, path: string) => {
  if (path === '/' || path === '/setup') return true;
  if (app) return APP_VIEW.test(path);
  return path === '/app' || path === '/app/' || (path.startsWith('/app/') && APP_VIEW.test(path.slice(4)));
};
/** The page for an unknown path. Plain HTML styled with the site's own tokens; its one script is the /theme.js file, so it passes the CSP. */
const notFoundPage = (app: boolean) => new Response(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Page not found · DesignHub</title>
    <script src="/theme.js"></script>
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="/tokens.css" />
    <link rel="stylesheet" href="/docs.css" />
  </head>
  <body>
    <main class="not-found">
      <h1>Page not found</h1>
      <p>There is nothing at this address. It may have moved, or the link has a typo.</p>
      <p>${app ? '<a href="/">Open the review app</a>' : '<a href="/">Home</a> · <a href="/docs/">Docs</a> · <a href="/app?demo">Live demo</a>'}</p>
    </main>
  </body>
</html>
`, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });

/** Public pages search engines may index, on the canonical domain only. */
const INDEXABLE_PATHS = new Set(['/', '/privacy', '/terms', '/security', '/tools/contrast', '/tools/tokens']);

/** Only the signed-out landing, the legal pages, the free tools and /docs/* on the canonical domain are for search engines. The review app (?demo, ?signin, /setup,
 *  any other path), staging and preview deploys serve the same HTML, so they are marked noindex. */
export const indexable = (url: URL, host = CANONICAL) =>
  url.hostname === host && (INDEXABLE_PATHS.has(url.pathname) || /^\/docs\/([a-z0-9-]+)?$/.test(url.pathname))
  && !url.searchParams.has('demo') && !url.searchParams.has('signin');

/** Handle one request: `next` produces the route's or the static file's response. */
export async function site(request: Request, env: SiteEnv | undefined, next: () => Promise<Response>): Promise<Response> {
  const url = new URL(request.url);
  // The aliases belong to the hosted app; a self-hosted install answers on whatever domains point at it.
  if (!env?.DESIGNHUB_URL && ALIASES.has(url.hostname)) {
    url.hostname = CANONICAL;
    return Response.redirect(url.toString(), 301);
  }
  const app = appOnly(env);
  // One address for the app per install: /app on the website, / on an app-only install. The browser keeps any #fragment.
  if (!app && url.pathname === '/' && OLD_APP_LINK.test(url.search)) return moved(`/app${url.search}`);
  if (app && (url.pathname === '/app' || url.pathname === '/app/')) return moved(`/${url.search}`);
  if (app && !url.pathname.startsWith('/api/')) {
    if (SITE_ONLY.test(url.pathname)) return notFound();
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  // A signed-out visit to the app's own address goes to the sign-in screen. Signed-in people (the dh_in cookie) and ?demo, ?repo and the like keep the plain URL.
  const home = appPath(env);
  if ((url.pathname === home || url.pathname === `${home}/`) && !url.search && !/(?:^|;\s*)dh_in=1/.test(request.headers.get('Cookie') ?? '')) {
    return moved(`${home}?signin`);
  }
  // API calls: kill switches first, then one structured log line per request.
  if (url.pathname.startsWith('/api/')) {
    return observe(request, async () => gate(request, await readFlags(env)) ?? (await next()));
  }
  const res = await next();
  if (!res.headers.get('Content-Type')?.includes('text/html')) return res;
  // Static hosts fall back to the app's page for any path. Only the app's own routes should get it.
  if (res.ok && !isAppRoute(app, url.pathname) && (await res.clone().text()).includes('/route-guard.js')) return notFoundPage(app);
  const page = await withBanner(res, (await readFlags(env)).banner);
  if (!app && indexable(url, siteHost(env))) return page;
  // On an app-only install, / is the app, so tell the page not to show the landing to a signed-in visitor.
  const out = app ? await markAppRoot(page) : new Response(page.body, page);
  out.headers.set('X-Robots-Tag', 'noindex');
  return out;
}

/** Adds data-dh-app-root to <html>, which src/lib/route.ts and public/route-guard.js read. */
async function markAppRoot(res: Response): Promise<Response> {
  const html = (await res.text()).replace(/<html\b/i, '<html data-dh-app-root');
  const headers = new Headers(res.headers);
  headers.delete('Content-Length');
  return new Response(html, { status: res.status, statusText: res.statusText, headers });
}
