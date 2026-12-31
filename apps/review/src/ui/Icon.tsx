/** Inline UI icons, 1.5 stroke on a 20 grid, currentColor. */
const PATHS = {
  inbox: 'M3 11.5 5.2 4.6A1.5 1.5 0 0 1 6.6 3.5h6.8a1.5 1.5 0 0 1 1.4 1.1L17 11.5M3 11.5V15a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 17 15v-3.5M3 11.5h4l1 2h4l1-2h4',
  tokens: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM10 3v14M10 5.5h2.5M10 8.5h4M10 11.5h4M10 14.5h2.5',
  code: 'M7.5 6 3.5 10l4 4M12.5 6l4 4-4 4',
  icons: 'M3.5 3.5h5v5h-5zM11.5 6a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0ZM6 11.5l2.9 5H3.1zM11.5 11.5h5v5h-5z',
  components: 'M3 6.5 10 3l7 3.5-7 3.5zM3 10l7 3.5 7-3.5M3 13.5 10 17l7-3.5',
  flows: 'M3.5 5.5h4v4h-4zM12.5 10.5h4v4h-4zM7.5 7.5h2.5a2 2 0 0 1 2 2v3',
  repos: 'M6 3v10M6 13a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM14 7.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM14 7.5a6 6 0 0 1-6 6',
  start: 'M3.5 4.5h13v11h-13zM6.5 8.5 8.5 10l-2 1.5M10.5 12.5h3',
  screens: 'M6.5 2.5h7A1.5 1.5 0 0 1 15 4v12a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 5 16V4a1.5 1.5 0 0 1 1.5-1.5ZM8.5 15h3',
  sun: 'M10 13.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM10 2v1.5M10 16.5V18M2 10h1.5M16.5 10H18M4.3 4.3l1.1 1.1M14.6 14.6l1.1 1.1M4.3 15.7l1.1-1.1M14.6 5.4l1.1-1.1',
  moon: 'M16.5 12.2A7 7 0 0 1 7.8 3.5a7 7 0 1 0 8.7 8.7Z',
  system: 'M3 4.5h14v9H3zM7 16.5h6M10 13.5v3',
  back: 'M12.5 4.5 7 10l5.5 5.5',
  play: 'M6.5 4.5v11l9-5.5z',
  pause: 'M7 4.5v11M13 4.5v11',
  up: 'M5 12.5 10 7.5l5 5',
  down: 'M5 7.5 10 12.5l5-5',
  check: 'M4.5 10.5 8 14l7.5-8',
  x: 'M5.5 5.5l9 9M14.5 5.5l-9 9',
  plus: 'M10 4.5v11M4.5 10h11',
  more: 'M4.25 10a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0ZM9.25 10a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0ZM14.25 10a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Z',
  out: 'M8 3.5H5A1.5 1.5 0 0 0 3.5 5v10A1.5 1.5 0 0 0 5 16.5h3M12.5 13.5 16 10l-3.5-3.5M16 10H8',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, className = '' }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}>
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Bezdock lockup per bezdock.com guidelines: Split mark at wordmark height (the 16px drawing below 24px),
 *  gap of 0.25em, lowercase "bezdock" in Geist 600 with wordmark tracking, ink, no underline. */
export function BezdockLockup({ className = '' }: { className?: string }) {
  return (
    <a href="https://bezdock.com" aria-label="Bezdock" className={`inline-flex items-center gap-[0.25em] font-semibold leading-none tracking-[-0.045em] text-ink no-underline ${className}`}>
      <svg aria-hidden viewBox="0 0 16 16" className="size-[1.05em] shrink-0 fill-current">
        <path d="M5 1h6a4 4 0 0 1 4 4v5H1V5a4 4 0 0 1 4-4ZM1 11.5h14v.5a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3Z" />
      </svg>
      bezdock
    </a>
  );
}

/** DesignHub mark, "Flipped, settling": the bezdock mark upside down (dock slab on top, block below) with one wedge, the change an agent proposes, settling into the open corner. Always monochrome ink. */
export const MARK_BASE = 'M6 2h12a4 4 0 0 1 4 4v.5H2V6a4 4 0 0 1 4-4ZM2 8.5h9V22H8a6 6 0 0 1-6-6Z';
export const MARK_PIECE = 'M14.5 10h7.5L14.5 19.5Z';
export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" className="shrink-0 fill-ink">
      <path d={MARK_BASE} />
      <path d={MARK_PIECE} />
    </svg>
  );
}
