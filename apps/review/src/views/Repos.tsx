import type { ReactNode } from 'react';
import type { Loaded } from '../lib/model';
import { repoKey, type Target } from '../lib/source';
import type { View } from '../lib/route';
import { RepoShots } from './Proposal';

const GLASS = 'rounded-sheet border border-line bg-panel/75 shadow-lg shadow-edge backdrop-blur-xl';
const PARTS = [['screens', 'Screens'], ['components', 'Components'], ['icons', 'Icons'], ['flows', 'Flows']] as const;

interface Repo { name: string; targets: { key: string; loaded: Loaded }[] }

/** One card per connected repo, from the design/ folders the app read: what waits for review, what is approved, open pull requests. */
export function Repos({ entries, waiting, waitingIn, current, onPick, part, onPart, children }: {
  entries: { key: string; loaded: Loaded }[];
  /** items waiting in the inbox, per repo */
  waiting: Map<string, number>;
  /** items waiting in the inbox, per branch or pull request */
  waitingIn: Map<string, number>;
  current?: string;
  onPick: (key: string) => void;
  part: View;
  onPart: (v: View) => void;
  children: ReactNode;
}) {
  const repos = new Map<string, Repo>();
  for (const e of entries) {
    const name = repoKey(e.loaded.target.repo);
    const r = repos.get(name) ?? { name, targets: [] };
    r.targets.push(e);
    repos.set(name, r);
  }
  const on = part === 'repos' ? 'screens' : part;
  return (
    <>
      <p className="text-body text-ink-muted">Each repo keeps its design in a <code className="font-mono text-code text-ink">design/</code> folder.</p>
      <ul className="mt-4 grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
        {[...repos.values()].map((r) => {
          const main = r.targets.find((t) => t.loaded.target.kind !== 'pr') ?? r.targets[0]!;
          const d = main.loaded.design;
          const approved = main.loaded.items.filter((i) => i.status === 'approved').length;
          const prs = r.targets.filter((t) => t.loaded.target.kind === 'pr');
          const sel = r.targets.some((t) => t.key === current);
          return (
            <li key={r.name}>
              <button type="button" onClick={() => onPick(main.key)} aria-pressed={sel}
                className={`block w-full p-4 text-left transition-shadow duration-(--motion-duration-fast) ${GLASS} ${sel ? 'ring-2 ring-ink/60' : 'hover:shadow-xl'}`}>
                <span className="flex items-baseline justify-between gap-3">
                  <b className="truncate font-mono text-body-sm font-semibold text-ink">{r.name}</b>
                  <span className="shrink-0 text-caption text-ink-muted">{main.loaded.target.ref}</span>
                </span>
                <span className="mt-3 block"><RepoShots loaded={main.loaded} /></span>
                <span className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-body-sm">
                  <span className="text-ink-muted"><b className="font-semibold text-ink">{waiting.get(r.name) ?? 0}</b> waiting</span>
                  <span className="text-ink-muted"><b className="font-semibold text-ink">{approved}</b> approved</span>
                  <span className="text-ink-muted"><b className="font-semibold text-ink">{prs.length}</b> open {prs.length === 1 ? 'pull request' : 'pull requests'}</span>
                </span>
                <span className="mt-2 block truncate text-caption text-ink-muted">{main.loaded.items.filter((i) => i.kind === 'screen' && !i.variantOf && !i.path.startsWith('design/patterns/')).length} screens · {d.tokenFiles.length} token files · {d.contracts.length} components · {d.icons.length} icons</span>
              </button>
            </li>
          );
        })}
      </ul>

      {(() => {
        const prs = entries.filter((e) => e.loaded.target.kind === 'pr');
        if (!prs.length) return null;
        const names = [...new Set(prs.map((e) => repoKey(e.loaded.target.repo)))];
        return (
          <section className="mt-6" aria-label="Activity">
            <h2 className="flex justify-between text-caption font-semibold text-ink-muted"><span>Activity{names.length === 1 ? ` · ${names[0]}` : ''}</span><span>from GitHub</span></h2>
            <ul className={`mt-2.5 divide-y divide-line px-1.5 py-1 ${GLASS}`}>
              {prs.map((e) => (
                <li key={e.key}>
                  <button type="button" onClick={() => onPick(e.key)} aria-pressed={e.key === current} className={`-mx-0 flex w-full items-start gap-3 rounded-row px-2.5 py-2.5 text-left ${e.key === current ? 'bg-ink/6' : 'hover:bg-ink/4'}`}>
                    <span aria-hidden className="mt-1.75 size-1.75 shrink-0 rounded-full bg-accent" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body text-ink">{label(e.loaded.target)}</span>
                      <span className="block truncate font-mono text-code text-ink-muted">{repoKey(e.loaded.target.repo)} · {e.loaded.target.ref}</span>
                    </span>
                    <span className="shrink-0 text-caption text-ink-muted">{waitingIn.get(e.key) ?? 0} waiting</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })()}

      <div data-theme="dark" className="mt-4.5 overflow-hidden rounded-sheet border border-line bg-canvas text-ink">
        <div className="flex items-center gap-1.5 border-b border-line px-3.5 py-2.5">
          {[0, 1, 2].map((i) => <i key={i} className="size-2 rounded-full bg-line" />)}
          <span className="ml-1.5 font-mono text-kbd text-ink-faint">add another repo</span>
        </div>
        <div className="px-3.5 py-3 font-mono text-code leading-relaxed">
          <div>$ npx @bezdock/designhub init</div>
          <div className="text-ink-muted">Then install the DesignHub GitHub App on the repo, and it shows up here.</div>
        </div>
      </div>

      <section className="mt-8">
        <div role="tablist" aria-label="Design" className="flex w-fit gap-1 rounded-row border border-line bg-sunken p-1">
          {PARTS.map(([id, l]) => (
            <button key={id} type="button" role="tab" aria-selected={on === id} onClick={() => onPart(id)}
              className={`h-9 rounded-control px-3 text-body-sm font-semibold ${on === id ? 'bg-raised text-ink shadow-sm shadow-edge' : 'text-ink-muted hover:text-ink'}`}>{l}</button>
          ))}
        </div>
        <div className="mt-5">{children}</div>
      </section>

    </>
  );
}

function label(t: Target) {
  return t.kind === 'pr' ? `#${t.number} ${t.title ?? t.ref}` : t.ref;
}
