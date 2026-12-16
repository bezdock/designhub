/** A key hint. `onInk` is for keys inside a filled ink button. */
export function Kbd({ children, onInk }: { children: string; onInk?: boolean }) {
  return <kbd className={`inline-flex h-5.5 min-w-5.5 items-center justify-center rounded-key border px-1.5 font-mono text-kbd ${onInk ? 'border-current font-semibold opacity-55' : 'border-line bg-raised text-ink shadow-[0_1px_0_var(--color-line)]'}`}>{children}</kbd>;
}
