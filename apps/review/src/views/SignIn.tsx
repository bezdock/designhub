import { useState } from 'react';
import { Button } from '../ui/Button';

export function SignIn({ error, onToken }: { error?: string; onToken: (t: string, remember: boolean) => void }) {
  const [token, setToken] = useState('');
  const [remember, setRemember] = useState(false);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4">
      <div>
        <h1 className="text-title text-ink">DesignHub Review</h1>
        <p className="mt-1 text-body text-ink-muted">Approve or reject the design changes agents propose. Decisions are commits on the pull request; you merge on GitHub.</p>
      </div>
      {error && <p role="alert" className="text-body-sm text-status-deprecated">Sign-in failed: {error === 'not_configured' ? 'the GitHub App is not set up yet. Open /setup.' : error}</p>}
      <a href="/api/auth/login" className="inline-flex h-8 items-center justify-center rounded-control bg-approve px-3 text-body-sm font-medium text-on-approve">Sign in with GitHub</a>
      <details className="text-body-sm text-ink-muted">
        <summary className="cursor-default">Use a fine-grained token instead</summary>
        <form className="mt-3 grid gap-2" onSubmit={(e) => { e.preventDefault(); if (token.trim()) onToken(token.trim(), remember); }}>
          <label htmlFor="pat" className="text-ink">Token with Contents and Pull requests write access</label>
          <input id="pat" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} className="h-8 rounded-control border border-line bg-panel px-2 text-body text-ink" />
          <label className="flex items-center gap-2"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember on this device</label>
          <Button type="submit">Continue</Button>
        </form>
      </details>
      <a href="/?demo" className="text-body-sm text-ink-muted underline">Try it with the sample repo (nothing is written to GitHub)</a>
    </main>
  );
}
