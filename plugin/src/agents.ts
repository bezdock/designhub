// Adapters so the same hooks run under other coding agents. Claude Code is the native format; Codex CLI uses nearly the
// same one (its file edits arrive as apply_patch); Gemini CLI names tools and decisions differently.
export type Agent = 'claude' | 'codex' | 'gemini';

export interface HookInput {
  session_id?: string;
  cwd?: string;
  tool_name?: string;
  tool_input?: { file_path?: string; content?: string; new_string?: string; edits?: { new_string?: string }[]; command?: string };
  stop_hook_active?: boolean;
}

export interface PatchFile { path: string; added: string; deleted: boolean }

/** Files an apply_patch envelope touches, with the lines it adds. */
export function parsePatch(patch: string): PatchFile[] {
  const out: PatchFile[] = [];
  let cur: PatchFile | undefined;
  for (const l of patch.split('\n')) {
    const m = /^\*\*\* (Add|Update|Delete) File: (.+)$/.exec(l) ?? /^\*\*\* (Move) to: (.+)$/.exec(l);
    if (m) {
      cur = { path: m[2]!.trim(), added: '', deleted: m[1] === 'Delete' };
      out.push(cur);
      continue;
    }
    if (cur && l.startsWith('+') && !l.startsWith('+++')) cur.added += `${l.slice(1)}\n`;
  }
  return out;
}

/** The edits one tool call makes, as Claude Code-shaped inputs (one per file); a shell command stays one input. */
export function toClaude(agent: Agent, i: HookInput & { tool_input?: Record<string, unknown> }): HookInput[] {
  const t = (i.tool_input ?? {}) as Record<string, unknown>;
  const base = { ...(i.session_id ? { session_id: i.session_id } : {}), ...(i.cwd ? { cwd: i.cwd } : {}) };
  if (agent === 'codex' && i.tool_name === 'apply_patch' && typeof t.command === 'string') {
    return parsePatch(t.command).map((f) => ({ ...base, tool_name: 'Write', tool_input: { file_path: f.path, content: f.added } }));
  }
  if (agent === 'gemini') {
    if (i.tool_name === 'run_shell_command') return [{ ...base, tool_name: 'Bash', tool_input: { command: String(t.command ?? '') } }];
    if (i.tool_name === 'write_file') return [{ ...base, tool_name: 'Write', tool_input: { file_path: String(t.file_path ?? ''), content: String(t.content ?? '') } }];
    if (i.tool_name === 'replace') return [{ ...base, tool_name: 'Edit', tool_input: { file_path: String(t.file_path ?? ''), new_string: String(t.new_string ?? '') } }];
  }
  return [i as HookInput];
}

type Out = { hookSpecificOutput?: { hookEventName?: string; permissionDecision?: string; permissionDecisionReason?: string; additionalContext?: string }; decision?: string; reason?: string; systemMessage?: string };

/** Merge per-file results: any deny wins, warnings are joined. */
export function merge(outs: unknown[]): unknown {
  const xs = outs.filter(Boolean) as Out[];
  const deny = xs.filter((o) => o.hookSpecificOutput?.permissionDecision === 'deny');
  if (deny.length) return { hookSpecificOutput: { ...deny[0]!.hookSpecificOutput, permissionDecisionReason: deny.map((o) => o.hookSpecificOutput!.permissionDecisionReason).join('\n') } };
  const block = xs.filter((o) => o.decision === 'block');
  if (block.length) return { decision: 'block', reason: block.map((o) => o.reason).join('\n') };
  return xs[0];
}

/** Claude Code-shaped output in the agent's own format. */
export function fromClaude(agent: Agent, o: unknown): unknown {
  if (!o || agent !== 'gemini') return o;
  const x = o as Out;
  const h = x.hookSpecificOutput;
  if (h?.permissionDecision === 'deny') return { decision: 'deny', reason: h.permissionDecisionReason };
  if (x.decision === 'block') return { decision: 'deny', reason: x.reason };
  if (h?.additionalContext && h.hookEventName === 'SessionStart') return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: h.additionalContext } };
  if (x.systemMessage) return { systemMessage: x.systemMessage };
  return undefined;
}
