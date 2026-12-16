import type { ReviewItem } from '@designhub/format/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DemoSource } from './lib/demo';
import { readImport } from './lib/importLink';
import { GitHubSource } from './lib/github';
import { blocking, changeOf, itemViolations, load, type Loaded } from './lib/model';
import type { DecisionInput } from './lib/review';
import { readRoute, routePath, type View } from './lib/route';
import { getSession, isDemo, signOut, takeAuthError } from './lib/session';
import { repoKey, type Source, type Target, targetKey } from './lib/source';
import { Button } from './ui/Button';
import { ItemRow } from './ui/ItemRow';
import { Icon, type IconName, Mark } from './ui/Icon';
import { Kbd } from './ui/Kbd';
import { Catalog, type CatalogView } from './views/Catalog';
import { Screens } from './views/Screens';
import { Detail } from './views/Detail';
import { Thumb } from './views/previews';
import { SignIn } from './views/SignIn';
import { Repos } from './views/Repos';
import { Start } from './views/Start';
import { ThemeSwitch } from './ui/ThemeSwitch';
import { type LoadStep, LoadingInbox } from './views/Shell';

const NAV: { id: View; label: string; key: string; icon: IconName }[] = [
  { id: 'inbox', label: 'Inbox', key: '1', icon: 'inbox' },
  { id: 'repos', label: 'Repos', key: '2', icon: 'repos' },
  { id: 'tokens', label: 'Tokens', key: '3', icon: 'tokens' },
  { id: 'start', label: 'Setup', key: '4', icon: 'start' },
];
const LABEL: Record<View, string> = { inbox: 'Inbox', repos: 'Repos', screens: 'Screens', tokens: 'Tokens', icons: 'Icons', components: 'Components', flows: 'Flows', start: 'Setup' };
/** Screens, components, icons and flows are parts of a repo: they open under Repos. */
const IN_REPOS: View[] = ['repos', 'screens', 'components', 'icons', 'flows'];
const navOf = (v: View): View => (IN_REPOS.includes(v) ? 'repos' : v);
const KINDS = [['screen', 'Screens'], ['token', 'Tokens'], ['component', 'Components'], ['icon', 'Icons'], ['flow', 'Flows']] as const;
const kindOf = (k: ReviewItem['kind']) => (k === 'tokens' ? 'token' : k);

