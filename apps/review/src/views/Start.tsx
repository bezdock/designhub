import { type ReactNode, useState } from 'react';
import { Icon } from '../ui/Icon';

const AGENTS = [
  { id: 'claude', label: 'Claude Code' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'codex', label: 'Codex CLI' },
  { id: 'gemini', label: 'Gemini CLI' },
] as const;
type Agent = (typeof AGENTS)[number]['id'];

/** The setup steps from the README, per agent. Every command is one the CLI or plugin has. */
function steps(a: Agent) {
  return [
    a === 'claude'
      ? { title: 'Add the plugin', sub: 'The MCP server, the edit hooks and the skills, in Claude Code.', cmd: '/plugin marketplace add bezdock/designhub\n/plugin install designhub@designhub' }
      : { title: 'Set up the repo', sub: a === 'cursor' ? 'Writes the MCP server config and the Cursor rules. Commit what it writes.' : `Writes the MCP server config, the rules and the guard hooks for ${AGENTS.find((x) => x.id === a)!.label}. Commit what it writes.`, cmd: `npx @bezdock/designhub init --agent ${a}` },
    a === 'claude'
      ? { title: 'Set up the repo for your team', sub: 'Adds the plugin to the repo settings and writes the CI check. Commit what it writes.', cmd: 'npx @bezdock/designhub init' }
      : { title: 'Add the CI check', sub: 'Validates design/ and the UI files on every pull request.', cmd: 'uses: bezdock/designhub/check@v1' },
    { title: 'Require the review check', sub: 'In GitHub, Settings, Branches: make "DesignHub review" required. Only the DesignHub GitHub App posts it, so an agent cannot approve its own work.', cmd: '' },
    { title: 'Ask for a screen', sub: 'With no design/ yet, the agent proposes one first. Everything lands on a pull request for you to review here.', cmd: '> design a welcome screen' },
  ];
}

export function Start({ children }: { children: ReactNode }) {
  const [agent, setAgent] = useState<Agent>('claude');
  const [done, setDone] = useState<boolean[]>([false, false, false, false]);
  const [copied, setCopied] = useState(-1);
  const n = done.filter(Boolean).length;
  const tick = (i: number, v = !done[i]) => setDone((d) => d.map((x, j) => (j === i ? v : x)));
  return (
    <main className="min-w-0 flex-1 px-4 pb-14 md:px-9">
      {children}
      <div className="mt-8 flex items-center gap-3">
        <h2 className="text-body-lg font-semibold text-ink">Set up your agent in a repo</h2>
        <span className={`ml-auto inline-flex h-6 shrink-0 items-center rounded-full border border-line px-2.25 text-caption font-[550] ${n === 4 ? 'text-status-approved' : 'text-ink-muted'}`}>{n} of 4 done</span>
      </div>
      <div role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={4} aria-valuenow={n} className="mt-3 h-1 overflow-hidden rounded-full bg-ink/10"><span className="block h-full bg-approve transition-[width] duration-(--motion-duration-slow)" style={{ width: `${n * 25}%` }} /></div>
      <div role="group" aria-label="Your agent" className="mt-4.5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
        {AGENTS.map((x) => (
          <button key={x.id} type="button" aria-pressed={agent === x.id} onClick={() => setAgent(x.id)}
            className={`h-9 shrink-0 rounded-full border px-3.5 text-body-sm font-medium transition-colors duration-(--motion-duration-fast) ${agent === x.id ? 'border-ink bg-ink text-canvas' : 'border-line text-ink hover:bg-ink/6'}`}>{x.label}</button>
        ))}
      </div>
      <ol className="mt-5 grid gap-3 md:grid-cols-2">
        {steps(agent).map((s, i) => (
          <li key={s.title} className={`rounded-sheet border border-line bg-panel/75 p-4 shadow-lg shadow-edge backdrop-blur-xl transition-opacity duration-(--motion-duration-slow) ${done[i] ? 'opacity-60' : ''}`}>
            <div className="flex items-start gap-3">
              <button type="button" aria-label={`Mark "${s.title}" done`} aria-pressed={done[i]} onClick={() => tick(i)}
                className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full border transition-colors duration-(--motion-duration-fast) ${done[i] ? 'border-approve bg-approve text-on-approve' : 'border-line-strong'}`}>
                {done[i] && <Icon name="check" size={14} />}
              </button>
              <div className="min-w-0">
                <h3 className="text-body-lg font-semibold text-ink">{s.title}</h3>
                <p className="mt-1 text-body text-ink-muted">{s.sub}</p>
              </div>
            </div>
            {s.cmd && <div data-theme="dark" className="mt-3 flex items-start gap-3 rounded-panel bg-canvas py-2 pr-2 pl-3.5 text-ink">
              <code className="min-w-0 flex-1 py-1 font-mono text-code whitespace-pre-wrap [overflow-wrap:anywhere]">{s.cmd}</code>
              <button type="button" aria-label={`Copy: ${s.title}`} onClick={() => { void navigator.clipboard?.writeText(s.cmd); setCopied(i); tick(i, true); setTimeout(() => setCopied(-1), 1400); }}
                className="h-7 shrink-0 rounded-control bg-raised px-2.5 text-caption text-ink-muted hover:text-ink">{copied === i ? 'Copied' : 'Copy'}</button>
            </div>}
          </li>
        ))}
      </ol>
      <p className="mt-5 text-body-sm text-ink-muted">Your design is plain files in <code className="font-mono text-code text-ink">design/</code>, versioned with your code. <a href="/docs/getting-started" className="underline hover:text-ink">Getting started</a></p>
    </main>
  );
}
