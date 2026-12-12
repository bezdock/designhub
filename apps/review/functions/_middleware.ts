import { type FlagsEnv, gate, readFlags, withBanner } from '../server/flags';
import { observe } from '../server/log';

/**
 * One canonical domain. Sign-in only works on the domain the GitHub App's callback URL names,
 * so the other domains redirect here (path and query kept) instead of each needing its own callback.
 */
export const CANONICAL = 'designhub.bezdock.com';
const ALIASES = new Set(['dh.bezdock.com', 'designhub-7j9.pages.dev']);

/** Public pages search engines may index, on the canonical domain only. */
export const INDEXABLE_PATHS = new Set(['/', '/privacy', '/terms', '/security', '/tools/contrast', '/tools/tokens']);

/** Only the signed-out landing, the legal pages, the free tools and /docs/* on the canonical domain are for search engines. The review app (?demo, ?signin, /setup,
 *  any other path), staging and preview deploys serve the same HTML, so they are marked noindex. */
export const indexable = (url: URL) =>
  url.hostname === CANONICAL && (INDEXABLE_PATHS.has(url.pathname) || /^\/docs\/([a-z0-9-]+)?$/.test(url.pathname))
  && !url.searchParams.has('demo') && !url.searchParams.has('signin');

export const onRequest: PagesFunction<FlagsEnv> = async ({ request, next, env }) => {
  const url = new URL(request.url);
  if (ALIASES.has(url.hostname)) {
    url.hostname = CANONICAL;
    return Response.redirect(url.toString(), 301);
  }
  // API calls: kill switches first, then one structured log line per request.
  if (url.pathname.startsWith('/api/')) {
    return observe(request, async () => gate(request, await readFlags(env)) ?? (await next()));
  }
  const res = await next();
  if (!res.headers.get('Content-Type')?.includes('text/html')) return res;
  const page = await withBanner(res, (await readFlags(env)).banner);
  if (indexable(url)) return page;
  const out = new Response(page.body, page);
  out.headers.set('X-Robots-Tag', 'noindex');
  return out;
};
