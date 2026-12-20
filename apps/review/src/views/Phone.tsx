import type { Design, ReviewItem } from '@designhub/format/core';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { core, type CheckLine, type ScreenInfo } from '../lib/core';
import { edgesOf, layout } from '../lib/journey';
import type { DecisionInput } from '../lib/review';
import { usePageDark } from '../lib/theme';
import type { Tree } from '../lib/twin';
import { card, Pin, Seg, Status, ThemeToggle } from '../ui/Desk';
import { Mark } from '../ui/Icon';
import { useSwipe } from '../ui/swipe';
import { type Box, Live, useScreenHtml } from './Live';
import { rolesOf, useReach } from './Palette';
import { FileRows, MODES, PartText, type TwinMode, useTwin } from './Twin';

type Snap = { files: Record<string, string>; css: string };

/** Phones get their own boards, as on the canvas: below 768px wide. */
export function usePhone() {
  const q = '(max-width: 767px)';
  const [on, setOn] = useState(() => typeof matchMedia === 'function' && matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const f = () => setOn(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return on;
}

const btn = 'flex h-12 items-center justify-center rounded-lg border border-desk-rule font-medium disabled:opacity-40';
const chev = (d: string) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d={d} /></svg>;
const BACK = 'M15 5l-7 7 7 7';

interface Review { onAsk: () => void; onApprove: () => void; can: boolean; queued: number; onReview: () => void }

function Top({ children, onBack }: { children: ReactNode; onBack?: () => void }) {
  return (
    <header className="flex items-center gap-2 py-3 pr-4 pl-3">
      {onBack && <button type="button" onClick={onBack} aria-label="Back" className="flex size-11 items-center justify-center rounded-lg">{chev(BACK)}</button>}
      {children}
      <div className="flex-1" />
      <ThemeToggle big />
    </header>
  );
}

/** The phone's visible height, kept current as browser bars come and go. */
function useViewH() {
  const [h, setH] = useState(() => (typeof window === 'undefined' ? 844 : window.innerHeight));
  useEffect(() => {
    const on = () => setH(window.visualViewport?.height ?? window.innerHeight);
    on();
    window.visualViewport?.addEventListener('resize', on);
    window.addEventListener('resize', on);
    return () => { window.visualViewport?.removeEventListener('resize', on); window.removeEventListener('resize', on); };
  }, []);
  return h;
}

/** Screens on a phone: the journey as a stepper, one screen at a time, and the decision under it. */
export function PhoneScreens({ screens, trees, head, focus, onFocus, onOpen, menu, queuedNames, onAsk, onApprove, can }: {
  screens: ScreenInfo[]; trees: Record<string, Tree>; head: Snap; focus: string; onFocus: (id: string) => void; onOpen: (id: string) => void; menu: ReactNode; queuedNames: Set<string>;
} & Review) {
  const dark = usePageDark();
  const edges = useMemo(() => edgesOf(trees, screens), [trees, screens]);
  // the path is laid out once around the screen under review, then stays put while you step along it
  const [anchor] = useState(focus);
  const path = useMemo(() => {
    if (!screens.some((s) => s.id === anchor)) return screens.map((s) => s.id).slice(0, 4);
    const lay = layout(screens, edges, anchor);
    return [...lay.before, lay.focus, ...(lay.after ? [lay.after] : [])];
  }, [screens, edges, anchor]);
  const cur = Math.max(0, path.indexOf(focus));
  const pick = (i: number) => onFocus(path[Math.max(0, Math.min(path.length - 1, i))]!);
  const info = (id: string) => screens.find((s) => s.id === id);
  const status = (id: string) => (queuedNames.has(id) ? 'queued' : info(id)?.status ?? 'draft');
  const swipe = useSwipe('x', { left: () => pick(cur + 1), right: () => pick(cur - 1) });
  // the slide takes what is left after the stepper, the decision and the tab bar, so nothing hides under them
  const slideH = Math.max(260, Math.min(490, useViewH() - 330));
  const scale = slideH / 845;
  const edge = cur ? edges.find((e) => e.from === path[cur - 1] && e.to === path[cur])?.label : undefined;
  return (
    <div className="relative min-h-dvh overflow-hidden pb-28">
      <header className="flex items-center gap-2 py-3 pr-4 pl-1">{menu}<div className="flex-1" /><ThemeToggle big /></header>
      <div className="relative mx-6 mt-1 h-11">
        <span aria-hidden className="absolute inset-x-5.5 top-1.75 h-[1.5px] bg-desk-wire" />
        {path.map((id, i) => (
          <button key={id} type="button" onClick={() => pick(i)} aria-label={id} aria-current={i === cur ? 'step' : undefined}
            className="absolute top-0 -ml-5.5 flex w-11 flex-col items-center gap-1.5" style={{ left: `calc(22px + ${i} * (100% - 44px) / ${Math.max(1, path.length - 1)})` }}>
            <span aria-hidden className={`mt-0.5 size-3 rounded-full transition-[background,box-shadow] duration-(--motion-duration-base) ${i === cur ? 'bg-desk-signal shadow-[0_0_0_4px_var(--color-desk-bg),0_0_0_5.5px_var(--color-desk-signal)]' : i < cur ? 'bg-desk-ink' : 'bg-desk-panel shadow-[inset_0_0_0_1.5px_var(--color-desk-wire)]'}`} />
            <span className={`font-mono text-code whitespace-nowrap ${i === cur ? 'text-desk-ink' : 'text-desk-muted'}`}>{id}</span>
          </button>
        ))}
      </div>
      <div {...swipe.props} style={{ ...swipe.props.style, height: slideH + 8 }} className="relative mx-px mt-4 overflow-hidden" aria-live="polite">
        {path.map((id, i) => <Slide key={id} id={id} head={head} theme={dark ? 'dark' : 'light'} offset={i - cur} drag={swipe.drag} scale={scale} hot={i === cur && status(id) === 'in_review'} onOpen={() => (i === cur ? onOpen(id) : pick(i))} />)}
      </div>
      <div role="region" aria-label="Review">
      <div className="mx-6 mt-4 flex min-h-6 items-center gap-2">
        <span className="font-mono font-medium">{path[cur]}</span><Status status={status(path[cur]!)} />
        <span className="ml-auto text-caption text-desk-muted">{edge ? `after ${edge}` : 'start'}</span>
      </div>
      <div className="mx-4 mt-3.5 flex gap-2">
        <button type="button" onClick={() => pick(cur - 1)} disabled={!cur} aria-label="Previous screen" className={`${btn} w-12 bg-desk-panel`}>{chev(BACK)}</button>
        <button type="button" onClick={onAsk} disabled={!can} className={`${btn} flex-1 bg-desk-panel text-desk-no`}>Ask for changes</button>
        <button type="button" onClick={onApprove} disabled={!can} className={`${btn} flex-1 bg-desk-panel text-desk-ok`}>Approve</button>
        <button type="button" onClick={() => pick(cur + 1)} disabled={cur >= path.length - 1} aria-label="Next screen" className={`${btn} w-12 bg-desk-panel`}>{chev('M9 5l7 7-7 7')}</button>
      </div>
      </div>
    </div>
  );
}

function Slide({ id, head, theme, offset, drag, scale, hot, onOpen }: { id: string; head: Snap; theme: 'light' | 'dark'; offset: number; drag: number; scale: number; hot: boolean; onOpen: () => void }) {
  const w = 390 * scale;
  const { html } = useScreenHtml(head, Math.abs(offset) <= 1 ? id : undefined, { theme });
  return (
    <button type="button" onClick={onOpen} aria-label={offset ? `Go to ${id}` : `Open ${id}`} tabIndex={Math.abs(offset) > 1 ? -1 : 0}
      className={`absolute top-1 overflow-hidden rounded-2xl ${drag ? '' : 'transition-[left,transform,opacity] duration-(--motion-duration-slow) ease-(--motion-ease-out)'} ${hot ? 'shadow-[0_0_0_2px_var(--color-desk-signal),var(--shadow-float)]' : 'shadow-float'}`}
      style={{ left: `calc(50% - ${w / 2}px + ${offset * (w + 22) + drag}px)`, opacity: offset ? 0.5 : 1, transform: `scale(${offset ? 0.9 : 1})` }}>
      <Live html={html} title={id} scale={scale} height={845} />
    </button>
  );
}

/** One screen on a phone: versions and themes on top, the render, and Twin in a sheet that pulls up from the note. */
export function PhoneScreen({ info, head, base, login, onBack, onStep, mode, onMode, onAsk, onApprove, can, queued, onReview }: {
  info: ScreenInfo; head: Snap; base?: Snap | undefined; login?: string | undefined; onBack: () => void; mode: TwinMode; onMode: (m: TwinMode) => void;
  /** the next or previous screen along the app's journey, for a sideways swipe */
  onStep: (d: 1 | -1) => void;
} & Review) {
  const [version, setVersion] = useState<'main' | 'proposed'>('proposed');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [state, setState] = useState('default');
  const [sheet, setSheet] = useState(false);
  const snap = version === 'main' && base ? base : head;
  const data = useTwin(snap, version === 'main' ? undefined : base, info.id, info.platforms, login);
  const { html } = useScreenHtml(snap, info.id, { state, theme });
  const [boxes, setBoxes] = useState<Record<string, Box>>({});
  const onBoxes = useCallback((b: Record<string, Box>) => setBoxes(b), []);
  const changed = data?.twin.parts.find((p) => p.change);
  const [checks, setChecks] = useState<CheckLine[]>();
  useEffect(() => {
    let live = true;
    core<CheckLine[]>({ cmd: 'check', files: snap.files }).then((c) => live && setChecks(c.filter((x) => x.file === `design/screens/${info.id}.screen` && !x.warn)), () => live && setChecks(undefined));
    return () => { live = false; };
  }, [snap.files, info.id]);
  const side = useSwipe('x', { left: () => onStep(1), right: () => onStep(-1) });
  const pullUp = useSwipe('y', { up: () => setSheet(true) });
  const pullDown = useSwipe('y', { down: () => setSheet(false) });
  // fit the render between the controls on top and the decision bar, on short phones too
  const s = Math.max(0.42, Math.min(242 / 390, (useViewH() - 300) / 843));
  const b = changed ? boxes[changed.path] : undefined;
  const note = version === 'main'
    ? 'Main shows the screen before this pull request. Switch to Proposed for the change.'
    : changed ? `${changed.asked ? `${changed.asked.by === login ? 'Your' : 'A'} comment asked for this. ` : ''}${changed.change}.` : 'Nothing on this screen changed in this pull request.';
  return (
    <div className="relative min-h-dvh overflow-hidden pb-32">
      <Top onBack={onBack}><span className="font-mono font-medium">{info.id}</span><Status status={info.status} /></Top>
      <div className="mx-4 flex gap-2">
        {base && <Seg label="Version" className="flex-1 [&>button]:flex-1 [&>button]:h-9" items={[{ id: 'main', label: 'Main' }, { id: 'proposed', label: 'Proposed' }]} value={version} onChange={setVersion} />}
        <Seg label="Design theme" className="flex-1 [&>button]:flex-1 [&>button]:h-9" items={[{ id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }]} value={theme} onChange={setTheme} />
      </div>
      <div className="mx-4 mt-3 flex items-center gap-1.5">
        {info.states.map((x) => (
          <button key={x} type="button" aria-pressed={x === state} onClick={() => setState(x)}
            className={`h-8 rounded-full border px-3 font-mono text-code ${x === state ? 'border-desk-ink bg-desk-ink text-desk-bg' : 'border-desk-rule text-desk-muted'}`}>{x}</button>
        ))}
        {checks && <span className={`ml-auto text-caption ${checks.length ? 'text-desk-no' : 'text-desk-ok'}`}>{checks.length ? `${checks.length} ${checks.length === 1 ? 'check fails' : 'checks fail'}` : 'Checks pass'}</span>}
      </div>
      <div {...side.props}>
      <div style={{ transform: `translateX(${side.drag / 2}px)` }} className={`relative mx-auto mt-3.5 w-fit rounded-2xl ${side.drag ? '' : 'transition-transform duration-(--motion-duration-base)'} ${info.status === 'in_review' ? 'shadow-[0_0_0_2px_var(--color-desk-signal),var(--shadow-float)]' : 'shadow-float'}`}>
        <Live html={html} title={info.id} scale={s} height={843} screen={info.id} paths={changed ? [changed.path] : []} onBoxes={onBoxes} className="rounded-2xl" />
        {b && version === 'proposed' && (
          <>
            <span aria-hidden className="pointer-events-none absolute rounded-md border-[1.5px] border-desk-signal" style={{ left: b.x * s - 3, top: b.y * s - 3, width: b.w * s + 6, height: b.h * s + 6 }} />
            <span className="absolute rounded-full bg-desk-signal px-1.75 py-0.5 text-caption font-medium whitespace-nowrap text-desk-on-signal" style={{ left: Math.min((b.x + b.w) * s + 8, 390 * s - 92), top: (b.y + b.h / 2) * s - 10 }}>Text changed</span>
          </>
        )}
        {changed && version === 'proposed' && <Pin n={1} className="absolute -right-3 top-9 size-6.5" />}
      </div>
      </div>
      <button type="button" {...pullUp.props} onClick={() => setSheet(true)} aria-expanded={sheet} className="mx-4 mt-3 flex items-center gap-2 text-left text-caption text-desk-muted">
        {changed && <Pin n={1} className="size-4.5" />}<span>{note}</span>
      </button>
      {sheet && (
        <div role="dialog" aria-label={`${info.id}, beside the screen`} className="fixed inset-x-0 bottom-0 z-40 flex max-h-[78dvh] flex-col gap-3 rounded-t-phone border-t border-desk-rule bg-desk-panel px-4 pt-2.5 pb-6 shadow-float" style={{ transform: `translateY(${Math.max(0, pullDown.drag)}px)` }}>
          <button type="button" {...pullDown.props} onClick={() => setSheet(false)} aria-label="Close" className="-mt-2.5 flex h-8 w-full items-center justify-center self-center"><span className="h-1.25 w-9 rounded-full bg-desk-wire" /></button>
          <Seg label="Beside the screen" className="[&>button]:flex-1" items={MODES} value={mode} onChange={(m) => { onMode(m); if (m === 'off') setSheet(false); }} />
          <div className="min-h-0 overflow-y-auto">
            {mode === 'file' && data
              ? <FileRows rows={data.rows} onSel={() => undefined} />
              : <div className="flex flex-col gap-2">{data?.twin.parts.map((p) => <div key={p.path} className="flex flex-col gap-1 rounded-tab border border-desk-rule p-3"><PartText p={p} /></div>)}</div>}
          </div>
        </div>
      )}
      <div role="region" aria-label="Review" className="fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-desk-rule bg-desk-panel px-4 pt-3 pb-6">
        <button type="button" onClick={onAsk} disabled={!can} className={`${btn} flex-1 text-desk-no`}>Ask for changes</button>
        <button type="button" onClick={onApprove} disabled={!can} className={`${btn} flex-1 text-desk-ok`}>Approve</button>
        <button type="button" onClick={onReview} disabled={!queued} className="flex h-12 items-center rounded-lg bg-desk-ink px-3.5 font-medium text-desk-bg disabled:opacity-50">Submit {queued}</button>
      </div>
    </div>
  );
}

/** Your review: what is queued, and the one commit it becomes. */
export function PhoneReview({ head, items, screens, pr, onBack, onUndo, onSubmit, busy }: {
  head: Snap; items: { d: DecisionInput; item: ReviewItem | undefined }[]; screens: ScreenInfo[]; pr: string; onBack: () => void; onUndo: (id: string) => void; onSubmit: () => void; busy: boolean;
}) {
  const dark = usePageDark();
  const n = items.length;
  const words = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] ?? String(n);
  const tally = (['approve', 'reject', 'answer', 'comment', 'resolve'] as const).map((a) => [a, items.filter((x) => x.d.action === a).length] as const).filter(([, c]) => c).map(([a, c]) => `${a} ${c}`).join(', ');
  return (
    <div className="relative min-h-dvh pb-40">
      <Top onBack={onBack}><span className="text-body-lg font-semibold">Your review</span><span className="text-desk-muted">{pr}</span></Top>
      <p className="mx-6 mt-1 leading-5 text-desk-muted">{n ? `${words} ${n === 1 ? 'decision is' : 'decisions are'} waiting. Nothing is written until you submit.` : 'Nothing queued yet. Approve or ask for changes on a screen first.'}</p>
      <ul className="mx-4 mt-3 flex flex-col gap-4">
        {items.map(({ d, item }) => {
          const screen = item?.kind === 'screen' ? item.name : undefined;
          const s = screens.find((x) => x.id === screen);
          const ok = d.action === 'approve';
          return (
            <li key={d.id} className={`dh-rise flex items-center gap-3.5 p-3 ${card} rounded-xl`}>
              {screen ? <Thumb head={head} id={screen} theme={dark ? 'dark' : 'light'} /> : <span className="h-34.5 w-16 shrink-0 rounded-button bg-desk-raise" />}
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="font-mono font-medium">{item?.name ?? d.id}</span>
                <span className={`flex items-center gap-1.5 ${ok ? 'text-desk-ok' : d.action === 'reject' ? 'text-desk-no' : 'text-desk-ink'}`}>
                  {ok && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M5 12l5 5 9-10" /></svg>}
                  {{ approve: 'Approve', reject: 'Ask for changes', answer: 'Answer', comment: 'Comment', resolve: 'Resolve' }[d.action]}
                  <button type="button" onClick={() => onUndo(d.id)} aria-label={`Undo ${item?.name ?? d.id}`} className="ml-auto text-caption text-desk-muted underline">Undo</button>
                </span>
                <span className="text-caption leading-4 text-desk-muted">{d.note && d.action !== 'answer' ? d.note : s?.title ?? item?.note ?? ''}</span>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="fixed inset-x-0 bottom-0 z-30 flex flex-col gap-2.5 border-t border-desk-rule bg-desk-panel px-4 pt-3 pb-6">
        {n > 0 && <span className="font-mono text-code text-desk-muted">design: review, {tally}</span>}
        <button type="button" onClick={onSubmit} disabled={!n || busy} className="h-13 rounded-submit bg-desk-ink text-body-lg font-semibold text-desk-bg disabled:opacity-50">{busy ? 'Submitting' : 'Submit review'}</button>
      </div>
    </div>
  );
}

function Thumb({ head, id, theme }: { head: Snap; id: string; theme: 'light' | 'dark' }) {
  const { html } = useScreenHtml(head, id, { theme });
  return <Live html={html} title={id} scale={64 / 390} height={841} className="shrink-0 rounded-button" />;
}

/** Tokens on a phone: the colour roles as a list, and what one reaches in a sheet. */
export function PhoneTokens({ design, trees, app, role, onRole, onScreen }: { design: Design; trees: Record<string, Tree>; app: string[]; role: string | undefined; onRole: (r: string) => void; onScreen: (id: string) => void }) {
  const roles = useMemo(() => rolesOf(design), [design]);
  const cur = roles.find((r) => r.name === role) ?? roles.find((r) => r.name === 'action.primary') ?? roles[0];
  const [open, setOpen] = useState(true);
  const pullDown = useSwipe('y', { down: () => setOpen(false) });
  const reach = useReach(design, trees, app, cur?.name ?? '');
  const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs[0] ?? '');
  // the screens in the sentence open the screen, so the sheet needs no chips
  const screenLinks = reach.screens.flatMap((id, i) => [
    ...(i === 0 ? [] : [i === reach.screens.length - 1 ? ' and ' : ', ']),
    <button key={id} type="button" onClick={() => onScreen(id)} className="inline underline decoration-desk-wire underline-offset-3">{id}</button>,
  ]);
  return (
    <div className="relative min-h-dvh pb-80">
      <header className="flex items-center gap-2 px-4 py-3.5">
        <Mark size={22} /><span className="text-body-lg font-semibold">Tokens</span><span className="text-desk-muted">{roles.length} colour roles</span>
        <div className="flex-1" /><ThemeToggle big />
      </header>
      <div className={`mx-4 flex flex-col p-1 ${card} rounded-xl shadow-none`}>
        {roles.map((r) => (
          <button key={r.name} type="button" aria-pressed={r.name === cur?.name} onClick={() => { onRole(r.name); setOpen(true); }}
            className={`flex h-11 items-center gap-2.5 rounded-lg px-2.5 text-left ${r.name === cur?.name ? 'bg-desk-raise shadow-[inset_0_0_0_1.5px_var(--color-desk-signal)]' : ''}`}>
            <span className="flex-1 font-mono text-code">{r.name}</span>
            <span aria-hidden className="size-5.5 rounded-key shadow-[inset_0_0_0_1px_var(--color-desk-rule)]" style={{ background: r.light.css }} />
            <span aria-hidden className="size-5.5 rounded-key shadow-[inset_0_0_0_1px_var(--color-desk-rule)]" style={{ background: r.dark.css }} />
          </button>
        ))}
      </div>
      {open && cur && (
        <div role="dialog" aria-label={`color.${cur.name}`} className="fixed inset-x-0 bottom-0 z-40 flex flex-col gap-3 rounded-t-phone border-t border-desk-rule bg-desk-panel px-5 pt-2.5 pb-15 shadow-float" style={{ transform: `translateY(${Math.max(0, pullDown.drag)}px)` }}>
          <button type="button" {...pullDown.props} onClick={() => setOpen(false)} aria-label="Close" className="-mt-2.5 flex h-8 w-full items-center justify-center self-center"><span className="h-1.25 w-9 rounded-full bg-desk-wire" /></button>
          <span className="font-mono text-body font-medium">color.{cur.name}</span>
          <div className="flex flex-col gap-1.5"><span className="text-caption text-desk-muted">Reaches</span>
            <span className="leading-5">{reach.comps.length ? `${list(reach.comps)}, ` : ''}{reach.screens.length ? <>on {screenLinks}</> : 'on no screen yet'}</span>
          </div>
          {reach.pairs.length > 0 && (
            <div className="flex flex-col gap-1.5 border-t border-desk-rule pt-2.5">
              {reach.pairs.map((p) => <span key={p.label} className="flex justify-between"><span>{p.label}</span><span className={p.ok ? 'text-desk-ok' : 'text-desk-no'}>{p.wcag} to 1</span></span>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
