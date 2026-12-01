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

/** The input line between two rules, as Claude Code draws it. */
export function Input({ text, caret, hint }: { text: string; caret?: boolean; hint?: string }) {
  return (
    <div>
      <div className="flex border-y border-line-strong py-1.5">
        <span className="w-[2ch] shrink-0">&gt;</span>
        <span className={wrap}>{text ? <>{text}{caret && <span className="dh-caret" />}</> : <>{caret && <span className="dh-caret" />}{hint && <span className="text-ink-faint">{hint}</span>}</>}</span>
      </div>
      <div className="flex justify-between gap-4 px-[2ch] pt-1 text-ink-faint"><span>? for shortcuts</span><span className="max-sm:hidden">Thinking off (tab to toggle)</span></div>
    </div>
  );
}

/** Claude's pixel mascot. */
function Mascot() {
  return (
    <svg aria-hidden viewBox="0 0 11 6" className="mx-auto h-7 fill-accent" shapeRendering="crispEdges">
      <path d="M1 0h9v4H1zM0 2h1v1H0zM10 2h1v1h-1zM2 4h1v2H2zM4 4h1v2H4zM6 4h1v2H6zM8 4h1v2H8z" />
      <path d="M3 1h1v1H3zM7 1h1v1H7z" className="fill-sunken" />
    </svg>
  );
}

/** `~/repo % claude`, then the session's welcome box. */
export function Welcome({ cwd, version = 'v2.1' }: { cwd: string; version?: string }) {
  return (
    <div className="grid gap-3">
      <div><span className="text-ink-muted">{cwd} %</span> claude</div>
      <fieldset className="min-w-0 rounded-panel border border-accent px-3 pt-1 pb-3">
        <legend className="ml-2 px-1 text-accent">Claude Code {version}</legend>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr] sm:gap-0">
          <div className="grid content-center justify-items-center gap-2 text-center sm:border-r sm:border-accent sm:pr-3">
            <span className="font-semibold">Welcome back!</span>
            <Mascot />
            <span className="text-ink-muted">Opus · Claude Max<br />{cwd}</span>
          </div>
          <div className="min-w-0 max-sm:hidden sm:pl-3">
            <div className="font-semibold text-accent">Tips for getting started</div>
            <div className="truncate">Run /init to create a CLAUDE.md file with instructions for Claude</div>
            <div className="my-2 h-px bg-line-strong" />
            <div className="font-semibold text-accent">Recent activity</div>
            <div className="text-ink-muted">No recent activity</div>
          </div>
        </div>
      </fieldset>
    </div>
  );
}
