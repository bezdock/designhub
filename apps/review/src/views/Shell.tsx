import { Icon, Mark } from '../ui/Icon';

export interface LoadStep { label: string; detail?: string; done: boolean }

/** A skeleton of the real inbox, with what is being read right now. */
export function LoadingInbox({ steps }: { steps?: LoadStep[] }) {
  return (
    <div className="flex flex-1 flex-col md:grid md:min-h-0 md:grid-cols-[22rem_1fr]" role="status" aria-label="Loading design folders">
      <aside className="bg-panel pb-6 md:border-r md:border-line" aria-hidden>
        <div className="flex items-end justify-between px-4 pt-6 pb-3">
          <span className="text-display text-ink">To review</span>
          <span className="dh-shimmer mb-2 h-3 w-12 rounded-sm" />
        </div>
        <div className="grid gap-1 px-2">
          {[72, 56, 64, 48, 60, 52].map((w, i) => (
            <div key={i} className={`flex items-center gap-3 rounded-panel px-2 py-2.5 ${i > 2 ? 'max-md:hidden' : ''}`} style={{ opacity: 1 - i * 0.13 }}>
              <span className="dh-shimmer size-10 shrink-0 rounded-control" />
              <span className="grid flex-1 gap-2">
                <span className="dh-shimmer h-3 rounded-sm" style={{ width: `${w}%` }} />
                <span className="dh-shimmer h-2.5 w-1/3 rounded-sm" />
              </span>
            </div>
          ))}
        </div>
      </aside>
      <div className="dh-canvas flex flex-1 flex-col items-center justify-center gap-8 px-4 py-6 md:p-8">
        <MarkMotion />
        {steps && steps.length > 0 && (
          <ol className="dh-late grid w-fit gap-2.5 font-mono text-code" aria-live="polite">
            {steps.map((s, i) => (
              <li key={i} className="dh-enter flex items-center gap-2.5">
                <span className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full ${s.done ? 'bg-approve text-on-approve' : 'border border-line-strong'}`}>
                  {s.done ? <Icon name="check" size={12} /> : <span className="dh-beat size-1.5 rounded-full bg-accent" />}
                </span>
                <span className={s.done ? 'text-ink-muted' : 'text-ink'}>{s.label}</span>
                {s.detail && <span className="ml-auto text-ink-faint">{s.detail}</span>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

/** Painted from index.html before the app's code arrives, so /?demo and signed-in visits never show a blank page. */
export function AppShell() {
  return (
    <div className="flex min-h-dvh min-w-0 flex-col md:h-dvh">
      <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-canvas/80 px-4 md:px-5">
        <span className="flex items-center gap-2 pr-2"><Mark /><span className="text-title-sm text-ink">DesignHub</span></span>
        <span className="dh-shimmer ml-4 hidden h-9 w-96 rounded-panel md:block" aria-hidden />
      </header>
      <LoadingInbox />
    </div>
  );
}

/** The DesignHub mark, animated: the proposed tile slides onto the approved one, settles, and slides back. */
function MarkMotion() {
  return (
    <svg aria-hidden width="56" height="56" viewBox="0 0 24 24" className="dh-mark overflow-visible">
      <rect x="2.5" y="2.5" width="13" height="13" rx="3.5" className="dh-mark-back fill-ink-faint" />
      <rect x="8.5" y="8.5" width="13" height="13" rx="3.5" className="dh-mark-front fill-accent stroke-canvas" strokeWidth="2" />
    </svg>
  );
}
