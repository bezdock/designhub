import { type ReactNode, useState } from 'react';
import { BezdockLockup, Mark } from '../ui/Icon';
import gen from './generate.json';

/** The React that `designhub gen` writes for the sample's landing screen (generate.json, checked against the CLI). */
const CODE = gen.react.head.slice(0, 16);

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-panel border border-line bg-panel py-1.5 pr-1.5 pl-4 shadow-edge">
      <code className="min-w-0 flex-1 py-1 font-mono text-code text-ink [overflow-wrap:anywhere]">{text}</code>
      <button type="button" aria-label={`Copy ${text}`} onClick={() => { void navigator.clipboard?.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}
        className="h-8 shrink-0 rounded-control px-2 text-body text-ink-muted hover:bg-sunken hover:text-ink">{done ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

function Step({ n, title, children, visual }: { n: number; title: string; children: ReactNode; visual: ReactNode }) {
  return (
    <li className="grid gap-6 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:items-center md:gap-16">
      <div>
        <p className="font-mono text-body text-ink-faint">0{n}</p>
        <h3 className="mt-2 text-title text-ink">{title}</h3>
        <p className="mt-3 text-body text-ink-muted">{children}</p>
      </div>
      <div className="min-w-0">{visual}</div>
    </li>
  );
}

/* ---------- page ---------- */

export function Landing({ signedIn = false }: { signedIn?: boolean }) {
  return (
    <div className="min-h-dvh overflow-x-clip">
      <a href="#main" className="sr-only z-40 rounded-control bg-raised px-3 py-2 text-body text-ink focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 md:px-6">
          <a href="/" className="inline-flex items-center gap-3 text-title-sm text-ink"><Mark size={22} />DesignHub</a>
          {/* same links, order and sizes as siteHeader() in scripts/docs.mjs */}
          <nav aria-label="Site" className="ml-auto flex items-center gap-1 text-body-sm">
            <a href="/docs/" className="inline-flex h-9 items-center rounded-control px-2 text-ink-muted hover:text-ink sm:px-3">Docs</a>
            <a href="/tools/contrast" className="hidden h-9 items-center rounded-control px-3 text-ink-muted hover:text-ink sm:inline-flex">Tools</a>
            <a href="/app?demo" className="inline-flex h-9 items-center rounded-control px-2 text-ink-muted hover:text-ink sm:px-3">Demo</a>
            <a href="https://github.com/bezdock/designhub" rel="noopener" className="hidden h-9 items-center rounded-control px-3 text-ink-muted hover:text-ink sm:inline-flex">GitHub</a>
            <a href={signedIn ? '/app' : '/app?signin'} className="ml-2 inline-flex h-9 items-center rounded-control border border-line bg-raised px-2 font-medium text-ink hover:bg-sunken sm:px-3">{signedIn ? 'Open app' : 'Sign in'}</a>
          </nav>
        </div>
      </header>

      <main id="main">
        <section className="mx-auto max-w-6xl px-4 pt-20 pb-24 md:px-6 md:pt-32 md:pb-32">
          <h1 className="max-w-3xl text-[clamp(2.25rem,6vw,4rem)] leading-[1.04] font-semibold tracking-[-0.035em] text-ink">Agents design it. You approve it. The code follows.</h1>
          <p className="mt-6 max-w-xl text-body text-ink-muted">Claude Code designs screens, tokens and components in your repo. You keep the version you like, and DesignHub builds it as React, Expo or HTML.</p>
          <a href="/app?demo" className="mt-10 inline-flex h-11 items-center rounded-control bg-ink px-5 text-body font-medium text-canvas hover:opacity-90">Open the demo</a>
          <picture>
            <source media="(max-width: 47.99rem)" srcSet="/shots/inbox-phone.jpg" />
            <img src="/shots/inbox.jpg" alt="The DesignHub review app: a list of proposed changes beside a component, with Approve and Reject" width={1280} height={800} fetchPriority="high"
              className="mt-16 w-full rounded-sheet border border-line shadow-lg shadow-edge max-md:mx-auto max-md:max-w-sm md:mt-24" />
          </picture>
        </section>

        <section className="border-t border-line" aria-labelledby="how">
          <div className="mx-auto max-w-6xl px-4 py-24 md:px-6 md:py-32">
            <h2 id="how" className="text-title text-ink">How it works</h2>
            <ol className="mt-16 grid gap-24 md:gap-32">
              <Step n={1} title="Describe it" visual={<p className="border-l-2 border-line-strong pl-5 text-title text-ink">"Design the Ledgerline landing page. Two versions, mobile first."</p>}>
                Ask Claude Code in plain words. It writes the screens, with their states and interactions, to <code className="font-mono text-ink">design/</code> in your repo, using your tokens and components.
              </Step>
              <Step n={2} title="Keep one version" visual={<img src="/shots/versions.jpg" alt="Two versions of the Ledgerline landing screen side by side, each with a Use this one button" loading="lazy" className="w-full rounded-panel border border-line" />}>
                Each version renders in the review app on the pull request. You, or your team, keep one and leave comments. Nothing ships until you approve it.
              </Step>
              <Step n={3} title="Get the code" visual={
                <div className="overflow-hidden rounded-panel border border-line bg-panel">
                  <p className="border-b border-line px-4 py-3 font-mono text-body text-ink-muted">designhub gen landing --target react</p>
                  <pre className="overflow-x-auto px-4 py-4 font-mono text-code leading-relaxed text-ink" tabIndex={0} aria-label={gen.react.path}>{CODE.join('\n')}</pre>
                </div>
              }>
                The approved screen becomes React, Expo or HTML. No model runs at this step, so the same screen gives the same code every time. Agents that write UI later are held to the approved system.
              </Step>
            </ol>
          </div>
        </section>

        <section id="install" className="border-t border-line">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-24 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-16 md:px-6 md:py-32">
            <div>
              <h2 className="text-title text-ink">Install</h2>
              <p className="mt-3 text-body text-ink-muted">A Claude Code plugin. With no <code className="font-mono text-ink">design/</code> folder yet, Claude proposes one from your existing CSS.</p>
            </div>
            <div className="grid min-w-0 content-start gap-3">
              <Copy text="/plugin marketplace add bezdock/designhub" />
              <Copy text="/plugin install designhub@designhub" />
              <p className="mt-4 text-body text-ink-muted">Or set up the whole team, with the CI check, in one step:</p>
              <Copy text="npx @bezdock/designhub init" />
            </div>
          </div>
        </section>
      </main>

      {/* Bezdock footer (bezdock.com guidelines): trademark notice left, maker lockup right; .bz-footer type, colour, rule and spacing; stacks on phones */}
      <footer className="mx-auto max-w-6xl px-4 md:px-6">
        <div className="flex flex-col items-start gap-x-6 gap-y-3 border-t border-line pt-6 pb-9 text-body text-ink-muted sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <span>&copy; 2026 Bezdock&trade;. All rights reserved.</span>
          <div className="grid grid-cols-2 gap-x-8 gap-y-2 sm:flex sm:gap-x-4">
            <nav aria-label="Product" className="grid content-start gap-2 sm:flex sm:gap-x-4">
              <a href="/docs/" className="hover:text-ink">Docs</a>
              <a href="/tools/contrast" className="hover:text-ink">Contrast checker</a>
              <a href="/tools/tokens" className="hover:text-ink">Token checker</a>
              <a href="https://github.com/bezdock/designhub" rel="noopener" className="hover:text-ink">GitHub</a>
            </nav>
            <nav aria-label="Legal" className="grid content-start gap-2 sm:flex sm:gap-x-4">
              <a href="/privacy" className="hover:text-ink">Privacy</a>
              <a href="/terms" className="hover:text-ink">Terms</a>
              <a href="/security" className="hover:text-ink">Security</a>
            </nav>
          </div>
          <span className="inline-flex items-center gap-[0.35em]">DesignHub is a tool by <BezdockLockup className="text-title-sm" /></span>
        </div>
      </footer>
    </div>
  );
}
