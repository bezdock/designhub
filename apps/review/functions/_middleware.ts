/**
 * One canonical domain. Sign-in only works on the domain the GitHub App's callback URL names,
 * so the other domains redirect here (path and query kept) instead of each needing its own callback.
 */
export const CANONICAL = 'designhub.bezdock.com';
const ALIASES = new Set(['dh.bezdock.com', 'designhub-7j9.pages.dev']);

export const onRequest: PagesFunction = ({ request, next }) => {
  const url = new URL(request.url);
  if (!ALIASES.has(url.hostname)) return next();
  url.hostname = CANONICAL;
  return Response.redirect(url.toString(), 301);
};
