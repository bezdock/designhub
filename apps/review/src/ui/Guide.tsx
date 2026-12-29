import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import { usePageDark } from '../lib/theme';
import { card, mono, Seg } from './Desk';

export type Theme = 'light' | 'dark';

/** The theme the previews show: the app's own until you pick one. */
export function usePreview() {
  const dark = usePageDark();
  const [picked, pick] = useState<Theme>();
  return [picked ?? (dark ? 'dark' : 'light'), pick] as const;
}
export interface GuideSection { id: string; n: string; name: string; count: number; tone: 'ok' | 'signal' | 'muted' }

/**
 * A style guide you scroll: a numbered rail that follows the page, a title, then sections.
 * Global styles and Brand both read this way, as on the canvas.
 */
export function Guide({ title, where, lead, sections, preview, onPreview, phone, top, children }: {
  title: string; where: string; lead: string; sections: GuideSection[]; preview: Theme; onPreview: (t: Theme) => void; phone: boolean; top: ReactNode; children: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState('colour');
  const lock = useRef(0);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const spy = () => {
      if (Date.now() < lock.current) return;
      const secs = [...el.querySelectorAll<HTMLElement>('[data-sec]')];
      const cur = secs.filter((s) => s.offsetTop - 140 <= el.scrollTop).at(-1) ?? secs[0];
      if (cur) setOn(cur.dataset.sec!);
    };
    el.addEventListener('scroll', spy, { passive: true });
    return () => el.removeEventListener('scroll', spy);
  }, []);
  const jump = (id: string) => {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-sec="${id}"]`);
    if (!el || !scroller.current) return;
    setOn(id);
    lock.current = Date.now() + 900;
    scroller.current.scrollTo({ top: el.offsetTop - (phone ? 120 : 88), behavior: 'smooth' });
  };
  return (
    <div className="dh-desk relative h-dvh overflow-hidden bg-desk-bg text-body-sm text-desk-ink">
      <div className={`absolute inset-x-0 top-0 z-30 ${phone ? 'p-3' : 'py-3.5 pr-4 pl-12'}`}>{top}</div>
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-20 h-24 bg-linear-to-b from-desk-bg via-desk-bg/85 to-transparent" />
      <div ref={scroller} className={`absolute inset-0 overflow-y-auto ${phone ? 'pt-16' : ''}`}>
        {phone && (
          <nav aria-label="Sections" className="sticky top-0 z-20 flex gap-1.5 overflow-x-auto bg-desk-bg/90 px-3 pt-3 pb-2 backdrop-blur-md">
            {sections.map((s) => <button key={s.id} type="button" onClick={() => jump(s.id)} aria-current={on === s.id || undefined} className={`shrink-0 rounded-full border px-3 py-1.5 ${on === s.id ? 'border-desk-signal bg-desk-raise' : 'border-desk-rule bg-desk-panel text-desk-muted'}`}>{s.name}</button>)}
          </nav>
        )}
        <div className={`mx-auto flex max-w-[1280px] gap-10 ${phone ? 'px-3 pt-4' : 'px-12 pt-22'} pb-24`}>
          {!phone && (
            <aside className="sticky top-22 h-fit w-[236px] shrink-0">
              <nav aria-label="Sections" className={`flex flex-col gap-0.5 p-2 ${card.replace('rounded-row', 'rounded-xl')}`}>
                <div className="px-2.5 pt-2 pb-3 font-semibold">{title}</div>
                {sections.map((s) => (
                  <button key={s.id} type="button" onClick={() => jump(s.id)} aria-current={on === s.id || undefined}
                    className={`relative flex items-center gap-3 rounded-tab px-2.5 py-2.5 text-left ${on === s.id ? 'bg-desk-raise' : 'hover:bg-desk-raise'}`}>
                    {on === s.id && <span aria-hidden className="absolute inset-y-2 left-0 w-0.75 rounded-full bg-desk-signal" />}
                    <span className={`text-code ${on === s.id ? 'text-desk-signal-text' : 'text-desk-muted'} ${mono}`}>{s.n}</span>
                    <span className="flex-1 font-medium">{s.name}</span>
                    <span className={`text-desk-muted ${mono}`}>{s.count}</span>
                    <span aria-hidden className={`size-1.5 rounded-full ${{ ok: 'bg-desk-ok', signal: 'bg-desk-signal', muted: 'bg-desk-wire' }[s.tone]}`} />
                  </button>
                ))}
                <div className="mx-2.5 mt-2 flex flex-col gap-2 border-t border-desk-rule pt-3 pb-1.5">
                  <span className="text-caption text-desk-muted">Show the styles in</span>
                  <Seg label="Preview theme" size="lg" items={[{ id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }]} value={preview} onChange={onPreview} />
                  <span className="text-caption text-desk-muted">Changes the styles only. The app around them keeps its own theme.</span>
                </div>
              </nav>
            </aside>
          )}
          <main className="flex min-w-0 flex-1 flex-col gap-16">
            <header className="flex flex-col gap-2">
              <span className={`text-desk-muted ${mono}`}>{where}</span>
              <h1 className="m-0 text-brand">{title}</h1>
              <p className="m-0 max-w-[560px] text-body text-desk-muted">{lead}</p>
              {phone && <Seg label="Preview theme" items={[{ id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }]} value={preview} onChange={onPreview} className="mt-2 w-fit" />}
            </header>
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

/** One section: where it comes from, its status, Plain words or File, and Approve or Ask for changes when something in it waits. */
export function GuideBlock<I extends { id: string }>({ id, title, lead, preview, where, paths, files, status, items, queued, can, onApprove, onAsk, phone, children }: {
  id: string; title: string; lead: string; preview: Theme; where: string; paths: string[]; files: Record<string, string>; status?: { tone: 'ok' | 'signal' | 'muted'; text: string } | undefined;
  items: I[]; queued: Set<string>; can: boolean; onApprove: (items: I[]) => void; onAsk: (item: I) => void; phone: boolean; children: ReactNode;
}) {
  const [mode, setMode] = useState<'words' | 'file'>('words');
  const open = items.filter((i) => !queued.has(i.id));
  return (
    <section data-sec={id} aria-labelledby={`sec-${id}`} className="flex scroll-mt-24 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2.5 md:flex-nowrap">
        <span className={`min-w-0 truncate text-desk-muted ${mono}`} title={where}>{where}</span>
        {status && <span className={`shrink-0 rounded-full px-2 py-0.5 text-caption ${{ ok: 'bg-desk-ok/14 text-desk-ok', signal: 'bg-desk-signal/14 text-desk-signal-text', muted: 'bg-desk-raise text-desk-muted' }[status.tone]}`}>{items.length && !open.length ? 'Approved, waiting to submit' : status.text}</span>}
        <div className="flex-1" />
        <Seg label={`${title} as`} items={[{ id: 'words', label: phone ? 'Words' : 'Plain words' }, { id: 'file', label: 'File' }]} value={mode} onChange={setMode} />
        {items.length > 0 && <>
        <button type="button" disabled={!can || !open.length} onClick={() => onApprove(open)} className="flex h-9 shrink-0 items-center gap-1.5 rounded-button border border-desk-rule px-3 font-medium text-desk-ok disabled:opacity-45">Approve<span className="sr-only"> {title}</span></button>
        <button type="button" disabled={!can || !open[0]} onClick={() => open[0] && onAsk(open[0])} className="flex h-9 shrink-0 items-center gap-1.5 rounded-button border border-desk-rule px-3 font-medium text-desk-signal-text disabled:opacity-45">Ask for changes<span className="sr-only"> on {title}</span></button>
        </>}
      </div>
      <h2 id={`sec-${id}`} className="m-0 text-display font-semibold">{title}</h2>
      <p className="m-0 -mt-2 max-w-[600px] text-desk-muted">{lead}</p>
      {/* the preview theme is set on the card itself, so everything drawn in it follows the switch; a file is not a preview */}
      <div data-theme={mode === 'words' ? preview : undefined} className={`dh-rise rounded-2xl border border-desk-rule bg-desk-panel text-desk-ink ${phone ? 'p-4' : 'p-7'}`}>
        {mode === 'words' ? children : <FileView paths={paths} files={files} />}
      </div>
    </section>
  );
}

function FileView({ paths, files }: { paths: string[]; files: Record<string, string> }) {
  return (
    <div className="flex max-h-[640px] flex-col overflow-auto">
      {paths.map((p) => (
        <Fragment key={p}>
          <div className={`sticky top-0 border-b border-desk-rule bg-desk-panel py-2 ${mono}`}>{p}</div>
          <div className="py-2">{(files[p] ?? '').replace(/\n$/, '').split('\n').map((l, i) => (
            <div key={i} className="flex h-5.5 min-w-max items-center"><span className={`w-9 shrink-0 pr-2.5 text-right text-desk-muted ${mono}`}>{i + 1}</span><span className={`whitespace-pre ${mono}`}>{l}</span></div>
          ))}</div>
        </Fragment>
      ))}
    </div>
  );
}
