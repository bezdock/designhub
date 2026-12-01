import type { ReactNode } from 'react';

/**
 * Claude Code's terminal UI, drawn with system tokens: ● tool calls, ⎿ results, collapsed output,
 * the permission prompt, the spinner and the input box. Lines wrap with a hanging indent so they read on phones.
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

/** One line of an edit's diff, with its line number. */
export function Diff({ n, add, children }: { n: number; add?: boolean; children: ReactNode }) {
  return (
    <div className={`flex rounded-sm ${add ? 'bg-approve/15' : 'bg-reject/15'}`}>
      <span className="w-[3ch] shrink-0 pr-1 text-right text-ink-faint">{n}</span>
      <span className="w-[2ch] shrink-0 text-center">{add ? '+' : '-'}</span>
      <span className={wrap}>{children}</span>
    </div>
  );
}

/** The permission prompt Claude Code shows before a tool runs. */
export function Ask({ call, detail, options }: { call: string; detail?: string; options: string[] }) {
  return (
    <div className="rounded-panel border border-line-strong px-3 py-2">
      <div className="font-semibold">Tool use</div>
      <div className="mt-2 pl-[2ch]">{call}</div>
      {detail && <div className="pl-[2ch] text-ink-muted">{detail}</div>}
      <div className="mt-2">Do you want to proceed?</div>
      {options.map((o, i) => (
        <div key={o} className={`flex ${i === 0 ? 'text-ink' : 'text-ink-muted'}`}><span className="w-[2ch] shrink-0">{i === 0 ? '❯' : ''}</span><span className={wrap}>{i + 1}. {o}</span></div>
      ))}
    </div>
  );
}

const SPIN = ['·', '✢', '✳', '✶', '✻', '✽'];
/** "✻ Thinking… (4s · esc to interrupt)" */
export function Spinner({ ms, verb = 'Thinking' }: { ms: number; verb?: string }) {
  return (
    <div className="flex text-accent">
      <span className="w-[2ch] shrink-0">{SPIN[Math.floor(ms / 120) % SPIN.length]}</span>
      <span className={wrap}>{verb}… <span className="text-ink-faint">({Math.max(1, Math.round(ms / 1000))}s · esc to interrupt)</span></span>
    </div>
  );
}

/** The input box, with what you are typing. */
export function Input({ text, caret }: { text: string; caret?: boolean }) {
  return (
    <div>
      <div className="flex rounded-panel border border-line-strong px-2 py-1.5"><span className="w-[2ch] shrink-0">&gt;</span><span className={wrap}>{text}{caret && <span className="dh-caret" />}</span></div>
      <div className="px-2 pt-1 text-ink-faint">? for shortcuts</div>
    </div>
  );
}

/** The welcome box at the top of a session. */
export function Welcome({ cwd }: { cwd: string }) {
  return (
    <div className="w-fit max-w-full rounded-panel border border-accent px-3 py-2">
      <div><span className="text-accent">✻</span> Welcome to Claude Code!</div>
      <div className="mt-1 pl-[2ch] text-ink-faint max-sm:hidden">/help for help, /status for your current setup</div>
      <div className="mt-1 pl-[2ch] text-ink-faint">cwd: {cwd}</div>
    </div>
  );
}
