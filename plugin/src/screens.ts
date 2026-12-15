// Screens, comments and questions for the hooks. The Rust binary does the real parsing; this reads only what a
// hook needs to decide quickly (which code file belongs to which screen, and its status).
import { spawnSync } from 'node:child_process';
import { NATIVE_MISSING, nativeBin, type Violation } from '@designhub/format';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type ScreenHead = { id: string; status: string; impl: string };

const pascal = (s: string) => s.split(/[^a-zA-Z0-9]+/).filter(Boolean).map((p) => p[0]!.toUpperCase() + p.slice(1)).join('');

/** Screen id, status and code path (impl=, else the path `designhub gen` writes). */
export function screenHeads(root: string): ScreenHead[] {
  const dir = join(root, 'design', 'screens');
  if (!existsSync(dir)) return [];
  const out: ScreenHead[] = [];
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.screen')).sort()) {
    const src = readFileSync(join(dir, f), 'utf8');
    const head = /^screen\s+(\S+)(.*)$/m.exec(src);
    if (!head) continue;
    const impl = /\bimpl=(?:"([^"]+)"|(\S+))/.exec(head[2] ?? '');
    const status = /^[ \t]+status[ \t]+(draft|in_review|approved|deprecated)\b/m.exec(src)?.[1] ?? 'draft';
    out.push({ id: head[1]!, status, impl: impl?.[1] ?? impl?.[2] ?? `src/screens/${pascal(head[1]!)}.tsx` });
  }
  return out;
}

export type OpenComment = { id: string; on: string; text: string };

export function openComments(root: string): OpenComment[] {
  const dir = join(root, 'design', 'comments');
  if (!existsSync(dir)) return [];
  const out: OpenComment[] = [];
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
    const src = readFileSync(join(dir, f), 'utf8');
    if (!/^status:[ \t]*open[ \t]*$/m.test(src)) continue;
    const on = /^on:[ \t]*(.+)$/m.exec(src)?.[1]?.trim() ?? '';
    const text = src.replace(/^---[\s\S]*?---\s*/, '').trim().split('\n')[0] ?? '';
    out.push({ id: f.replace(/\.md$/, ''), on, text });
  }
  return out;
}

export function openQuestions(root: string): number {
  const dir = join(root, 'design', 'questions');
  if (!existsSync(dir)) return 0;
  return readdirSync(dir).filter((f) => f.endsWith('.md') && /^status:[ \t]*open[ \t]*$/m.test(readFileSync(join(dir, f), 'utf8'))).length;
}

/** Drift findings (errors only) for the given screens, or [] when the binary is not installed. */
export function drift(root: string, ids: string[]): string[] {
  const bin = nativeBin(root);
  if (!bin || !ids.length) return [];
  const r = spawnSync(bin, ['--root', root, 'drift', ...ids], { encoding: 'utf8', timeout: 5000 });
  if (r.status !== 1) return [];
  return r.stdout.split('\n').filter((l) => l && !l.startsWith('warn ') && !l.startsWith('drift:'));
}

/** Shell commands that change design/ through DesignHub itself (validated, review status kept). */
export const DESIGNHUB_WRITE = /(?:^|[\s;&|(])(?:npx\s+(?:-y\s+)?@bezdock\/designhub(?:@\S+)?|designhub|designhub-native)\s+(?:--root\s+\S+\s+)?(?:op|new|put|ask|comments\s+(?:done|add)|brand\s+(?:add|pull))\b/;

type Finding = { file: string; line?: number; rule: string; msg: string; warn: boolean };

/** Screen, pattern, interaction and comment checks plus drift of approved screens, for CI. */
export function screenViolations(root: string): Violation[] {
  if (!existsSync(join(root, 'design', 'screens'))) return [];
  const bin = nativeBin(root);
  if (!bin) return [{ path: 'design/screens', rule: 'screens-unchecked', severity: 'warn', msg: NATIVE_MISSING }];
  const run = (args: string[]): Finding[] => {
    const r = spawnSync(bin, ['--root', root, ...args, '--json'], { encoding: 'utf8', timeout: 60_000, maxBuffer: 32 * 1024 * 1024 });
    const line = (r.stdout ?? '').split('\n').find((l) => l.startsWith('['));
    try { return line ? (JSON.parse(line) as Finding[]) : []; } catch { return []; }
  };
  const vs: Violation[] = run(['check']).map((f) => ({ path: f.file, line: f.line, rule: f.rule, severity: f.warn ? 'warn' : 'error', msg: f.msg }));
  const approved = screenHeads(root).filter((h) => h.status === 'approved').map((h) => h.id);
  if (approved.length) {
    for (const f of run(['drift', ...approved]) as (Finding & { screen?: string })[]) {
      vs.push({ path: f.file, rule: `drift-${f.rule}`, severity: f.warn ? 'warn' : 'error', msg: `${f.screen ? `${f.screen}: ` : ''}${f.msg}` });
    }
  }
  return vs;
}
