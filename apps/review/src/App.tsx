import type { ReviewItem } from '@designhub/format/core';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DemoSource } from './lib/demo';
import { readImport } from './lib/importLink';
import { GitHubSource } from './lib/github';
import { blocking, itemViolations, load, type Loaded } from './lib/model';
import type { DecisionInput } from './lib/review';
import { type AppRoute, readRoute, routePath } from './lib/route';
import { edgesOf, journeyOrder } from './lib/journey';
import { ComponentsBoard, type CompMode } from './views/Components';
import { StylesPage } from './views/Styles';
import { BrandPage } from './views/Brand';
import { getSession, isDemo, signOut, takeAuthError } from './lib/session';
import { type Access, repoKey, type Source, type Target, targetKey } from './lib/source';
import { Button } from './ui/Button';
import { bar, card, SpaceSwitch, SpaceTabs, type Space, ThemeToggle } from './ui/Desk';
import { Icon, Mark } from './ui/Icon';
import { ScreensBoard } from './views/Screens';
import { useDesignFiles, useScreens, useTrees } from './views/Live';
import { PhoneReview, usePhone } from './views/Phone';
import { type Picking, Repos } from './views/Repos';
import { SignIn } from './views/SignIn';
import { Start } from './views/Start';
import { type LoadStep, LoadingApp } from './views/Shell';
import type { TwinMode } from './views/Twin';

interface Entry { key: string; loaded: Loaded }

/** A decision waiting for "Submit review". Keyed by `${entry key}|${item id}`. */
type Queue = Record<string, DecisionInput & { key: string }>;
const qid = (key: string, id: string) => `${key}|${id}`;
interface LogLine { id: number; text: string; error?: boolean }

const fullKey = (t: Target) => `${repoKey(t.repo)}#${targetKey(t)}`;
/** Screens lead, as on the canvas: they are what a reviewer looks at first. */
const ORDER: ReviewItem['kind'][] = ['screen', 'component', 'tokens', 'token', 'icon', 'flow'];

async function loadTarget(source: Source, t: Target): Promise<Loaded> {
  const [head, base] = await Promise.all([
    source.snapshot(t.repo, t.ref),
    t.kind === 'pr' && t.baseRef && !t.repo.proposed ? source.snapshot(t.repo, t.baseRef) : Promise.resolve(undefined),
  ]);
  return load(t, head, base);
}

