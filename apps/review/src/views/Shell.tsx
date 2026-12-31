import { bar, card, SpaceTabs, ThemeToggle } from '../ui/Desk';
import { Icon, Mark, MARK_BASE, MARK_PIECE } from '../ui/Icon';

export interface LoadStep { label: string; detail?: string; done: boolean }

/**
 * The app before it has anything to show: the header and background every page shares, with what is being read right now.
 * `board` adds the paper and side list of Screens and Components. Also painted from index.html before the app's code
 * arrives, when the page is not known yet, so it only ever gains parts.
 */
export function LoadingApp({ steps, board = false }: { steps?: LoadStep[]; board?: boolean }) {
  return (
    <div className="dh-desk relative h-dvh overflow-hidden bg-desk-bg text-body-sm text-desk-ink" role="status" aria-label="Loading design folders">
      {board && <BoardFrame />}
      <div aria-hidden inert className="absolute inset-x-3 top-3 flex items-center gap-2 md:top-3.5 md:right-4 md:left-12 md:gap-2.5">
        <span className="flex items-center gap-2.5 px-3.5 py-2.5 md:rounded-lg md:border md:border-desk-rule md:bg-desk-panel"><Mark size={20} /><span className="dh-shimmer h-3 w-24 rounded-sm md:w-36" /></span>
        <span className={`flex h-11 w-28 items-center px-3 md:hidden ${bar}`}><span className="dh-shimmer h-3 w-full rounded-sm" /></span>
        <div className="flex-1 max-md:hidden" />
        <div className="absolute left-1/2 -translate-x-1/2 max-xl:static max-xl:translate-x-0 max-md:hidden"><SpaceTabs onChange={() => undefined} /></div>
        <div className="flex-1 max-xl:hidden" />
        <span className={`flex h-11.5 w-51 items-center px-3 max-md:hidden ${bar}`}><span className="dh-shimmer h-3 w-full rounded-sm" /></span>
        <span className="md:hidden"><ThemeToggle big /></span><span className="max-md:hidden"><ThemeToggle /></span>
      </div>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-8 px-4 py-16">
        <MarkMotion />
        {steps && steps.length > 0 && (
          <ol className={`dh-late grid gap-2.5 px-4 py-3.5 font-mono text-code ${card}`} aria-live="polite">
            {steps.map((s, i) => (
              <li key={i} className="dh-enter flex items-center gap-2.5">
                <span className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full ${s.done ? 'bg-approve text-on-approve' : 'border border-desk-wire'}`}>
                  {s.done ? <Icon name="check" size={12} /> : <span className="dh-beat size-1.5 rounded-full bg-desk-signal" />}
                </span>
                <span className={s.done ? 'text-desk-muted' : 'text-desk-ink'}>{s.label}</span>
                {s.detail && <span className="ml-auto text-desk-muted">{s.detail}</span>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

/** The board's paper, margin and side list, where the board puts them. */
function BoardFrame() {
  return (
    <div aria-hidden>
      <div className="dh-paper absolute inset-0 bg-size-[100%_80px,100%_16px]" />
      <div className="absolute inset-y-0 left-0 w-9.5 border-r border-desk-rule max-md:hidden" />
      <div className={`absolute top-31 bottom-24 left-12 w-[218px] overflow-hidden max-lg:hidden ${card.replace('rounded-row', 'rounded-xl')}`}>
        <div className="flex h-11 items-center pr-4 pl-4"><span className="dh-shimmer h-2.5 w-20 rounded-sm" /></div>
        {[72, 56, 64, 48, 60, 52].map((w, i) => (
          <div key={i} className="grid gap-2 px-4.5 py-2.5" style={{ opacity: 1 - i * 0.13 }}>
            <span className="dh-shimmer h-3 rounded-sm" style={{ width: `${w}%` }} />
            <span className="dh-shimmer h-2.5 w-1/3 rounded-sm" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** The DesignHub mark, animated: the proposed tile slides onto the approved one, settles, and slides back. */
function MarkMotion() {
  return (
    <svg aria-hidden width="56" height="56" viewBox="0 0 24 24" className="dh-mark overflow-visible">
      <path d={MARK_BASE} className="fill-ink" />
      <path d={MARK_PIECE} className="dh-mark-piece fill-ink" />
    </svg>
  );
}
