export function Kbd({ children }: { children: string }) {
  return <kbd className="rounded-sm border border-line px-1 font-mono text-code text-ink-muted">{children}</kbd>;
}