interface Entry { key: string; loaded: Loaded }
/** A decision waiting for "Submit review". Keyed by `${entry key}|${item id}`. */
type Queue = Record<string, DecisionInput & { key: string }>;
const qid = (key: string, id: string) => `${key}|${id}`;
const itemAction = (a?: string) => (a === 'approve' || a === 'reject' ? a : undefined);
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
  const [authError] = useState(() => takeAuthError());
  // undefined while the session is being checked; null when signed out
  const [source, setSource] = useState<Source | null | undefined>(() => {
    if (isDemo()) {
      const demo = new DemoSource({ imported: readImport(location.hash) });
      (window as unknown as { __designhubDemo: DemoSource }).__designhubDemo = demo;
      return demo;
    }
    return undefined;
  });
  useEffect(() => {
    if (source !== undefined) return;
    getSession().then((s) => { setInstallUrl(s?.installUrl ?? undefined); setSource(s ? new GitHubSource({ login: s.login }) : null); }, () => setSource(null));
  }, [source]);
  const [installUrl, setInstallUrl] = useState<string>();
  const [queue, setQueue] = useState<Queue>({});
  const [login, setLogin] = useState<string>();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string>();
  const [initial] = useState(() => readRoute());
  const [view, setView] = useState<View>(initial.view);
  const [screen, setScreen] = useState(initial.screen);
  const [filter, setFilter] = useState('all');
  const [hintSeen, setHintSeen] = useState(() => { try { return localStorage.getItem('dh-demo-hint') === '1'; } catch { return false; } });
  const [sel, setSel] = useState<{ key: string; id: string }>();
  const [catalogKey, setCatalogKey] = useState<string>();
  const [rejecting, setRejecting] = useState(false);
  const [open, setOpen] = useState(false);
  const [signingIn] = useState(() => new URLSearchParams(location.search).has('signin'));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<LogLine[]>([]);
  const [steps, setSteps] = useState<LoadStep[]>([]);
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
        const done: LoadStep[] = [];
        const step = (label: string) => { if (live) setSteps([...done, { label, done: false }]); };
        const finish = (label: string, detail?: string) => { done.push({ label, done: true, ...(detail ? { detail } : {}) }); };
        step(source.mode === 'demo' ? 'Opening the sample repo' : 'Checking your GitHub sign-in');
        const u = await source.user();
        finish(source.mode === 'demo' ? 'Opened the sample repo' : 'Signed in', `@${u.login}`);
        step('Finding repos with design/');
        const repos = await source.repos();
        finish('Found repos with design/', String(repos.length));
        step('Listing open pull requests');
        const targets = (await Promise.all(repos.map((r) => source.targets(r)))).flat();
        finish('Listed branches and pull requests', String(targets.length));
        let read = 0;
        const reading = () => { if (live) setSteps([...done, { label: 'Reading design files', detail: `${read}/${targets.length}`, done: false }]); };
        reading();
        const loaded = await Promise.all(targets.map(async (t) => { const l = await loadTarget(source, t); read++; reading(); return { key: fullKey(t), loaded: l }; }));
        if (!live) return;
        setLogin(u.login);
        setEntries(loaded);
        setState('ready');
        // a PR an agent pushed to since the last review has no check yet: compute it (best effort)
        for (const t of targets) if (t.kind === 'pr' && t.writable) void source.ensureCheck?.(t).catch(() => undefined);
        // deep link from a check run or PR comment: ?repo=owner/name&pr=12
        const q = new URLSearchParams(location.search);
        const want = loaded.find((x) => [repoKey(x.loaded.target.repo), `${x.loaded.target.repo.owner}/${x.loaded.target.repo.repo}`].includes(q.get('repo') ?? '') && String(x.loaded.target.number) === q.get('pr'));
        // a shared /app/review/<item> link opens that item
        const ref = (i: ReviewItem) => `${i.kind}/${i.name}`;
        const linked = initial.item ? loaded.map((x) => ({ x, it: x.loaded.pending.find((i) => ref(i) === initial.item) })).find((m) => m.it) : undefined;
        if (linked?.it) { setSel({ key: linked.x.key, id: linked.it.id }); setOpen(true); }
        else if (want) {
          setCatalogKey(want.key);
          const first = want.loaded.pending[0];
          if (first) { setSel({ key: want.key, id: first.id }); setOpen(true); }
        }
      } catch (e) {
        if (!live) return;
        setError((e as Error).message);
        setState('error');
      }
    })();
    return () => { live = false; };
  }, [source, initial.item]);

  /** Inbox: pending items, PRs first, grouped by repo and target. */
  const inbox = useMemo(() => {
    // items still in review on the default branch that an open PR also carries are reviewed on the PR
    const inPr = new Set(entries.filter((e) => e.loaded.target.kind === 'pr').flatMap((e) => e.loaded.pending.map((i) => `${repoKey(e.loaded.target.repo)}|${i.id}`)));
    return entries
      .map((e) => ({ ...e, items: e.loaded.target.kind === 'pr' ? e.loaded.pending : e.loaded.pending.filter((i) => !inPr.has(`${repoKey(e.loaded.target.repo)}|${i.id}`)) }))
      .filter((e) => e.items.length);
  }, [entries]);
  const repoNames = useMemo(() => [...new Set(inbox.map((e) => repoKey(e.loaded.target.repo)))], [inbox]);
  const shown = useMemo(() => inbox
    .filter((e) => !filter.startsWith('repo:') || repoKey(e.loaded.target.repo) === filter.slice(5))
    .map((e) => ({ ...e, items: filter.startsWith('kind:') ? e.items.filter((i) => kindOf(i.kind) === filter.slice(5)) : e.items }))
    .filter((e) => e.items.length), [inbox, filter]);
  const flat = useMemo(() => shown.flatMap((e) => e.items.map((item) => ({ key: e.key, item }))), [shown]);
  const total = useMemo(() => inbox.reduce((n, e) => n + e.items.length, 0), [inbox]);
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

  // The address follows the view: Back, reload and shared links land in the same place. Moving between items replaces the entry.
  const path = routePath(view === 'inbox' ? { view, ...(open && item ? { item: `${item.kind}/${item.name}` } : {}) } : { view, ...(view === 'screens' && screen ? { screen } : {}) });
  useEffect(() => {
    if (state !== 'ready' || location.pathname === path) return;
    const sameView = readRoute().view === view && !!readRoute().item === (view === 'inbox' && open);
    history[sameView ? 'replaceState' : 'pushState'](null, '', path + location.search);
  }, [path, view, open, state]);
  useEffect(() => {
    const onPop = () => {
      const r = readRoute();
      setView(r.view);
      setScreen(r.screen);
      setOpen(!!r.item);
      if (r.item) { const f = flat.find((x) => `${x.item.kind}/${x.item.name}` === r.item); if (f) setSel({ key: f.key, id: f.item.id }); }
    };
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, [flat]);
  const label = LABEL[view];
  useEffect(() => {
    const name = view === 'inbox' && open && item ? item.name : view === 'screens' ? screen : undefined;
    document.title = `${name ? `${name} · ` : ''}${label} · DesignHub`;
  }, [view, open, item, screen, label]);
  const go = useCallback((v: View) => { setView(v); setOpen(false); if (v === 'screens') setScreen(undefined); }, []);

  const move = useCallback((d: number) => {
    if (!flat.length) return;
    const i = flat.findIndex((f) => f.key === sel?.key && f.item.id === sel?.id);
    const n = flat[Math.min(flat.length - 1, Math.max(0, i + d))]!;
    setSel({ key: n.key, id: n.item.id });
    setRejecting(false);
    requestAnimationFrame(() => document.querySelector(`[data-id="${CSS.escape(n.item.id)}"]`)?.scrollIntoView({ block: 'nearest' }));
  }, [flat, sel]);

  /** Queue decisions locally; nothing is written until "Submit review". */
  const queueUp = useCallback((entry: Entry, items: ReviewItem[], decision: { action: 'approve' } | { action: 'reject'; note: string }) => {
    const l = entry.loaded;
    const ok = decision.action === 'reject' ? items : items.filter((i) => !blocking(itemViolations(l, i)).length);
    if (!ok.length || !l.target.writable) return;
    setQueue((q) => {
      const next = { ...q };
      for (const it of ok) next[qid(entry.key, it.id)] = { key: entry.key, id: it.id, action: decision.action, ...(decision.action === 'reject' ? { note: decision.note } : {}) };
      return next;
    });
  }, []);
  /** Comments and resolutions queue with the decisions and land in the same commit, as the signed-in user. */
  const queueNote = useCallback((entry: Entry, d: { action: 'comment'; on: string; note: string } | { action: 'resolve'; id: string }) => {
    if (!entry.loaded.target.writable) return;
    const id = d.action === 'comment' ? `comment:${Date.now().toString(36)}` : d.id;
    setQueue((q) => ({ ...q, [qid(entry.key, id)]: { key: entry.key, id, ...d } }));
  }, []);
  const unqueue = useCallback((key: string, id: string) => setQueue((q) => { const n = { ...q }; delete n[qid(key, id)]; return n; }), []);
  const queued = Object.values(queue);

  /** One commit per pull request with every queued decision for it. */
  const submit = useCallback(async () => {
    if (!source || busy || !queued.length) return;
    setBusy(true);
    try {
      for (const key of [...new Set(queued.map((x) => x.key))]) {
        const entry = entries.find((e) => e.key === key);
        const decisions = queued.filter((x) => x.key === key).map(({ key: _k, ...d }) => d);
        if (!entry) continue;
        const l = entry.loaded;
        try {
          const res = await source.submit(l.target, l.head.sha ?? '', decisions);
          const target = res.target ?? { ...l.target, headSha: res.sha };
          const next: Entry = { key: fullKey(target), loaded: await loadTarget(source, target) };
          // a decision on the default branch opens a PR, which takes that branch's place in the inbox
          setEntries((es) => es.map((e) => (e.key === key ? next : e)));
          setQueue((q) => Object.fromEntries(Object.entries(q).filter(([, v]) => v.key !== key)));
          const where = target.kind === 'pr' ? `PR #${target.number}` : target.ref;
          const check = res.check && res.check !== 'demo' ? ` · check: ${res.check.replace('_', ' ')}` : '';
          say(`Submitted ${decisions.length} decision${decisions.length === 1 ? '' : 's'} · ${res.sha.slice(0, 7)} on ${where}${res.target ? ' (new PR)' : ''}${check}`);
        } catch (e) {
          say(`${targetLabel(l.target)}: ${(e as Error).message}`, true);
        }
      }
    } finally {
      setBusy(false);
    }
  }, [source, busy, queued, entries, say]);

  /** Keep one screen of a variant group: queue its approval and drop any other pick in the group. */
  const pick = useCallback((entry: Entry, name: string) => {
    const it = entry.loaded.pending.find((i) => i.name === name);
    if (!it) return;
    const group = it.variantOf ?? it.name;
    for (const o of entry.loaded.pending) if (o !== it && (o.name === group || o.variantOf === group)) unqueue(entry.key, o.id);
    queueUp(entry, [it], { action: 'approve' });
  }, [queueUp, unqueue]);
  const approve = useCallback(() => { if (current && item) { queueUp(current, [item], { action: 'approve' }); move(1); } }, [current, item, queueUp, move]);
  const reject = useCallback(() => {
    if (!current || !item || !note.trim()) return;
    queueUp(current, [item], { action: 'reject', note });
    setRejecting(false);
    setNote('');
    move(1);
  }, [current, item, note, queueUp, move]);
  const approveAll = useCallback(() => {
    const e = shown.find((x) => x.key === current?.key) ?? shown[0];
    // a screen variant is picked one at a time; approving the screen itself drops its variants
    if (e) queueUp(e, e.items.filter((i) => !i.variantOf), { action: 'approve' });
  }, [shown, current, queueUp]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
      const v = NAV.find((x) => x.key === e.key);
      if (v) { go(v.id); return; }
      if (view !== 'inbox') return;
      if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'a') approve();
      else if (e.key === 'A') approveAll();
      else if (e.key === 'u' && current && item) unqueue(current.key, item.id);
      else if (e.key === 's') { e.preventDefault(); void submit(); }
      else if (e.key === 'r' && item) { e.preventDefault(); setRejecting(true); }
      else if (e.key === 'Escape') { if (rejecting) setRejecting(false); else setOpen(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, go, move, approve, approveAll, unqueue, submit, current, item, rejecting]);

  if (source === undefined) return <LoadingInbox />;
  if (!source) {
    // an expired session: back to the sign-in screen at this same address (/app on the website, / on an app-only install)
    if (!signingIn && !authError) { void signOut().then(() => location.assign('?signin')); return null; }
    return <SignIn {...(authError ? { error: authError } : {})} />;
  }

  const repoCount = new Set(entries.map((e) => repoKey(e.loaded.target.repo))).size;
  const position = flat.findIndex((f) => f.key === sel?.key && f.item.id === sel?.id);
  const nav = navOf(view);
  const waiting = new Map<string, number>();
  for (const e of inbox) waiting.set(repoKey(e.loaded.target.repo), (waiting.get(repoKey(e.loaded.target.repo)) ?? 0) + e.items.length);
  const bar = 'sticky top-0 z-20 flex min-h-14 shrink-0 items-center gap-2.5 border-b border-line bg-canvas/90 px-4 backdrop-blur-md md:min-h-16 md:px-9';
  const page = 'min-w-0 flex-1 px-4 pt-5 pb-36 md:px-9 md:pt-6 md:pb-14';
  const title = 'text-title-sm font-semibold tracking-tight text-ink md:text-title';
  const chips: [string, string, number][] = [
    ['all', 'All', total],
    ...KINDS.map(([k, l]): [string, string, number] => [`kind:${k}`, l, inbox.reduce((n, e) => n + e.items.filter((i) => kindOf(i.kind) === k).length, 0)]).filter((c) => c[2] > 0),
    ...(repoNames.length > 1 ? repoNames.map((r): [string, string, number] => [`repo:${r}`, r, waiting.get(r) ?? 0]) : []),
  ];
  const account = login && (
    <div className="flex items-center gap-2.5 text-body-sm">
      <span aria-hidden className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-line bg-sunken text-caption font-semibold text-ink uppercase">{login.slice(0, 1)}</span>
      <span className="min-w-0 flex-1 truncate text-ink" title={`Signed in as @${login}`}>@{login}<span className="block text-caption text-ink-muted">{source.mode === 'demo' ? 'Demo' : 'GitHub'}</span></span>
      {source.mode === 'github' && (
        <button type="button" aria-label="Sign out" title="Sign out" onClick={() => { void signOut().then(() => location.assign('/')); }}
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-control text-ink-muted hover:bg-sunken hover:text-ink"><Icon name="out" /></button>
      )}
    </div>
  );

  return (
    <div className="min-h-dvh min-w-0 md:grid md:h-dvh md:grid-cols-[14.5rem_minmax(0,1fr)]">
      <nav aria-label="Views" className="hidden min-h-0 flex-col gap-0.5 border-r border-line bg-panel/50 px-3.5 py-4.5 md:flex">
        <span className="flex items-center gap-2.5 px-2.5 py-1 text-title-sm font-semibold text-ink"><Mark size={22} />DesignHub</span>
        <span className="px-2.5 pb-4 font-mono text-code text-ink-muted">{repoCount} {repoCount === 1 ? 'repo' : 'repos'} connected</span>
        {NAV.map((v) => (
          <button key={v.id} type="button" onClick={() => go(v.id)} aria-current={nav === v.id ? 'page' : undefined} title={`${v.label} (${v.key})`}
            className={`flex h-10 items-center gap-2.5 rounded-panel px-2.5 text-body-sm transition-colors duration-(--motion-duration-fast) ${nav === v.id ? 'bg-ink font-semibold text-canvas shadow-sm shadow-edge' : 'text-ink-muted hover:bg-sunken hover:text-ink'}`}>
            <Icon name={v.icon} size={18} />{v.label}
            {v.id === 'inbox' && total > 0 && <span className="ml-auto"><Count n={total} on={nav === v.id} /></span>}
          </button>
        ))}
        <div className="mt-auto grid gap-3 px-1 pt-4">
          <ThemeSwitch className="w-fit" />
          {account}
        </div>
      </nav>
      <div className="flex min-h-dvh min-w-0 flex-col md:min-h-0 md:overflow-y-auto">

      {state === 'loading' && <LoadingInbox {...(source.mode === 'github' ? { steps } : {})} />}
      {state === 'error' && (
        <div className="mx-auto w-full max-w-md px-4 py-12" role="alert">
          <h1 className="text-title-sm text-ink">Could not load design folders</h1>
          <p className="mt-1 text-body text-status-deprecated">{error}</p>
          {source.mode === 'github' && <Button className="mt-4" onClick={() => { void signOut().then(() => location.assign('?signin')); }}>Sign in again</Button>}
        </div>
      )}

      {state === 'ready' && view === 'inbox' && (
        <>
          <header className={bar}>
            <h1 className={title}>Inbox</h1>
            {total > 0 && <span className="inline-flex h-6 items-center gap-1.5 rounded-full border border-line px-2.5 text-caption font-medium text-ink"><span aria-hidden className="size-1.5 rounded-full bg-accent" />{total} waiting</span>}
            {total > 0 && (
              <p className="ml-auto hidden items-center gap-4 text-caption text-ink-muted pointer-fine:md:flex">
                <span><Kbd>j</Kbd> <Kbd>k</Kbd> move</span><span><Kbd>a</Kbd> approve</span><span><Kbd>r</Kbd> reject</span><span><Kbd>s</Kbd> submit</span>
              </p>
            )}
          </header>
          <div className={page}>
            {source.mode === 'demo' && (
              <p className="mb-4 flex items-start gap-2 text-caption text-ink-muted">
                <span className="shrink-0 rounded-full bg-ink px-2 py-px text-caption text-canvas">Demo</span>
                Sample repo. Decisions are simulated; nothing is written to GitHub.
              </p>
            )}
            {inbox.length > 0 && (
              <div role="group" aria-label="Filter" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
                {chips.map(([id, l, n]) => (
                  <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
                    className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-body-sm font-medium transition-colors duration-(--motion-duration-fast) ${filter === id ? 'border-ink bg-ink text-canvas' : 'border-line bg-panel/75 text-ink hover:bg-sunken'} ${id.startsWith('repo:') ? 'font-mono' : ''}`}>
                    {l}<span className={filter === id ? 'opacity-70' : 'text-ink-muted'}>{n}</span>
                  </button>
                ))}
              </div>
            )}
            {!entries.length && source.mode === 'github' && (
              <div className="px-4 py-12 text-center">
                <p className="text-body font-medium text-ink">No repos with a design/ folder yet</p>
                <p className="mt-1 text-body-sm text-ink-muted">
                  {installUrl ? <><a className="underline hover:text-ink" href={installUrl}>Install the DesignHub GitHub App</a> on the repos that have one, then reload. </> : 'Install this DesignHub GitHub App on the repos that have one, then reload. '}
                  No design system yet? <a className="underline hover:text-ink" href="/docs/getting-started">Let Claude propose one</a>.
                </p>
              </div>
            )}
            {!inbox.length && !!entries.length && (
              <div className="px-4 py-12 text-center">
                <span className="mx-auto inline-flex size-12 items-center justify-center rounded-full border border-line bg-raised text-status-approved shadow-md shadow-edge"><Icon name="check" /></span>
                <p className="mt-3 text-body font-medium text-ink">All caught up</p>
                <p className="mt-1 text-body-sm text-ink-muted">When agents propose design changes, they show up here.</p>
              </div>
            )}
            {shown.length > 0 && (
              <div className="mt-5 grid gap-6 md:grid-cols-[minmax(0,22.5rem)_minmax(0,1fr)] md:items-start md:gap-9">
                <aside aria-label="Pending review" className="order-2 min-w-0 md:sticky md:top-21 md:order-1 md:max-h-[calc(100dvh-6rem)] md:overflow-y-auto md:rounded-sheet">
                  <p className="mb-2 text-caption font-semibold text-ink-muted md:hidden">Up next</p>
                  <div className="rounded-sheet border border-line bg-panel/75 p-1.5 shadow-lg shadow-edge backdrop-blur-xl">
                    {shown.map((e, n) => (
                      <section key={e.key} className={n ? 'mt-2 border-t border-line pt-2' : ''}>
                        <div className="flex items-center justify-between gap-3 px-2.5 pt-1.5 pb-2">
                          <div className="min-w-0">
                            <h3 className="truncate text-body-sm font-semibold text-ink">{targetLabel(e.loaded.target)}</h3>
                            <p className="truncate font-mono text-code text-ink-muted">{repoKey(e.loaded.target.repo)}</p>
                          </div>
                          {e.items.length > 1 && e.loaded.target.writable && (
                            <Button variant="ghost" kbd="A" title="Approve every item here that has no blocking problems" onClick={() => queueUp(e, e.items.filter((i) => !i.variantOf), { action: 'approve' })} disabled={busy} className="shrink-0">
                              <Icon name="check" size={16} />Approve all
                            </Button>
                          )}
                        </div>
                        <ul role="listbox" aria-label={targetLabel(e.loaded.target)} className="grid gap-0.5">
                          {e.items.map((it) => (
                            <ItemRow key={it.id} item={it} selected={sel?.key === e.key && sel.id === it.id} change={changeOf(e.loaded, it)} queued={itemAction(queue[qid(e.key, it.id)]?.action)}
                              errors={blocking(itemViolations(e.loaded, it)).length} thumb={<Thumb design={e.loaded.design} item={it} />} onSelect={() => { setSel({ key: e.key, id: it.id }); setRejecting(false); setOpen(true); }} />
                          ))}
                        </ul>
                        {!e.loaded.target.writable && <p className="px-2.5 py-2 text-caption text-ink-muted">From a fork: review on GitHub instead.</p>}
                      </section>
                    ))}
                  </div>
                </aside>
                <main className="order-1 min-w-0 md:order-2">
                  {current && item ? (
                    <Detail loaded={current.loaded} item={item} busy={busy} rejecting={rejecting} note={note} setNote={setNote} queued={itemAction(queue[qid(current.key, item.id)]?.action)} onUndo={() => unqueue(current.key, item.id)}
                      position={position} total={flat.length}
                      {...(source.mode === 'demo' && !hintSeen ? { hint: <DemoHint onClose={() => { setHintSeen(true); try { localStorage.setItem('dh-demo-hint', '1'); } catch { /* private mode */ } }} /> } : {})}
                      onApprove={approve} onStartReject={() => setRejecting(true)} onReject={reject} onCancel={() => setRejecting(false)} />
                  ) : null}
                </main>
              </div>
            )}
          </div>
        </>
      )}

      {view === 'start' && (
        <>
          <header className={bar}><h1 className={title}>Setup</h1></header>
          <main className={page}>
            <Start />
            <div className="mt-8 grid gap-4 border-t border-line pt-5 md:hidden">
              <ThemeSwitch className="w-fit" />
              {account}
            </div>
          </main>
        </>
      )}

      {state === 'ready' && view !== 'inbox' && view !== 'start' && catalog && (
        <>
          <header className={bar}>
            <h1 className={title}>{LABEL[nav]}</h1>
            {entries.length > 1 && (
              <label className="ml-auto flex items-center gap-2 text-caption text-ink-muted">
                <span className="max-sm:sr-only">Showing</span>
                <select value={catalog.key} onChange={(e) => setCatalogKey(e.target.value)}
                  className="h-9 max-w-[14rem] rounded-control border border-line bg-raised px-2 text-body-sm text-ink shadow-sm shadow-edge">
                  {entries.map((e) => <option key={e.key} value={e.key}>{targetLabel(e.loaded.target)}</option>)}
                </select>
              </label>
            )}
          </header>
          <main className={page}>
            <div className="mx-auto max-w-6xl">
              {nav === 'repos' ? (
                <Repos entries={entries} waiting={waiting} current={catalog.key} onPick={setCatalogKey} part={view} onPart={go}>
                  {view === 'repos' || view === 'screens'
                    ? <Screens loaded={catalog.loaded} open={screen} onOpen={(id) => { setView('screens'); setScreen(id); }} onPick={(name) => pick(catalog, name)} picked={catalog.loaded.pending.filter((i) => queue[qid(catalog.key, i.id)]?.action === 'approve').map((i) => i.name)} queued={queued.filter((x) => x.key === catalog.key)} onNote={(d) => queueNote(catalog, d)} onUnqueue={(id) => unqueue(catalog.key, id)} />
                    : <Catalog loaded={catalog.loaded} view={view as CatalogView} />}
                </Repos>
              ) : <Catalog loaded={catalog.loaded} view="tokens" />}
            </div>
          </main>
        </>
      )}

      <nav aria-label="Views" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-line bg-canvas/95 px-1.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden">
        {NAV.map((v) => <Tab key={v.id} icon={v.icon} label={v.label} on={nav === v.id} onClick={() => { go(v.id); window.scrollTo({ top: 0 }); }} badge={v.id === 'inbox' ? total : 0} />)}
      </nav>

      {queued.length > 0 && (view === 'inbox' || view === 'screens') && (
        <div role="region" aria-label="Review" className="fixed inset-x-3 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+4.75rem)] z-30 mx-auto flex max-w-md items-center gap-2 rounded-sheet border border-line bg-raised p-2 pl-4 shadow-lg shadow-edge md:inset-x-auto md:bottom-6 md:left-62 md:w-80">
          <span className="min-w-0 flex-1 text-body-sm text-ink">
            {queued.filter((x) => x.action === 'approve').length} approve · {queued.filter((x) => x.action === 'reject').length} reject
            {queued.some((x) => x.action === 'comment' || x.action === 'resolve') && ` · ${queued.filter((x) => x.action === 'comment' || x.action === 'resolve').length} comment`}
          </span>
          <Button variant="ghost" onClick={() => setQueue({})} disabled={busy}>Clear</Button>
          <Button variant="approve" kbd="s" onClick={() => void submit()} loading={busy} disabled={busy}>Submit review</Button>
        </div>
      )}

      <ol aria-live="polite" data-testid="log" className="pointer-events-none fixed inset-x-4 bottom-24 z-40 grid justify-items-center gap-2 md:inset-x-auto md:right-6 md:bottom-6 md:justify-items-end">
        {log.map((l) => (
          <li key={l.id} className={`pointer-events-auto flex w-full max-w-sm items-start gap-2 rounded-panel border bg-raised px-4 py-3 text-body-sm shadow-lg shadow-edge ${l.error ? 'border-reject text-status-deprecated' : 'border-line text-ink'}`}>
            <Icon name={l.error ? 'x' : 'check'} size={16} className={`mt-0.5 ${l.error ? '' : 'text-status-approved'}`} />{l.text}
          </li>
        ))}
      </ol>
      </div>
    </div>
  );
}

/** A phone tab: the icon sits in a pill that fills when the tab is current. */
function Tab({ icon, label, on, onClick, badge = 0, expanded }: { icon: IconName; label: string; on: boolean; onClick: () => void; badge?: number; expanded?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-current={on ? 'page' : undefined} {...(expanded !== undefined ? { 'aria-expanded': expanded } : {})}
      className={`relative flex h-14 min-w-0 flex-col items-center justify-center gap-1 text-caption ${on ? 'font-medium text-ink' : 'text-ink-muted'}`}>
      <span className={`inline-flex h-7 w-11 items-center justify-center rounded-panel transition-colors duration-(--motion-duration-fast) ${on ? 'bg-ink text-canvas shadow-sm shadow-edge' : ''}`}><Icon name={icon} size={18} /></span>
      <span className="max-w-full truncate">{label}</span>
      {badge > 0 && <span className="absolute top-0 left-1/2 ml-2"><Count n={badge} /></span>}
    </button>
  );
}

/** The demo's first screen opens on an item with no context; this says what it is and what to do. */
function DemoHint({ onClose }: { onClose: () => void }) {
  return (
    <div role="note" className="flex items-start gap-3 rounded-panel border border-line bg-panel p-4 shadow-edge">
      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-accent" aria-hidden />
      <p className="min-w-0 flex-1 text-body-sm text-ink">
        An agent proposed this change on a pull request. Check the preview and the contrast, then approve it or reject it with a note.
        <span className="text-ink-muted"><span className="pointer-coarse:hidden"> Keys: <Kbd>a</Kbd> approve, <Kbd>r</Kbd> reject, <Kbd>j</Kbd> next.</span><span className="pointer-fine:hidden"> Swipe the card right to approve, left to reject.</span> Decisions are queued and sent together with Submit review.</span>
      </p>
      <button type="button" onClick={onClose} aria-label="Hide this tip" className="inline-flex size-8 shrink-0 items-center justify-center rounded-control text-ink-muted hover:bg-sunken hover:text-ink"><Icon name="x" size={16} /></button>
    </div>
  );
}

function Count({ n, on }: { n: number; on?: boolean }) {
  return <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-mono text-caption ${on ? 'bg-canvas text-ink' : 'bg-ink text-canvas'}`}>{n}</span>;
}

function targetLabel(t: Target) {
  return t.kind === 'pr' ? `#${t.number} ${t.title ?? t.ref}` : `${t.ref} (default branch)`;
}
