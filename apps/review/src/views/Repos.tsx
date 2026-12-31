import { useState } from 'react';
import type { ReachedRepo } from '../lib/source';
import { Icon } from '../ui/Icon';

export interface RepoRow {
  repo: ReachedRepo;
  /** entry to open; missing when DesignHub has nothing to show for the repo yet */
  open?: string;
  waiting: number;
  /** the open pull request that brings design/, when the default branch has none */
  pull?: number;
  /** GitHub gave access to it while this page was open */
  added: boolean;
}

/** waiting: GitHub's repo picker is open in another tab. nothing: the person came back and no repo was new. */
export type Picking = 'waiting' | 'nothing';

/** Repos with nothing to show can run to hundreds when an account shares them all. */
const SHOWN = 6;
const primary = 'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-control bg-ink pr-3.5 pl-2.5 text-body-sm font-medium text-canvas hover:opacity-90 pointer-coarse:h-11';
const quiet = 'h-9 shrink-0 rounded-control border border-line px-3 text-body-sm font-medium text-ink hover:bg-ink/6 disabled:opacity-50 pointer-coarse:h-11';

function detail({ repo, open, waiting, pull }: RepoRow) {
  if (repo.archived) return 'Archived on GitHub, so it can\'t be reviewed';
  if (!open) return 'No design/ yet';
  return pull ? `design/ is on pull request ${pull}, not on ${repo.defaultBranch} yet` : `design/ on ${repo.defaultBranch}`;
}

/** The repos DesignHub can read, ruled and numbered like the board, and the way to GitHub's page for choosing more. */
export function Repos({ rows, demo, chooseUrl, picking, checking, onChoose, onCheck, onOpen }: {
  rows: RepoRow[]; demo: boolean; chooseUrl?: string; picking?: Picking; checking: boolean; onChoose: () => void; onCheck: () => void; onOpen: (key: string) => void;
}) {
  const [all, setAll] = useState(false);
  // what someone just added comes first, then what they can open
  const rank = (r: RepoRow) => (r.added ? 0 : 4) + (r.open ? 0 : r.repo.archived ? 2 : 1);
  const sorted = rows.toSorted((a, b) => rank(a) - rank(b));
  const must = sorted.filter((r) => r.added || r.open).length;
  const shown = all ? sorted : sorted.slice(0, Math.max(SHOWN, must));
  return (
    <section aria-labelledby="repos" className="mt-5 overflow-hidden rounded-sheet border border-line bg-panel/75 shadow-lg shadow-edge backdrop-blur-xl">
      <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 p-4">
        <h2 id="repos" className="text-body-lg font-semibold text-ink">Repos</h2>
        {demo ? <a href="?signin" className={`${primary} pl-3.5`}>Sign in</a>
          : chooseUrl && <a href={chooseUrl} target="_blank" rel="noopener" onClick={onChoose} className={primary}><Icon name="plus" size={16} />Add a repo</a>}
        <p className="col-span-2 text-body text-ink-muted">{demo ? 'The demo runs on a sample repo. Sign in with GitHub to add your own.' : 'DesignHub reads only the repos you choose on GitHub.'}</p>
      </div>
      {!demo && !chooseUrl && (
        <p className="max-w-3xl px-4 pb-4 text-body-sm text-ink-muted">
          This server has no GitHub App key, so it can't open GitHub's repo list for you. On GitHub, open Settings, then Applications (GitHub Apps in an organization), press Configure next to your DesignHub app and add the repo.{' '}
          <a className="underline hover:text-ink" href="/docs/self-hosting#create-the-github-app">Add the key</a>
        </p>
      )}
      {picking && (
        <p role="status" className="border-t border-line bg-ink/4 px-4 py-3 text-body-sm text-ink">
          {checking ? 'Checking GitHub for new repos.'
            : picking === 'waiting' ? 'Choose the repos on GitHub and press Save there. They show up here when you come back to this tab.'
              : 'Nothing new yet. Press Save on GitHub first. In an organization, an owner may have to approve it.'}
        </p>
      )}
      <ol aria-label="Repos DesignHub can read">
        {shown.map((r, i) => {
          const [owner, name] = r.repo.name.split('/');
          return (
            <li key={r.repo.name} className="flex items-stretch border-t border-line">
              <span aria-hidden className={`w-11 shrink-0 border-r border-line pt-3 pr-2.5 text-right font-mono text-code ${r.added ? 'text-desk-signal-text' : 'text-ink-faint'}`}>{i + 1}</span>
              <div className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pr-4 pl-3.5">
                <div className="min-w-0 flex-1">
                  <p className="text-body [overflow-wrap:anywhere] text-ink"><span className="text-ink-muted">{owner}/</span><span className="font-medium">{name}</span>{r.added && <span className="ml-2 text-caption text-desk-signal-text">Just added</span>}</p>
                  <p className="text-body-sm text-ink-muted">{detail(r)}{r.waiting > 0 && <>, <span className="text-desk-signal-text">{r.waiting} waiting</span></>}</p>
                </div>
                {r.open && <button type="button" aria-label={`Open ${name}`} onClick={() => onOpen(r.open!)} className={quiet}>Open</button>}
              </div>
            </li>
          );
        })}
      </ol>
      {!demo && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 border-t border-line px-4 py-3">
          <p className="min-w-36 flex-1 text-body-sm text-ink-muted">
            {!rows.length ? 'No repos yet. Add one, then ask your agent for a screen in it.'
              : rows.some((r) => !r.open && !r.repo.archived) ? 'A repo without design/ opens here after its first design pull request. The steps below get you there.'
                : 'Changed something on GitHub?'}
          </p>
          {shown.length < sorted.length && <button type="button" onClick={() => setAll(true)} className={quiet}>Show {sorted.length - shown.length} more</button>}
          <button type="button" disabled={checking} onClick={onCheck} className={quiet}>Check again</button>
        </div>
      )}
    </section>
  );
}
