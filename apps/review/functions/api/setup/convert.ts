/** Finish the GitHub App manifest flow: trade the one-time code for the new app's credentials. */
export const onRequestPost: PagesFunction = async ({ request }) => {
  const { code } = (await request.json()) as { code?: string };
  if (!code || !/^[\w-]+$/.test(code)) return Response.json({ error: 'missing code' }, { status: 400 });
  const res = await fetch(`https://api.github.com/app-manifests/${code}/conversions`, {
    method: 'POST',
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'designhub-review' },
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) return Response.json({ error: data.message ?? 'conversion failed' }, { status: res.status });
  const { slug, html_url, client_id, client_secret } = data;
  return Response.json({ slug, html_url, client_id, client_secret }, { headers: { 'Cache-Control': 'no-store' } });
};
