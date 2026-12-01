/**
 * One canonical domain. Sign-in only works on the domain the GitHub App's callback URL names,
 * so the other domains redirect here (path and query kept) instead of each needing its own callback.
 */
export const CANONICAL = 'designhub.bezdock.com';
const ALIASES = new Set(['dh.bezdock.com', 'designhub-7j9.pages.dev']);

/** Only the signed-out landing on the canonical domain is for search engines. The review app (?demo, ?signin, /setup, any other path)
 *  and preview deploys serve the same HTML, so they are marked noindex. */
export const indexable = (url: URL) => url.hostname === CANONICAL && url.pathname === '/' && !url.searchParams.has('demo') && !url.searchParams.has('signin');

export const onRequest: PagesFunction = async ({ request, next }) => {
  const url = new URL(request.url);
  if (!ALIASES.has(url.hostname)) {
    const res = await next();
    if (indexable(url) || !res.headers.get('Content-Type')?.includes('text/html')) return res;
    const out = new Response(res.body, res);
    out.headers.set('X-Robots-Tag', 'noindex');
    return out;
  }
  url.hostname = CANONICAL;
  return Response.redirect(url.toString(), 301);
};
