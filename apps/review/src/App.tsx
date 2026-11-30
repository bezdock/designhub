import { applyDecision, decisionChanges, type ReviewItem } from '@designhub/format/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DemoSource } from './lib/demo';
import { GitHubSource } from './lib/github';
import { blocking, changeOf, itemViolations, load, type Loaded, today } from './lib/model';
import { getToken, isDemo, saveToken, signOut, takeTokenFromUrl } from './lib/session';
import { repoKey, type Source, type Target, targetKey } from './lib/source';
import { Button } from './ui/Button';
import { ItemRow } from './ui/ItemRow';
import { Kbd } from './ui/Kbd';
import { Catalog, type CatalogView } from './views/Catalog';
import { Detail } from './views/Detail';
import { SignIn } from './views/SignIn';

type View = 'inbox' | CatalogView;
const VIEWS: { id: View; label: string; key: string }[] = [
  { id: 'inbox', label: 'Inbox', key: '1' },
  { id: 'tokens', label: 'Tokens', key: '2' },
  { id: 'icons', label: 'Icons', key: '3' },
  { id: 'components', label: 'Components', key: '4' },
  { id: 'flows', label: 'Flows', key: '5' },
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

  const say = useCallback((text: string, err = false) => setLog((l) => [...l.slice(-4), { id: Date.now() + Math.random(), text, ...(err ? { error: true } : {}) }]), []);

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
    if (!flat.length) { setSel(undefined); return; }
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
      if (v) { setView(v.id); return; }
      if (view !== 'inbox') return;
      if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'a') approve();
      else if (e.key === 'A') approveAll();
      else if (e.key === 'r' && item) { e.preventDefault(); setRejecting(true); }
      else if (e.key === 'Escape') setRejecting(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, move, approve, approveAll, item]);

  if (!source) return <SignIn {...(auth.error ? { error: auth.error } : {})} onToken={(t, r) => { saveToken(t, r); setSource(new GitHubSource(t)); }} />;

  return (
    <div className="flex min-h-dvh min-w-0 flex-col">
      <header className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2 border-b border-line bg-panel px-4 py-2">
        <span className="text-title-sm text-ink">DesignHub</span>
        <nav aria-label="Views" className="-mx-1 flex max-w-full min-w-0 gap-1 overflow-x-auto px-1">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" onClick={() => setView(v.id)} aria-current={view === v.id ? 'page' : undefined}
              className={`inline-flex h-8 items-center gap-2 rounded-control px-2 text-body-sm ${view === v.id ? 'bg-selection text-ink' : 'text-ink-muted hover:text-ink'}`}>
              {v.label}<Kbd>{v.key}</Kbd>
              {v.id === 'inbox' && flat.length > 0 && <span className="text-caption">{flat.length}</span>}
            </button>
          ))}
        </nav>
        {view !== 'inbox' && entries.length > 0 && (
          <label className="flex items-center gap-2 text-body-sm text-ink-muted">
            Branch
            <select value={catalog?.key} onChange={(e) => setCatalogKey(e.target.value)} className="h-8 rounded-control border border-line bg-panel px-2 text-body-sm text-ink">
              {entries.map((e) => <option key={e.key} value={e.key}>{targetLabel(e.loaded.target)}</option>)}
            </select>
          </label>
        )}
        <div className="ml-auto flex items-center gap-3 text-body-sm text-ink-muted">
          {source.mode === 'demo' && <span className="rounded-sm border border-line px-1.5 text-caption">demo, nothing is written to GitHub</span>}
          <button type="button" className="hover:text-ink" onClick={() => setTheme(theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system')} aria-label="Change theme">
            Theme: {theme}
          </button>
          {login && <span>@{login}</span>}
          {source.mode === 'github' && <button type="button" className="hover:text-ink" onClick={() => { signOut(); location.reload(); }}>Sign out</button>}
        </div>
      </header>

      {state === 'loading' && <p className="p-6 text-body text-ink-muted" role="status">Loading design folders…</p>}
      {state === 'error' && (
        <div className="p-6" role="alert">
          <p className="text-body text-status-deprecated">{error}</p>
          {source.mode === 'github' && <Button className="mt-3" onClick={() => { signOut(); location.reload(); }}>Sign in again</Button>}
        </div>
      )}

      {state === 'ready' && view === 'inbox' && (
        <div className="grid flex-1 grid-cols-1 md:grid-cols-[22rem_1fr]">
          <aside className="border-b border-line bg-panel md:border-r md:border-b-0" aria-label="Pending review">
            {!inbox.length && (
              <p className="p-4 text-body text-ink-muted">Nothing waiting. Agents put proposals here as in review.</p>
            )}
            {inbox.map((e) => (
              <section key={e.key}>
                <h2 className="flex items-baseline justify-between gap-2 border-b border-line px-3 pt-4 pb-2">
                  <span className="truncate text-body-sm text-ink">{targetLabel(e.loaded.target)}</span>
                  <span className="shrink-0 font-mono text-code text-ink-muted">{repoKey(e.loaded.target.repo)}</span>
                </h2>
                <ul role="listbox" aria-label={targetLabel(e.loaded.target)}>
                  {e.items.map((it) => (
                    <ItemRow key={it.id} item={it} selected={sel?.key === e.key && sel.id === it.id} change={changeOf(e.loaded, it)}
                      errors={blocking(itemViolations(e.loaded, it)).length} onSelect={() => { setSel({ key: e.key, id: it.id }); setRejecting(false); }} />
                  ))}
                </ul>
                {e.items.length > 1 && (
                  <div className="px-3 py-2">
                    <Button kbd="A" onClick={() => void decide(e, e.items, { action: 'approve' })} disabled={busy || !e.loaded.target.writable}>Approve all without problems</Button>
                  </div>
                )}
                {!e.loaded.target.writable && <p className="px-3 py-2 text-caption text-ink-muted">From a fork: review on GitHub instead.</p>}
              </section>
            ))}
            <p className="hidden px-3 py-4 text-caption text-ink-muted md:block"><Kbd>j</Kbd> <Kbd>k</Kbd> move · <Kbd>a</Kbd> approve · <Kbd>r</Kbd> reject · <Kbd>A</Kbd> approve all</p>
          </aside>
          <main className="min-w-0 p-4 md:p-6">
            {current && item ? (
              <Detail loaded={current.loaded} item={item} busy={busy} rejecting={rejecting} note={note} setNote={setNote}
                onApprove={approve} onStartReject={() => setRejecting(true)} onReject={reject} onCancel={() => setRejecting(false)} />
            ) : inbox.length ? null : <p className="text-body text-ink-muted">All caught up.</p>}
          </main>
        </div>
      )}

      {state === 'ready' && view !== 'inbox' && catalog && (
        <main className="min-w-0 p-4 md:p-6"><Catalog loaded={catalog.loaded} view={view} /></main>
      )}

      <ol aria-live="polite" className="fixed right-4 bottom-4 grid max-w-sm gap-2" data-testid="log">
        {log.map((l) => (
          <li key={l.id} className={`rounded-control border bg-panel px-3 py-2 text-body-sm ${l.error ? 'border-reject text-status-deprecated' : 'border-line text-ink'}`}>{l.text}</li>
        ))}
      </ol>
    </div>
  );
}

function targetLabel(t: Target) {
  return t.kind === 'pr' ? `#${t.number} ${t.title ?? t.ref}` : `${t.ref} (default branch)`;
}
