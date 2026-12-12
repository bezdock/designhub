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
export const CANONICAL = 'designhub.bezdock.com';
export const HOSTED_URL = `https://${CANONICAL}`;
/** Other domains of the hosted app, redirected to CANONICAL instead of each needing its own callback. */
const ALIASES = new Set(['dh.bezdock.com', 'designhub-7j9.pages.dev']);

/** The app's own public address: DESIGNHUB_URL on a self-hosted install, the hosted domain otherwise. */
export const siteUrl = (env?: SiteEnv) => (env?.DESIGNHUB_URL?.trim().replace(/\/+$/, '') || HOSTED_URL);
const siteHost = (env?: SiteEnv) => {
  try { return new URL(siteUrl(env)).hostname; } catch { return CANONICAL; }
};

/** True when this install is only the review app, as a self-hosted one usually is. */
export const appOnly = (env?: SiteEnv) => env?.DESIGNHUB_MODE?.trim().toLowerCase() === 'app';

/** Pages of the public website that a self-hosted, app-only install doesn't serve. */
const SITE_ONLY = /^\/(?:privacy|terms|security)(?:\.html)?$|^\/tools(?:\/.*)?$|^\/(?:sitemap\.xml|llms\.txt)$/;
const notFound = () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex' } });

/** Public pages search engines may index, on the canonical domain only. */
export const INDEXABLE_PATHS = new Set(['/', '/privacy', '/terms', '/security', '/tools/contrast', '/tools/tokens']);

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
  if (app && !url.pathname.startsWith('/api/')) {
    if (SITE_ONLY.test(url.pathname)) return notFound();
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    // The signed-out landing becomes the sign-in screen. Signed-in people (the dh_in cookie) and ?demo, ?repo and the like keep the plain URL.
    if (url.pathname === '/' && !url.search && !/(?:^|;\s*)dh_in=1/.test(request.headers.get('Cookie') ?? '')) {
      return new Response(null, { status: 302, headers: { Location: '/?signin', 'Cache-Control': 'no-store' } });
    }
  }
  // API calls: kill switches first, then one structured log line per request.
  if (url.pathname.startsWith('/api/')) {
    return observe(request, async () => gate(request, await readFlags(env)) ?? (await next()));
  }
  const res = await next();
  if (!res.headers.get('Content-Type')?.includes('text/html')) return res;
  const page = await withBanner(res, (await readFlags(env)).banner);
  if (!app && indexable(url, siteHost(env))) return page;
  const out = new Response(page.body, page);
  out.headers.set('X-Robots-Tag', 'noindex');
  return out;
}
