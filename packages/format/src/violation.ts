export interface Violation {
  /** repo-relative path */
  path: string;
  line?: number;
  rule: string;
  severity: 'error' | 'warn';
  msg: string;
  fix?: string;
}

/** One line per violation: `file:line rule msg -> fix`. Cheap for agents to read. */
export function formatViolation(v: Violation): string {
  const loc = v.line ? `${v.path}:${v.line}` : v.path;
  const sev = v.severity === 'warn' ? ' (warn)' : '';
  return `${loc} ${v.rule}${sev}: ${v.msg}${v.fix ? ` -> ${v.fix}` : ''}`;
}

export const hasErrors = (vs: Violation[]) => vs.some((v) => v.severity === 'error');

export const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;
