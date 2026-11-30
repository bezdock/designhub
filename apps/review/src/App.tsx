import { applyDecision, decisionChanges, type ReviewItem } from '@designhub/format/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DemoSource } from './lib/demo';
import { GitHubSource } from './lib/github';
import { blocking, changeOf, itemViolations, load, type Loaded, today } from './lib/model';
import { getToken, isDemo, saveToken, signOut, takeTokenFromUrl } from './lib/session';
import { repoKey, type Source, type Target, targetKey } from './lib/source';
import { Button } from './ui/Button';
import { ItemRow } from './ui/ItemRow';
import { Icon, type IconName, Mark } from './ui/Icon';
import { Kbd } from './ui/Kbd';
import { Catalog, type CatalogView } from './views/Catalog';
import { Detail } from './views/Detail';
import { Landing } from './views/Landing';
import { Thumb } from './views/previews';
import { SignIn } from './views/SignIn';

type View = 'inbox' | CatalogView;
const VIEWS: { id: View; label: string; short: string; key: string; icon: IconName }[] = [
  { id: 'inbox', label: 'Inbox', short: 'Inbox', key: '1', icon: 'inbox' },
  { id: 'tokens', label: 'Tokens', short: 'Tokens', key: '2', icon: 'tokens' },
  { id: 'icons', label: 'Icons', short: 'Icons', key: '3', icon: 'icons' },
  { id: 'components', label: 'Components', short: 'Parts', key: '4', icon: 'components' },
  { id: 'flows', label: 'Flows', short: 'Flows', key: '5', icon: 'flows' },
];

interface Entry { key: string; loaded: Loaded }
interface LogLine { id: number; text: string; error?: boolean }

const fullKey = (t: Target) => `${repoKey(t.repo)}#${targetKey(t)}`;

async function loadTarget(source: Source, t: Target): Promise<Loaded> {
  const [head, base] = await Promise.all([
    source.snapshot(t.repo, t.ref),
    t.kind === 'pr' && t.baseRef ? source.snapshot(t.repo, t.baseRef) : Promise.resolve(undefined),
  ]);
  return load(t, head, base);
}

