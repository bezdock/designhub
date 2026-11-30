import { useState } from 'react';
import { Button } from '../ui/Button';
import { Mark } from '../ui/Icon';

export function SignIn({ error, onToken }: { error?: string; onToken: (t: string, remember: boolean) => void }) {
  const [token, setToken] = useState('');
  const [remember, setRemember] = useState(false);
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <Mark size={40} />
        <h1 className="mt-6 text-title text-ink">Review design changes</h1>
        <p className="mt-2 text-body text-ink-muted">Agents propose tokens, components, icons and flows. You approve or reject each one here; every decision is a commit on the pull request, and you merge on GitHub.</p>
        {error && (
          <p role="alert" className="mt-4 rounded-control border border-reject px-3 py-2 text-body-sm text-status-deprecated">
            Sign-in failed: {error === 'not_configured' ? <>the GitHub App is not set up yet. <a className="underline" href="/setup">Set it up</a>.</> : error}
          </p>
        )}
        <a href="/api/auth/login" className="mt-8 flex h-11 items-center justify-center rounded-control bg-ink text-body font-medium text-canvas hover:opacity-90">Sign in with GitHub</a>
        <a href="/?demo" className="mt-3 flex h-11 items-center justify-center rounded-control border border-line-strong bg-panel text-body font-medium text-ink hover:bg-sunken">Try the demo</a>
        <p className="mt-2 text-center text-caption text-ink-muted">The demo uses a sample repo and never writes to GitHub.</p>
        <details className="mt-8 border-t border-line pt-4 text-body-sm text-ink-muted">
          <summary className="cursor-pointer">Use a fine-grained token instead</summary>
          <form className="mt-3 grid gap-3" onSubmit={(e) => { e.preventDefault(); if (token.trim()) onToken(token.trim(), remember); }}>
            <label htmlFor="pat" className="text-ink">Token with Contents and Pull requests write access</label>
            <input id="pat" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} className="h-11 rounded-control border border-line-strong bg-panel px-3 text-body text-ink" />
            <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember on this device</label>
            <Button type="submit" size="lg">Continue</Button>
          </form>
        </details>
        <p className="mt-6 text-body-sm text-ink-muted">Setting up your own install? <a href="/setup" className="text-ink">Set up sign-in</a></p>
      </div>
    </main>
  );
}
