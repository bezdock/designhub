import type { Design, ReviewItem } from '@designhub/format/core';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { core, type CheckLine, type ScreenInfo } from '../lib/core';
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
