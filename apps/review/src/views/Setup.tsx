import { useEffect, useState } from 'react';
import { Button } from '../ui/Button';
import { routePath } from '../lib/route';
import { Mark } from '../ui/Icon';

interface Created { id: number; slug: string; html_url: string; client_id: string; client_secret: string; pem: string; webhook_secret?: string | null }

/** GitHub refuses webhook addresses it can't reach, so a local install gets the hook switched off. */
const hookFor = (origin: string) => {
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return local ? { url: origin, active: false } : { url: `${origin}/api/webhooks/github`, active: true };
};

/** One-click GitHub App creation via the manifest flow, then the two values to paste into Cloudflare. */
export function Setup() {
  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  const [org, setOrg] = useState('');
  const [created, setCreated] = useState<Created>();
  const [error, setError] = useState<string>();
  const origin = location.origin;

  useEffect(() => {
    if (!code) return;
    fetch('/api/setup/convert', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DesignHub': '1' }, body: JSON.stringify({ code }) })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setCreated(j); history.replaceState(null, '', '/setup'); })
      .catch((e: Error) => setError(e.message));
  }, [code]);

  const manifest = {
    name: 'DesignHub Review',
    url: origin,
    redirect_url: `${origin}/setup`,
    callback_urls: [`${origin}/api/auth/callback`],
    // after choosing repos on GitHub, people land on the list of them
    setup_url: `${origin}${routePath({ view: 'start' })}`,
    setup_on_update: true,
    hook_attributes: hookFor(origin),
    public: false,
    default_permissions: { contents: 'write', pull_requests: 'write', checks: 'write', metadata: 'read' },
    default_events: ['push', 'pull_request'],
  };
  const action = org.trim() ? `https://github.com/organizations/${encodeURIComponent(org.trim())}/settings/apps/new` : 'https://github.com/settings/apps/new';

  return (
    <main className="mx-auto grid max-w-lg gap-6 px-4 py-12">
      <Mark size={40} />
      <h1 className="text-title text-ink">Set up GitHub sign-in</h1>
      {error && <p role="alert" className="text-body-sm text-status-deprecated">{error}</p>}
      {!created ? (
        <form method="post" action={action} className="grid gap-3">
          <p className="text-body text-ink-muted">Creates a private GitHub App with Contents, Pull requests and Checks write access. Checks let it record approvals that agents cannot fake. You review it on GitHub before it is created.</p>
          <label htmlFor="org" className="text-body-sm text-ink">Organization (leave empty for your personal account)</label>
          <input id="org" value={org} onChange={(e) => setOrg(e.target.value)} className="h-11 rounded-control border border-line-strong bg-panel px-3 text-body text-ink" />
          <input type="hidden" name="manifest" value={JSON.stringify(manifest)} />
          <Button type="submit" variant="approve" size="lg" className="mt-2">Create GitHub App</Button>
        </form>
      ) : (
        <ol className="grid list-decimal gap-4 pl-5 text-body text-ink">
          <li>Add these to your install: on Cloudflare, the Pages project's Settings, Variables and Secrets; with Docker, your .env file.
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-code">
              <dt>GITHUB_CLIENT_ID</dt><dd className="break-all select-all">{created.client_id}</dd>
              <dt>GITHUB_CLIENT_SECRET</dt><dd className="break-all select-all">{created.client_secret}</dd>
              <dt>GITHUB_APP_ID</dt><dd className="break-all select-all">{created.id}</dd>
              <dt>GITHUB_APP_PRIVATE_KEY</dt><dd><pre className="max-h-32 overflow-auto break-all whitespace-pre-wrap select-all">{created.pem}</pre></dd>
              {created.webhook_secret && <><dt>GITHUB_WEBHOOK_SECRET</dt><dd className="break-all select-all">{created.webhook_secret}</dd></>}
              <dt>SESSION_SECRET</dt><dd className="text-ink-muted">any random string of 32+ characters</dd>
            </dl>
            <p className="mt-1 text-body-sm text-ink-muted">Store the secrets as encrypted. The client secret, private key and webhook secret are shown only once.</p>
          </li>
          <li>Redeploy on Cloudflare, or restart the container, so they apply.</li>
          <li><a className="underline" href={`${created.html_url}/installations/new`}>Install the app</a> on the repos that have a design/ folder.</li>
          <li><a className="underline" href="/">Sign in</a>.</li>
        </ol>
      )}
    </main>
  );
}
