import { Mark } from '../ui/Icon';

export function SignIn({ error }: { error?: string }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <Mark size={40} />
        <h1 className="mt-6 text-title text-ink">Review design changes</h1>
        <p className="mt-2 text-body text-ink-muted">Agents propose tokens, components, icons and flows. You approve or reject each one here; a submitted review is one commit on the pull request, and you merge on GitHub.</p>
        {error && (
          <p role="alert" className="mt-4 rounded-control border border-reject px-3 py-2 text-body-sm text-status-deprecated">
            {error === 'signins_paused' ? <>Sign-in is paused for maintenance. Please try again in a few minutes.</>
              : error === 'session_secret' ? <>Sign-in isn't set up on this server yet: its SESSION_SECRET is missing or shorter than 32 characters. <a className="underline" href="/docs/self-hosting#create-the-github-app">See how to set it</a>.</>
              : <>Sign-in failed: {error === 'not_configured' ? <>the GitHub App is not set up yet. <a className="underline" href="/setup">Set it up</a>.</> : error}</>}
          </p>
        )}
        <a href="/api/auth/login" className="mt-8 flex h-11 items-center justify-center rounded-control bg-ink text-body font-medium text-canvas hover:opacity-90">Sign in with GitHub</a>
        <a href="/?demo" className="mt-3 flex h-11 items-center justify-center rounded-control border border-line-strong bg-panel text-body font-medium text-ink hover:bg-sunken">Try the demo</a>
        <p className="mt-2 text-center text-caption text-ink-muted">The demo uses a sample repo and never writes to GitHub.</p>
        <p className="mt-6 text-body-sm text-ink-muted">Setting up your own install? <a href="/setup" className="text-ink">Set up sign-in</a></p>
      </div>
    </main>
  );
}