export function App() {
  const [authError] = useState(() => takeAuthError());
  // undefined while the session is being checked; null when signed out
  const [source, setSource] = useState<Source | null | undefined>(() => {
    if (isDemo()) {
      const demo = new DemoSource({ imported: readImport(location.hash), all: new URLSearchParams(location.search).get('demo') === 'all' });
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
  const [access, setAccess] = useState<Access>();
  const [picking, setPicking] = useState<Picking>();
  const [checking, setChecking] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const [queue, setQueue] = useState<Queue>({});
  const [login, setLogin] = useState<string>();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string>();
  const [route, setRoute] = useState<AppRoute>(() => readRoute());
  const [entryKey, setEntryKey] = useState<string>();
  const [twinMode, setTwinMode] = useState<TwinMode>('words');
  const [compMode, setCompMode] = useState<CompMode>('words');
  /** an icon or flow picked by name: they have no space of their own, so the dock holds them */
  const [loose, setLoose] = useState<string>();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const [menu, setMenu] = useState(false);
  const [signingIn] = useState(() => new URLSearchParams(location.search).has('signin'));
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<LogLine[]>([]);
  const [steps, setSteps] = useState<LoadStep[]>([]);
  const phone = usePhone();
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
        const reach = await source.access();
        const repos = reach.repos.flatMap((r) => r.systems);
        finish('Found repos with design/', String(repos.length));
        step('Listing open pull requests');
        const targets = (await Promise.all(repos.map((r) => source.targets(r)))).flat();
        finish('Listed branches and pull requests', String(targets.length));
        let read = 0;
        const reading = () => { if (live) setSteps([...done, { label: 'Reading design files', detail: `${read}/${targets.length}`, done: false }]); };
        reading();
        const loaded = await Promise.all(targets.map(async (t) => { const l = await loadTarget(source, t); read++; reading(); return { key: fullKey(t), loaded: l }; }));
        if (!live) return;
        setAccess(reach);
        setLogin(u.login);
        setEntries(loaded);
        setState('ready');
        // a PR an agent pushed to since the last review has no check yet: compute it (best effort)
        for (const t of targets) if (t.kind === 'pr' && t.writable) void source.ensureCheck?.(t).catch(() => undefined);
        // deep link from a check run or PR comment: ?repo=owner/name&pr=12
        const q = new URLSearchParams(location.search);
        const want = loaded.find((x) => [repoKey(x.loaded.target.repo), `${x.loaded.target.repo.owner}/${x.loaded.target.repo.repo}`].includes(q.get('repo') ?? '') && String(x.loaded.target.number) === q.get('pr'));
        // otherwise the first pull request with something waiting, then anything waiting, then the first repo
        const first = want ?? loaded.find((x) => x.loaded.target.kind === 'pr' && x.loaded.pending.length) ?? loaded.find((x) => x.loaded.pending.length) ?? loaded[0];
        if (first) setEntryKey(first.key);
      } catch (e) {
        if (!live) return;
        setError((e as Error).message);
        setState('error');
      }
    })();
    return () => { live = false; };
  }, [source]);

  /** Look for repos GitHub now lets DesignHub read, and add them without a reload. `every` also re-reads the ones that had no design/. */
  const inCheck = useRef(false);
  const checkRepos = useCallback(async (every: boolean) => {
    if (!source || !access || inCheck.current) return;
    inCheck.current = true;
    setChecking(true);
    try {
      const reach = await source.access(every ? access.repos.filter((r) => r.systems.length) : access.repos);
      const have = new Set(entries.map((e) => repoKey(e.loaded.target.repo)));
      const systems = reach.repos.flatMap((r) => r.systems).filter((r) => !have.has(repoKey(r)));
      const targets = (await Promise.all(systems.map((r) => source.targets(r)))).flat();
      const loaded = await Promise.all(targets.map(async (t) => ({ key: fullKey(t), loaded: await loadTarget(source, t) })));
      const fresh = reach.repos.filter((r) => !access.repos.some((x) => x.name === r.name)).map((r) => r.name);
      setAccess(reach);
      setEntries((es) => [...es, ...loaded]);
      setAdded((a) => [...a, ...fresh]);
      const found = fresh.length + loaded.length > 0;
      setPicking((p) => (p && !found ? 'nothing' : undefined));
      if (every && !found) say('Nothing new on GitHub');
    } catch (e) {
      say(`Could not check GitHub: ${(e as Error).message}`, true);
    } finally {
      inCheck.current = false;
      setChecking(false);
    }
  }, [source, access, entries, say]);
  // back from GitHub's repo picker, in this tab or from a window beside it
  useEffect(() => {
    if (!picking) return;
    const back = () => { if (document.visibilityState === 'visible') void checkRepos(false); };
    document.addEventListener('visibilitychange', back);
    addEventListener('focus', back);
    return () => { document.removeEventListener('visibilitychange', back); removeEventListener('focus', back); };
  }, [picking, checkRepos]);

  const entry = entries.find((e) => e.key === entryKey) ?? entries[0];
  const l = entry?.loaded;
  const head = useDesignFiles(l?.head.files);
  const base = useDesignFiles(l?.base?.files);
  const allScreens = useScreens(head?.files);
  const screens = useMemo(() => allScreens?.filter((s) => s.kind === 'screen' && !s.variant_of), [allScreens]);
  const trees = useTrees(head?.files, useMemo(() => (screens ?? []).map((s) => s.id), [screens]));
  const appIds = useMemo(() => {
    const app = (screens ?? []).filter((s) => s.platforms.some((p) => p !== 'web'));
    return journeyOrder(app, edgesOf(trees, app));
  }, [screens, trees]);

  // every screen, a website's landing page first: the order components are met in
  const flowOrder = useMemo(() => { const all = (screens ?? []).toSorted((x, y) => Number(x.platforms.some((p) => p !== 'web')) - Number(y.platforms.some((p) => p !== 'web'))); return journeyOrder(all, edgesOf(trees, all)); }, [screens, trees]);
  // waiting items by kind; screens in the order a person meets them, then anything changed before anything only re-proposed
  const pending = useMemo(() => {
    const changed = (i: ReviewItem) => Number(!(l?.base && l.base.files[i.path] !== l.head.files[i.path]));
    const step = (i: ReviewItem) => { const k = appIds.indexOf(i.name); return i.kind === 'screen' && k >= 0 ? k : appIds.length; };
    return (l?.pending ?? []).filter((i) => !i.variantOf).toSorted((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || step(a) - step(b) || changed(a) - changed(b));
  }, [l, appIds]);
  // the item the dock acts on: whatever the current space shows
  const contracts = useMemo(() => (l?.design.contracts ?? []).filter((c) => c.data && !c.inherited), [l]);
  const [focusOverride, setFocusOverride] = useState<string>();
  useEffect(() => { setFocusOverride(undefined); }, [route.screen, entryKey]);
  // the board opens on the screen this pull request changed, then on any app screen waiting
  // a change to the screen itself, not only its status line
  const reworked = (a?: string, b?: string) => (a ?? '').replace(/^\s*status .*$/m, '') !== (b ?? '').replace(/^\s*status .*$/m, '');
  const appScreen = (i: ReviewItem) => i.kind === 'screen' && !!screens?.some((x) => x.id === i.name);
  const focus = route.screen ?? focusOverride
    ?? pending.find((i) => appScreen(i) && l?.base && reworked(l.base.files[i.path], l.head.files[i.path]))?.name
    ?? pending.find(appScreen)?.name
    ?? screens?.find((s) => s.entry)?.id ?? screens?.[0]?.id;
  const compName = route.name ?? pending.find((i) => i.kind === 'component')?.name ?? contracts[0]?.name;
  const looseId = loose ?? (route.view === 'tokens' && route.name ? l?.pending.find((i) => i.kind === 'icon' && i.name === route.name)?.id : undefined);
  const looseItem = looseId ? l?.pending.find((i) => i.id === looseId && (i.kind === 'flow' ? route.view === 'screens' && !route.screen : route.view === 'tokens' && ['icon', 'tokens', 'token'].includes(i.kind))) : undefined;
  const item = looseItem ?? (route.view === 'screens' ? (l?.pending ?? []).find((i) => i.kind === 'screen' && i.name === focus)
    : route.view === 'components' ? pending.find((i) => i.kind === 'component' && i.name === compName)
      : route.view === 'tokens' ? pending.find((i) => i.kind === 'tokens' || i.kind === 'token' || i.kind === 'icon')
        : undefined);
  const queued = Object.values(queue);
  const isQueued = (it?: ReviewItem) => !!(it && entry && queue[qid(entry.key, it.id)]);

  // the address follows the route: Back, reload and shared links land in the same place
  const path = routePath(route);
  useEffect(() => {
    if (state !== 'ready' || location.pathname === path) return;
    history.pushState(null, '', path + location.search);
  }, [path, state]);
  useEffect(() => {
    const onPop = () => setRoute(readRoute());
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    const what = route.screen ?? (route.view === 'components' ? route.name : undefined);
    const label = { screens: 'Screens', components: 'Components', tokens: 'Global styles', brand: 'Brand', review: 'Your review', start: 'Setup' }[route.view];
    document.title = `${what ? `${what} · ` : ''}${label} · DesignHub`;
  }, [route]);
  // GitHub adds its own ids to the address when it sends someone back from choosing repos; nothing here reads them
  useEffect(() => {
    if (new URLSearchParams(location.search).has('setup_action')) history.replaceState(null, '', location.pathname);
  }, []);
  const go = useCallback((r: AppRoute) => { setRoute(r); setAsking(false); setMenu(false); }, []);
  const space = (s: Space) => go({ view: s });
  const openScreen = useCallback((id: string) => go({ view: 'screens', screen: id }), [go]);
  /** j and k: the next item waiting, in the space it lives in. */
  const move = useCallback((d: number) => {
    if (!pending.length) return;
    const i = item ? pending.findIndex((x) => x.id === item.id || x.name === item.variantOf) : -1;
    const n = pending[Math.min(pending.length - 1, Math.max(0, i + d))]!;
    if (n.kind === 'screen') {
      setLoose(undefined);
      if (route.screen) go({ view: 'screens', screen: n.name });
      else { go({ view: 'screens' }); setFocusOverride(n.name); }
    } else if (n.kind === 'icon' || n.kind === 'flow') { go({ view: n.kind === 'icon' ? 'tokens' : 'screens' }); setLoose(n.id); return; }
    else go(n.kind === 'component' ? { view: 'components', name: n.name } : { view: 'tokens' });
    setLoose(undefined);
  }, [pending, item, go, route.screen]);

  /** Queue decisions locally; nothing is written until "Submit review". */
  const queueUp = useCallback((it: ReviewItem, decision: { action: 'approve' } | { action: 'reject'; note: string }) => {
    if (!entry || !entry.loaded.target.writable) return;
    if (decision.action === 'approve' && blocking(itemViolations(entry.loaded, it)).length) { say(`${it.name} has failing checks: fix them before approving`, true); return; }
    setQueue((q) => ({ ...q, [qid(entry.key, it.id)]: { key: entry.key, id: it.id, action: decision.action, ...(decision.action === 'reject' ? { note: decision.note } : {}) } }));
  }, [entry, say]);
  const answer = useCallback((id: string, pick: number) => {
    if (!entry?.loaded.target.writable) return;
    setQueue((q) => ({ ...q, [qid(entry.key, id)]: { key: entry.key, id, action: 'answer', note: String(pick) } }));
  }, [entry]);
  const answered = useMemo(() => Object.fromEntries(queued.filter((x) => x.action === 'answer' && x.key === entry?.key).map((x) => [x.id, Number(x.note)])), [queued, entry]);
  const unqueue = useCallback((key: string, id: string) => setQueue((q) => { const n = { ...q }; delete n[qid(key, id)]; return n; }), []);

  /** One commit per pull request with every queued decision for it. */
  const submit = useCallback(async () => {
    if (!source || busy || !queued.length) return;
    setBusy(true);
    try {
      for (const key of [...new Set(queued.map((x) => x.key))]) {
        const e = entries.find((x) => x.key === key);
        const decisions = queued.filter((x) => x.key === key).map(({ key: _k, ...d }) => d);
        if (!e) continue;
        const t0 = e.loaded.target;
        try {
          const res = await source.submit(t0, e.loaded.head.sha ?? '', decisions);
          const target = res.target ?? { ...t0, headSha: res.sha };
          const next: Entry = { key: fullKey(target), loaded: await loadTarget(source, target) };
          // a decision on the default branch opens a PR, which takes that branch's place
          setEntries((es) => es.map((x) => (x.key === key ? next : x)));
          if (entryKey === key) setEntryKey(next.key);
          setQueue((q) => Object.fromEntries(Object.entries(q).filter(([, v]) => v.key !== key)));
          const where = target.kind === 'pr' ? `PR #${target.number}` : target.ref;
          const check = res.check && res.check !== 'demo' ? ` · check: ${res.check.replace('_', ' ')}` : '';
          say(`Submitted ${decisions.length} decision${decisions.length === 1 ? '' : 's'} · ${res.sha.slice(0, 7)} on ${where}${res.target ? ' (new PR)' : ''}${check}`);
        } catch (err) {
          say(`${targetLabel(t0)}: ${(err as Error).message}`, true);
        }
      }
    } finally {
      setBusy(false);
    }
  }, [source, busy, queued, entries, entryKey, say]);

  const approve = useCallback(() => {
    if (!item || !entry) return;
    // one version of a screen is kept: picking it drops any other pick in its group
    const group = item.variantOf ?? item.name;
    for (const o of entry.loaded.pending) if (o !== item && o.kind === 'screen' && (o.name === group || o.variantOf === group)) unqueue(entry.key, o.id);
    queueUp(item, { action: 'approve' });
    // a phone stays on the screen, so Submit is in reach; a desk moves on to the next item
    if (!phone && !item.variantOf && !(allScreens ?? []).some((s) => s.variant_of === item.name)) move(1);
  }, [item, entry, allScreens, queueUp, unqueue, move, phone]);
  const comment = useCallback((on: string, text: string) => {
    if (!entry?.loaded.target.writable) return;
    const id = `comment:${Date.now().toString(36)}`;
    setQueue((q) => ({ ...q, [qid(entry.key, id)]: { key: entry.key, id, action: 'comment', on, note: text } }));
    say(`Comment on ${on} queued`);
  }, [entry, say]);
  const resolve = useCallback((id: string) => {
    if (!entry?.loaded.target.writable) return;
    setQueue((q) => ({ ...q, [qid(entry.key, id)]: { key: entry.key, id, action: 'resolve' } }));
  }, [entry]);
  const reject = useCallback(() => {
    if (!item || !note.trim()) return;
    queueUp(item, { action: 'reject', note: note.trim() });
    setAsking(false);
    setNote('');
    move(1);
  }, [item, note, queueUp, move]);

  // a layout effect, so the keys work as soon as the item is on screen, not a moment later
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'j') { e.preventDefault(); move(1); }
      else if (e.key === 'k') { e.preventDefault(); move(-1); }
      else if (e.key === 'a') approve();
      else if (e.key === 'u' && entry && item) unqueue(entry.key, item.id);
      else if (e.key === 's') { e.preventDefault(); void submit(); }
      else if (e.key === 'r' && item) { e.preventDefault(); setAsking(true); }
      else if (e.key === 'Escape') { if (asking) setAsking(false); else if (menu) setMenu(false); else if (route.screen) go({ view: 'screens' }); else if (route.view === 'components' && route.name) go({ view: 'components' }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [move, approve, unqueue, submit, entry, item, asking, menu, route.screen, route.view, route.name, go]);


  const onBoard = route.view === 'screens' || route.view === 'components';
  if (source === undefined) return <LoadingApp board={onBoard} />;
  if (!source) {
    // an expired session: back to the sign-in screen at this same address (/app on the website, / on an app-only install)
    if (!signingIn && !authError) { void signOut().then(() => location.assign('?signin')); return null; }
    return <SignIn {...(authError ? { error: authError } : {})} />;
  }
  // the board also waits for the core to read the screens; Setup has nothing to wait for
  if (state === 'loading' || (route.view === 'screens' && head && !screens)) return <LoadingApp board={onBoard} {...(source.mode === 'github' ? { steps } : {})} />;
  if (state === 'error') {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-12" role="alert">
        <h1 className="text-title-sm text-ink">Could not load design folders</h1>
        <p className="mt-1 text-body text-status-deprecated">{error}</p>
        {source.mode === 'github' && <Button className="mt-4" onClick={() => { void signOut().then(() => location.assign('?signin')); }}>Sign in again</Button>}
      </div>
    );
  }

  const writable = !!l?.target.writable;
  const prWords = l ? (l.target.kind === 'pr' ? `Pull request ${l.target.number}` : l.target.ref) : '';
  const repoName = l ? l.target.repo.repo : '';
  const toasts = (
    <ol aria-live="polite" data-testid="log" className="pointer-events-none fixed inset-x-4 bottom-24 z-50 grid justify-items-center gap-2 md:inset-x-auto md:top-20 md:right-6 md:bottom-auto md:justify-items-end">
      {log.map((x) => (
        <li key={x.id} className={`pointer-events-auto flex w-full max-w-sm items-start gap-2 px-4 py-3 text-body-sm ${card} ${x.error ? 'text-desk-no' : 'text-desk-ink'}`}>
          <Icon name={x.error ? 'x' : 'check'} size={16} className={`mt-0.5 ${x.error ? '' : 'text-desk-ok'}`} />{x.text}
        </li>
      ))}
    </ol>
  );

  const chooseUrl = source.mode === 'github' ? installUrl ?? access?.chooseUrl : undefined;
  // GitHub opens in a tab of its own; this one shows the list the new repo lands in
  const choose = () => { setPicking('waiting'); go({ view: 'start' }); };
  const addItem = 'flex items-center gap-2 rounded-tab px-2.5 py-2 text-left font-medium hover:bg-desk-raise';
  const addLabel = <><Icon name="plus" size={16} />Add a repo</>;

  /** The repo pill: which repo and pull request, and behind it the others, Setup and sign out. */
  const pill = (short: boolean) => (
    <div className="relative min-w-0 shrink-0">
      <button type="button" aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu((m) => !m)}
        className={`flex items-center gap-2.5 px-3.5 py-2.5 ${short ? '' : `${card.replace('rounded-row', 'rounded-lg')} shadow-none`}`}>
        <Mark size={20} /><span className="font-semibold">{repoName || 'DesignHub'}</span>
        <span className={`text-desk-muted ${short ? 'max-[359px]:hidden' : ''}`}>{short ? prWords.replace('Pull request', 'PR') : `${prWords}${route.view === 'screens' && l?.target.kind === 'pr' && !route.screen ? `, by ${pending.some((i) => i.by !== 'agent') ? 'you and the agent' : 'the agent'}` : ''}`}</span>
      </button>
      {menu && (
        <div role="menu" className={`absolute top-full left-0 z-40 mt-2 flex w-80 flex-col gap-0.5 p-1.5 ${card}`}>
          <span className="px-2.5 pt-1.5 pb-1 text-caption text-desk-muted">Repos and pull requests</span>
          {entries.map((e) => {
            const n = e.loaded.pending.length;
            return (
              <button key={e.key} role="menuitemradio" aria-checked={e.key === entry?.key} type="button" onClick={() => { setEntryKey(e.key); go({ view: 'screens' }); }}
                className={`flex items-center justify-between gap-3 rounded-tab px-2.5 py-2 text-left ${e.key === entry?.key ? 'bg-desk-raise' : 'hover:bg-desk-raise'}`}>
                <span className="min-w-0 truncate"><span className="font-medium">{e.loaded.target.repo.repo}</span> <span className="text-desk-muted">{targetLabel(e.loaded.target)}</span></span>
                {n > 0 && <span className="shrink-0 text-caption text-desk-signal-text">{n} waiting</span>}
              </button>
            );
          })}
          <span aria-hidden className="my-1 h-px bg-desk-rule" />
          {route.screen && <button role="menuitem" type="button" onClick={() => go({ view: 'screens' })} className="rounded-tab px-2.5 py-2 text-left hover:bg-desk-raise">All screens <span className="text-desk-muted">(esc)</span></button>}
          {chooseUrl
            ? <a role="menuitem" href={chooseUrl} target="_blank" rel="noopener" onClick={choose} className={addItem}>{addLabel}<span className="ml-auto text-caption text-desk-muted">on GitHub</span></a>
            : <button role="menuitem" type="button" onClick={() => go({ view: 'start' })} className={addItem}>{addLabel}</button>}
          <button role="menuitem" type="button" onClick={() => go({ view: 'start' })} className="rounded-tab px-2.5 py-2 text-left hover:bg-desk-raise">Setup</button>
          {source.mode === 'github' && <button role="menuitem" type="button" onClick={() => { void signOut().then(() => location.assign('/')); }} className="rounded-tab px-2.5 py-2 text-left text-desk-muted hover:bg-desk-raise">Sign out{login ? ` @${login}` : ''}</button>}
        </div>
      )}
    </div>
  );

  // with nothing to review yet, every address shows how to add a repo
  if (route.view === 'start' || !entry || !l || !head) {
    const rows = (access?.repos ?? []).map((repo) => {
      const mine = entries.filter((e) => `${e.loaded.target.repo.owner}/${e.loaded.target.repo.repo}` === repo.name);
      const lead = mine.find((e) => e.loaded.pending.length) ?? mine[0];
      return {
        repo, added: added.includes(repo.name), waiting: lead?.loaded.pending.length ?? 0,
        ...(lead ? { open: lead.key } : {}), ...(lead?.loaded.target.repo.proposed ? { pull: lead.loaded.target.number } : {}),
      };
    });
    return (
      <div className="min-h-dvh bg-canvas">
        <header className="sticky top-0 z-20 flex min-h-14 items-center gap-2.5 border-b border-line bg-canvas/90 px-4 backdrop-blur-md md:px-9">
          {entry && <button type="button" onClick={() => go({ view: 'screens' })} className="flex items-center gap-1.5 text-body-sm text-ink-muted hover:text-ink"><Icon name="back" size={16} />Back</button>}
          <h1 className="text-title text-ink">Setup</h1>
        </header>
        <Start>
          <Repos rows={rows} demo={source.mode === 'demo'} chooseUrl={chooseUrl} picking={picking} checking={checking} onChoose={choose} onCheck={() => void checkRepos(true)}
            onOpen={(key) => { setEntryKey(key); go({ view: 'screens' }); }} />
        </Start>
        {toasts}
      </div>
    );
  }

  const askBox = asking && item && (
    <form onSubmit={(e) => { e.preventDefault(); reject(); }} className={`fixed bottom-24 left-1/2 z-40 flex w-[min(30rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-2 p-3 text-body-sm text-desk-ink ${card}`}>
      <label htmlFor="ask" className="text-desk-muted">What should the agent change in <span className="font-mono text-desk-ink">{item.name}</span>?</label>
      <textarea id="ask" autoFocus value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="resize-none rounded-tab border border-desk-rule bg-desk-raise p-2.5 outline-none focus:border-desk-signal"
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) reject(); if (e.key === 'Escape') setAsking(false); }} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setAsking(false)} className="h-9 rounded-button px-3 text-desk-muted">Cancel</button>
        <button type="submit" disabled={!note.trim()} className="h-9 rounded-button bg-desk-ink px-3.5 font-medium text-desk-bg disabled:opacity-50">Queue</button>
      </div>
    </form>
  );

  const queuedNames = new Set(queued.filter((x) => x.key === entry.key && x.action === 'approve').map((x) => l.pending.find((i) => i.id === x.id)?.name ?? ''));
  const info = route.screen ? allScreens?.find((s) => s.id === route.screen) : undefined;
  const group = info ? (allScreens ?? []).filter((s) => s.id === (info.variant_of ?? info.id) || s.variant_of === (info.variant_of ?? info.id)).map((s) => s.id) : [];

  const submitBox = (
    <div role="region" aria-label="Review" className={`flex items-center gap-1 p-1 ${bar}`}>
      <span className="px-2.5 text-desk-muted">{queued.length ? `${queued.length} queued` : `${pending.length} waiting`}</span>
      <button type="button" onClick={() => void submit()} disabled={!queued.length || busy} title="Submit review (s)"
        className="h-9 rounded-tab bg-desk-ink px-3.5 font-medium text-desk-bg disabled:opacity-60">{busy ? 'Submitting' : 'Submit review'}</button>
    </div>
  );
  const topBar = phone ? (
    <header className="flex items-center gap-2">
      {pill(true)}
      <SpaceSwitch value={route.view as Space} onChange={space} />
      <ThemeToggle big />
    </header>
  ) : (
    <header className="relative flex items-center gap-2.5">
      {pill(false)}
      <div className="flex-1" />
      <div className="absolute left-1/2 -translate-x-1/2 max-xl:static max-xl:translate-x-0"><SpaceTabs value={route.view as Space} onChange={space} /></div>
      <div className="flex-1 max-xl:hidden" />
      {submitBox}
      <ThemeToggle />
    </header>
  );
  const componentsBoard = (
    <ComponentsBoard repo={repoKey(l.target.repo)} design={l.design} files={l.head.files} head={head} trees={trees} screens={screens ?? []} order={flowOrder} name={route.name}
      onFocus={(n) => go(n ? { view: 'components', name: n } : { view: 'components' })} onScreen={openScreen} phone={phone} top={topBar}
      onApprove={approve} onAsk={() => setAsking(true)} can={!!item && writable && !isQueued(item)} queuedNames={queuedNames} mode={compMode} onMode={setCompMode} />
  );
  const stylesPage = (
    <StylesPage design={l.design} files={l.head.files} trees={trees} screens={screens ?? []} pending={l.pending} queued={new Set(queued.filter((x) => x.key === entry.key).map((x) => x.id))}
      onApprove={(its) => its.forEach((it) => queueUp(it, { action: 'approve' }))} onAsk={(it) => { setLoose(it.id); setAsking(true); }} can={writable} phone={phone} top={topBar} />
  );
  const screensBoard = screens && (
    <ScreensBoard loaded={l} head={head} base={base} screens={screens} all={allScreens ?? screens} trees={trees} focus={route.screen} onFocus={(id) => (id ? openScreen(id) : go({ view: 'screens' }))}
      queuedNames={queuedNames} login={login} phone={phone} top={topBar} onApprove={approve} onAsk={() => setAsking(true)} can={!!item && writable && !isQueued(item)}
      onComment={comment} onResolve={resolve} resolving={new Set(queued.filter((x) => x.action === 'resolve').map((x) => x.id))} onAnswer={answer} answered={answered}
      mode={twinMode} onMode={setTwinMode} versions={group.length > 1 ? { ids: group, onOpen: openScreen } : undefined} />
  );

  const brandPage = <BrandPage design={l.design} files={l.head.files} base={l.base?.files} trees={trees} screens={screens ?? []} onScreen={openScreen} phone={phone} top={topBar} />;
  const page = route.view === 'review' && phone ? (
    <div className="dh-desk min-h-dvh bg-desk-bg text-body-sm text-desk-ink">
      <PhoneReview head={head} items={queued.filter((x) => x.key === entry.key).map((x) => ({ d: x, item: l.pending.find((i) => i.id === x.id) }))} screens={screens ?? []} pr={prWords}
        onBack={() => history.length > 1 ? history.back() : go({ view: 'screens' })} onUndo={(id) => unqueue(entry.key, id)} onSubmit={() => void submit()} busy={busy} />
    </div>
  ) : route.view === 'components' ? componentsBoard : route.view === 'tokens' ? stylesPage : route.view === 'brand' ? brandPage : screensBoard;

  return (
    <>
      {page}
      {phone && route.view !== 'review' && queued.length > 0 && (
        <button type="button" onClick={() => go({ view: 'review' })} className={`fixed bottom-4 left-3 z-40 flex h-11 items-center gap-2 rounded-lg px-3.5 font-medium text-desk-ink ${card}`}>
          {queued.length} queued<span className="text-desk-muted">Review</span>
        </button>
      )}
      {askBox}
      {toasts}
    </>
  );
}

function targetLabel(t: Target) {
  return t.kind === 'pr' ? `#${t.number} ${t.title ?? t.ref}` : `${t.ref} (default branch)`;
}
