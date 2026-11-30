export function Kbd({ children }: { children: string }) {
  return <kbd className="font-mono text-code rounded-sm border border-line px-1 text-ink-muted">{children}</kbd>;
}