export function App() {
  const [auth] = useState(() => takeTokenFromUrl());
  const [source, setSource] = useState<Source | null>(() => {
    if (isDemo()) {
      const demo = new DemoSource();
      (window as unknown as { __designhubDemo: DemoSource }).__designhubDemo = demo;
      return demo;
    }
    const t = auth.token ?? getToken();
    return t ? new GitHubSource(t) : null;
  });
  const [login, setLogin] = useState<string>();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string>();
  const [view, setView] = useState<View>('inbox');
  const [sel, setSel] = useState<{ key: string; id: string }>();
  const [catalogKey, setCatalogKey] = useState<string>();
  const [rejecting, setRejecting] = useState(false);
  const [open, setOpen] = useState(false);
  const [signingIn, setSigningIn] = useState(() => new URLSearchParams(location.search).has('signin'));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<LogLine[]>([]);
  const [theme, setTheme] = useState<string>(() => { try { return localStorage.getItem('dh.theme') ?? 'system'; } catch { return 'system'; } });

  useEffect(() => {
    const el = document.documentElement;
    if (theme === 'system') el.removeAttribute('data-theme');
    else el.setAttribute('data-theme', theme);
    try { localStorage.setItem('dh.theme', theme); } catch { /* ignore */ }
  }, [theme]);

  const say = useCallback((text: string, err = false) => {
    const id = Date.now() + Math.random();
    setLog((l) => [...l.slice(-2), { id, text, ...(err ? { error: true } : {}) }]);
    setTimeout(() => setLog((l) => l.filter((x) => x.id !== id)), err ? 10_000 : 5000);
  }, []);

  useEffect(() => {
    if (!source) return;
    let live = true;
    (async () => {
      try {
        setState('loading');
        const u = await source.user();
        const repos = await source.repos();
        const targets = (await Promise.all(repos.map((r) => source.targets(r)))).flat();
        const loaded = await Promise.all(targets.map(async (t) => ({ key: fullKey(t), loaded: await loadTarget(source, t) })));
        if (!live) return;
        setLogin(u.login);
        setEntries(loaded);
        setState('ready');
      } catch (e) {
        if (!live) return;
        setError((e as Error).message);
        setState('error');
      }
    })();
    return () => { live = false; };
  }, [source]);

  /** Inbox: pending items, PRs first, grouped by repo and target. */
  const inbox = useMemo(() => {
    // items still in review on the default branch that an open PR also carries are reviewed on the PR
    const inPr = new Set(entries.filter((e) => e.loaded.target.kind === 'pr').flatMap((e) => e.loaded.pending.map((i) => `${repoKey(e.loaded.target.repo)}|${i.id}`)));
    return entries
      .map((e) => ({ ...e, items: e.loaded.target.kind === 'pr' ? e.loaded.pending : e.loaded.pending.filter((i) => !inPr.has(`${repoKey(e.loaded.target.repo)}|${i.id}`)) }))
      .filter((e) => e.items.length);
  }, [entries]);
  const flat = useMemo(() => inbox.flatMap((e) => e.items.map((item) => ({ key: e.key, item }))), [inbox]);
  const [lastIndex, setLastIndex] = useState(0);
  useEffect(() => {
    if (!flat.length) { setSel(undefined); setOpen(false); return; }
    const i = sel ? flat.findIndex((f) => f.key === sel.key && f.item.id === sel.id) : -1;
    if (i >= 0) { setLastIndex(i); return; }
    // the selected item was decided: stay at the same position
    const n = flat[Math.min(lastIndex, flat.length - 1)]!;
    setSel({ key: n.key, id: n.item.id });
  }, [flat, sel, lastIndex]);

  const current = sel ? entries.find((e) => e.key === sel.key) : undefined;
  const item = current?.loaded.pending.find((i) => i.id === sel?.id);
  const catalog = entries.find((e) => e.key === (catalogKey ?? current?.key)) ?? entries[0];

  const move = useCallback((d: number) => {
    if (!flat.length) return;
    const i = flat.findIndex((f) => f.key === sel?.key && f.item.id === sel?.id);
    const n = flat[Math.min(flat.length - 1, Math.max(0, i + d))]!;
    setSel({ key: n.key, id: n.item.id });
    setRejecting(false);
    requestAnimationFrame(() => document.querySelector(`[data-id="${CSS.escape(n.item.id)}"]`)?.scrollIntoView({ block: 'nearest' }));
  }, [flat, sel]);

  const decide = useCallback(async (entry: Entry, items: ReviewItem[], decision: { action: 'approve' } | { action: 'reject'; note: string }) => {
    if (!source || !login || busy) return;
    const l = entry.loaded;
    const ok = decision.action === 'reject' ? items : items.filter((i) => !blocking(itemViolations(l, i)).length);
    if (!ok.length) return;
    setBusy(true);
    try {
      let files = l.head.files;
      for (const it of ok) files = applyDecision(files, it, decision, login, today());
      const changes = decisionChanges(l.head.files, files);
      const what = ok.length === 1 ? `${ok[0]!.kind} ${ok[0]!.name}` : `${ok.length} items`;
      const verb = decision.action === 'approve' ? 'approve' : 'reject';
      const res = await source.commit(l.target, changes, `design: ${verb} ${what}\n\nReviewed in DesignHub by @${login}.`);
      const target = res.target ?? l.target;
      const head = { files: { ...l.head.files, ...changes }, paths: new Set([...l.head.paths, ...Object.keys(changes)]) };
      const next: Entry = { key: fullKey(target), loaded: load(target, head, res.target ? { files: l.head.files, paths: l.head.paths } : l.base) };
      // a decision on the default branch opens a PR, which takes that branch's place in the inbox
      setEntries((es) => es.map((e) => (e.key === entry.key ? next : e)));
      const where = target.kind === 'pr' ? `PR #${target.number}` : target.ref;
      say(`${verb === 'approve' ? 'Approved' : 'Rejected'} ${what} · ${res.sha.slice(0, 7)} on ${where}${res.target ? ' (new PR)' : ''}`);
      setRejecting(false);
      setNote('');
    } catch (e) {
      say((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }, [source, login, busy, say]);

  const approve = useCallback(() => { if (current && item) void decide(current, [item], { action: 'approve' }); }, [current, item, decide]);
  const reject = useCallback(() => { if (current && item && note.trim()) void decide(current, [item], { action: 'reject', note }); }, [current, item, note, decide]);
  const approveAll = useCallback(() => {
    const e = inbox.find((x) => x.key === current?.key) ?? inbox[0];
    if (e) void decide(e, e.items, { action: 'approve' });
  }, [inbox, current, decide]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
      const v = VIEWS.find((x) => x.key === e.key);
      if (v) { setView(v.id); setOpen(false); return; }
      if (view !== 'inbox') return;
      if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'a') approve();
      else if (e.key === 'A') approveAll();
      else if (e.key === 'r' && item) { e.preventDefault(); setRejecting(true); }
      else if (e.key === 'Escape') { if (rejecting) setRejecting(false); else setOpen(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, move, approve, approveAll, item, rejecting]);

  if (!source) {
    if (!signingIn && !auth.error) return <Landing onSignIn={() => setSigningIn(true)} />;
    return <SignIn {...(auth.error ? { error: auth.error } : {})} onToken={(t, r) => { saveToken(t, r); setSource(new GitHubSource(t)); }} />;
  }

  const position = flat.findIndex((f) => f.key === sel?.key && f.item.id === sel?.id);
  const detailOpen = view === 'inbox' && open && !!item;
  const nextTheme = theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system';

  return (
    <div className="flex min-h-dvh min-w-0 flex-col md:h-dvh">
      <header className={`sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-canvas/80 px-4 backdrop-blur-md md:px-5 ${detailOpen ? 'max-md:hidden' : ''}`}>
        <span className="flex items-center gap-2 pr-2"><Mark /><span className="text-title-sm text-ink">DesignHub</span></span>
        <nav aria-label="Views" className="ml-4 hidden gap-0.5 rounded-panel border border-line bg-sunken p-0.5 md:flex">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" onClick={() => setView(v.id)} aria-current={view === v.id ? 'page' : undefined} title={`${v.label} (${v.key})`}
              className={`inline-flex h-8 items-center gap-2 rounded-control px-3 text-body-sm font-medium transition-colors duration-(--motion-duration-fast) ${view === v.id ? 'bg-raised text-ink shadow-sm shadow-edge' : 'text-ink-muted hover:text-ink'}`}>
              <Icon name={v.icon} size={16} className={view === v.id ? 'text-accent' : ''} />{v.label}
              {v.id === 'inbox' && flat.length > 0 && <Count n={flat.length} />}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1 text-body-sm text-ink-muted">
          <button type="button" onClick={() => setTheme(nextTheme)} aria-label="Change theme" title={`Theme: ${theme}. Switch to ${nextTheme}.`}
            className="inline-flex size-10 items-center justify-center rounded-control hover:bg-sunken hover:text-ink">
            <Icon name={theme === 'dark' ? 'moon' : theme === 'light' ? 'sun' : 'system'} />
          </button>
          {login && (
            <span className="ml-1 flex items-center gap-2" title={`Signed in as @${login}`}>
              <span aria-hidden className="inline-flex size-8 items-center justify-center rounded-full border border-line bg-raised text-caption text-ink uppercase shadow-edge">{login.slice(0, 1)}</span>
              <span className="hidden text-ink lg:inline">@{login}</span>
            </span>
          )}
          {source.mode === 'github' && (
            <button type="button" aria-label="Sign out" title="Sign out" onClick={() => { signOut(); location.reload(); }}
              className="inline-flex size-10 items-center justify-center rounded-control hover:bg-sunken hover:text-ink"><Icon name="out" /></button>
          )}
        </div>
      </header>
      {source.mode === 'demo' && (
        <p className={`flex shrink-0 items-center gap-2 border-b border-line px-4 py-2 text-caption text-ink-muted md:px-5 ${detailOpen ? 'max-md:hidden' : ''}`}>
          <span className="rounded-full bg-accent px-2 py-px text-caption text-on-accent">Demo</span>
          Sample repo. Decisions are simulated; nothing is written to GitHub.
        </p>
      )}

      {state === 'loading' && <Loading />}
      {state === 'error' && (
        <div className="mx-auto w-full max-w-md px-4 py-12" role="alert">
          <h1 className="text-title-sm text-ink">Could not load design folders</h1>
          <p className="mt-1 text-body text-status-deprecated">{error}</p>
          {source.mode === 'github' && <Button className="mt-4" onClick={() => { signOut(); location.reload(); }}>Sign in again</Button>}
        </div>
      )}

      {state === 'ready' && view === 'inbox' && (
        <div className="flex flex-1 flex-col md:grid md:min-h-0 md:grid-cols-[22rem_1fr]">
          <aside className={`flex-1 bg-panel pb-28 md:overflow-y-auto md:border-r md:border-line md:pb-6 ${detailOpen ? 'max-md:hidden' : ''}`} aria-label="Pending review">
            <div className="flex items-end justify-between px-4 pt-6 pb-1">
              <h1 className="text-display text-ink">To review</h1>
              <span className="pb-1 font-mono text-code text-ink-muted">{flat.length} {flat.length === 1 ? 'item' : 'items'}</span>
            </div>
            {!inbox.length && (
              <div className="px-4 py-12 text-center">
                <span className="mx-auto inline-flex size-12 items-center justify-center rounded-full border border-line bg-raised text-status-approved shadow-md shadow-edge"><Icon name="check" /></span>
                <p className="mt-3 text-body font-medium text-ink">All caught up</p>
                <p className="mt-1 text-body-sm text-ink-muted">When agents propose design changes, they show up here.</p>
              </div>
            )}
            {inbox.map((e) => (
              <section key={e.key} className="mt-5">
                <div className="flex items-center justify-between gap-3 px-4 pb-2">
                  <div className="min-w-0">
                    <h2 className="truncate text-body-sm font-medium text-ink">{targetLabel(e.loaded.target)}</h2>
                    <p className="truncate font-mono text-code text-ink-muted">{repoKey(e.loaded.target.repo)}</p>
                  </div>
                  {e.items.length > 1 && e.loaded.target.writable && (
                    <Button variant="ghost" kbd="A" title="Approve every item here that has no blocking problems" onClick={() => void decide(e, e.items, { action: 'approve' })} disabled={busy} className="shrink-0">
                      <Icon name="check" size={16} />Approve all
                    </Button>
                  )}
                </div>
                <ul role="listbox" aria-label={targetLabel(e.loaded.target)} className="grid gap-0.5">
                  {e.items.map((it) => (
                    <ItemRow key={it.id} item={it} selected={sel?.key === e.key && sel.id === it.id} change={changeOf(e.loaded, it)}
                      errors={blocking(itemViolations(e.loaded, it)).length} thumb={<Thumb design={e.loaded.design} item={it} />} onSelect={() => { setSel({ key: e.key, id: it.id }); setRejecting(false); setOpen(true); }} />
                  ))}
                </ul>
                {!e.loaded.target.writable && <p className="px-4 py-2 text-caption text-ink-muted">From a fork: review on GitHub instead.</p>}
              </section>
            ))}
            {inbox.length > 0 && (
              <p className="hidden px-4 pt-6 text-caption text-ink-muted pointer-fine:md:block">
                <Kbd>j</Kbd> <Kbd>k</Kbd> move · <Kbd>a</Kbd> approve · <Kbd>r</Kbd> reject
              </p>
            )}
          </aside>
          <main className={`min-w-0 md:overflow-y-auto ${detailOpen ? '' : 'max-md:hidden'}`}>
            {current && item ? (
              <Detail loaded={current.loaded} item={item} busy={busy} rejecting={rejecting} note={note} setNote={setNote}
                position={position} total={flat.length} onBack={() => { setOpen(false); setRejecting(false); }} onMove={move}
                onApprove={approve} onStartReject={() => setRejecting(true)} onReject={reject} onCancel={() => setRejecting(false)} />
            ) : null}
          </main>
        </div>
      )}

      {state === 'ready' && view !== 'inbox' && catalog && (
        <main className="min-w-0 flex-1 px-4 pt-5 pb-24 md:overflow-y-auto md:px-8 md:pt-8 md:pb-10">
          <div className="mx-auto max-w-6xl">
            <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <h1 className="text-display text-ink">{VIEWS.find((v) => v.id === view)!.label}</h1>
              {entries.length > 1 && (
                <label className="grid gap-1 text-caption text-ink-muted sm:w-80">
                  Showing
                  <select value={catalog.key} onChange={(e) => setCatalogKey(e.target.value)}
                    className="h-10 w-full rounded-control border border-line bg-raised px-2 text-body-sm text-ink shadow-sm shadow-edge">
                    {entries.map((e) => <option key={e.key} value={e.key}>{targetLabel(e.loaded.target)}</option>)}
                  </select>
                </label>
              )}
            </div>
            <Catalog loaded={catalog.loaded} view={view} />
          </div>
        </main>
      )}

      {!detailOpen && (
        <nav aria-label="Views" className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 grid grid-cols-5 rounded-sheet border border-line bg-raised/90 p-1 shadow-lg shadow-edge backdrop-blur-md md:hidden">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" onClick={() => { setView(v.id); window.scrollTo({ top: 0 }); }} aria-current={view === v.id ? 'page' : undefined}
              className={`relative flex h-14 flex-col items-center justify-center gap-0.5 rounded-panel text-caption transition-colors duration-(--motion-duration-fast) ${view === v.id ? 'bg-selection text-ink' : 'text-ink-muted'}`}>
              <Icon name={v.icon} className={view === v.id ? 'text-accent' : ''} />
              {v.short}
              {v.id === 'inbox' && flat.length > 0 && <span className="absolute top-1 left-1/2 ml-1.5"><Count n={flat.length} /></span>}
            </button>
          ))}
        </nav>
      )}

      <ol aria-live="polite" data-testid="log" className={`pointer-events-none fixed inset-x-4 z-40 grid justify-items-center gap-2 md:inset-x-auto md:right-6 md:bottom-6 md:justify-items-end ${detailOpen ? 'bottom-28' : 'bottom-24'}`}>
        {log.map((l) => (
          <li key={l.id} className={`pointer-events-auto flex w-full max-w-sm items-start gap-2 rounded-panel border bg-raised px-4 py-3 text-body-sm shadow-lg shadow-edge ${l.error ? 'border-reject text-status-deprecated' : 'border-line text-ink'}`}>
            <Icon name={l.error ? 'x' : 'check'} size={16} className={`mt-0.5 ${l.error ? '' : 'text-status-approved'}`} />{l.text}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Count({ n }: { n: number }) {
  return <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 font-mono text-caption text-on-accent">{n}</span>;
}

function Loading() {
  return (
    <div className="grid gap-3 px-4 py-6 md:max-w-sm" role="status" aria-label="Loading design folders">
      {[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-11 animate-pulse rounded-control bg-sunken" />)}
    </div>
  );
}

function targetLabel(t: Target) {
  return t.kind === 'pr' ? `#${t.number} ${t.title ?? t.ref}` : `${t.ref} (default branch)`;
}
