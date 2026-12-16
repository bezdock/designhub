import type { ReactNode } from 'react';

/**
 * Claude Code's terminal UI, drawn with system tokens: ● tool calls, ⎿ results, collapsed output,
 * Lines wrap with a hanging indent so they read on phones.
 * ● (U+25CF) instead of ⏺, which iOS draws as an emoji.
 */

type Tone = 'ok' | 'err' | 'run' | 'say';
const DOT: Record<Tone, string> = { ok: 'text-status-approved', err: 'text-reject', run: 'text-ink-faint dh-blink', say: 'text-ink' };

const wrap = 'min-w-0 flex-1 [overflow-wrap:anywhere]';

export function Screen({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`grid content-start gap-3 font-mono text-code leading-relaxed text-ink ${className}`}>{children}</div>;
}

/** A tool call: `● Name(args)` with its results under it. MCP tools read `server - tool (MCP)(args)`. */
export function Tool({ name, args, tone = 'ok', children }: { name: string; args?: string; tone?: Tone; children?: ReactNode }) {
  return (
    <div>
      <div className="flex"><span className={`w-[2ch] shrink-0 ${DOT[tone]}`}>●</span><span className={wrap}><span className="font-semibold">{name}</span>{args !== undefined && <span className="text-ink-muted">({args})</span>}</span></div>
      {children}
    </div>
  );
}

/** A tool result. `more` collapses the rest, as Claude Code does. */
export function Out({ children, more, className = 'text-ink-muted' }: { children: ReactNode; more?: number; className?: string }) {
  return (
    <div className="flex pl-[2ch]">
      <span className="w-[3ch] shrink-0 text-ink-faint">⎿</span>
      <div className={`${wrap} ${className}`}>
        {children}
        {more ? <div className="text-ink-faint">… +{more} lines <span className="max-sm:hidden">(ctrl+o to expand)</span></div> : null}
      </div>
    </div>
  );
}

/** Claude's own words. */
export function Say({ children }: { children: ReactNode }) {
  return <div className="flex"><span className={`w-[2ch] shrink-0 ${DOT.say}`}>●</span><span className={`${wrap} font-sans text-body-sm`}>{children}</span></div>;
}

/** A message you sent, as it sits in the transcript. */
export function User({ children }: { children: ReactNode }) {
  return <div className="flex text-ink-muted"><span className="w-[2ch] shrink-0">&gt;</span><span className={wrap}>{children}</span></div>;
}
