// DesignHub hooks for Claude Code. Deterministic, no LLM calls, one line per violation.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildManifest, checkCode, checkComponentUsage, checkPaths, codeContext, designRev, formatViolation, hasErrors, loadDesign, manifestJson,
  recordedRev, recordRev, reviewItems, UI_FILE_RE, type Violation,
} from '@designhub/format';

interface HookInput {
  session_id?: string;
  cwd?: string;
  tool_name?: string;
  tool_input?: { file_path?: string; content?: string; new_string?: string; edits?: { new_string?: string }[]; command?: string };
  stop_hook_active?: boolean;
}

export const MAX_STOP_ROUNDS = 3;
const MAX_LINES = 12;

const out = (o: unknown) => process.stdout.write(JSON.stringify(o));
const list = (vs: Violation[]) => {
  const lines = vs.slice(0, MAX_LINES).map(formatViolation);
  if (vs.length > MAX_LINES) lines.push(`…and ${vs.length - MAX_LINES} more (design_check for all)`);
  return lines.join('\n');
};
const rootOf = (i: HookInput) => resolve(process.env.CLAUDE_PROJECT_DIR ?? i.cwd ?? process.cwd());
const hasDesign = (root: string) => existsSync(join(root, 'design', 'manifest.json'));
const relPath = (root: string, p: string) => relative(root, resolve(root, p)).split(sep).join('/');
const cliPath = () => join(fileURLToPath(new URL('.', import.meta.url)), 'cli.mjs');

export function sessionStart(i: HookInput): unknown {
  const root = rootOf(i);
  if (!hasDesign(root)) {
    return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `DesignHub: no design/ folder here. For UI work, use the designhub-bootstrap skill to propose one. CLI: node "${cliPath()}"` } };
  }
  const design = loadDesign(root);
  const m = buildManifest(design);
  recordRev(root, designRev(design));
  const rejected = reviewItems(design)
    .filter((it) => it.status === 'draft' && it.note)
    .slice(0, 5)
    .map((it) => {
      const body = (design.reviews.get(it.note!) ?? '').replace(/^---[\s\S]*?---\s*/, '').trim().split('\n')[0] ?? '';
      return `- ${it.kind} ${it.name}: ${body.length > 120 ? `${body.slice(0, 119)}…` : body}`;
    });
  const ctx = [
    `DesignHub manifest (design/): ${manifestJson(m)}`,
    'Style UI with design tokens only (CSS var = -- + token name with dots as dashes). Change the system only via design_propose; humans approve.',
    ...(rejected.length ? ['Rejected, fix per note:', ...rejected] : []),
  ].join('\n');
  return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: ctx } };
}

function newText(i: HookInput): string {
  const t = i.tool_input ?? {};
  if (typeof t.content === 'string') return t.content;
  if (typeof t.new_string === 'string') return t.new_string;
  if (Array.isArray(t.edits)) return t.edits.map((e) => e.new_string ?? '').join('\n');
  return '';
}

export function preEdit(i: HookInput): unknown {
  const root = rootOf(i);
  const file = i.tool_input?.file_path;
  if (!file || !hasDesign(root)) return undefined;
  const rel = relPath(root, file);
  if (rel.startsWith('..')) return undefined;
  if (rel.startsWith('design/')) {
    const reason = rel.startsWith('design/generated/')
      ? 'design/generated/ is build output. It is rebuilt by design_propose and the review app.'
      : 'design/ changes go through design_propose (validates, keeps review status, rebuilds the manifest). Use design_propose instead of editing files.';
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } };
  }
  if (!UI_FILE_RE.test(rel)) return undefined;
  const design = loadDesign(root);
  const text = newText(i);
  const vs = [...checkCode(rel, text, codeContext(design)), ...checkComponentUsage(rel, text, design)].map((v) => ({ ...v, path: `${v.path} (new text)` }));
  if (!vs.length) return undefined;
  if (hasErrors(vs)) {
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `Use design tokens, not raw values:\n${list(vs)}` } };
  }
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', additionalContext: `DesignHub warnings:\n${list(vs)}` } };
}

interface ImpeccableFinding { file?: string; path?: string; line?: number; rule?: string; id?: string; ruleId?: string; message?: string; description?: string }

/** Run impeccable's detector if the project has it installed. Never downloads anything. */
export function impeccable(root: string, rel: string): string[] {
  const bin = join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'impeccable.cmd' : 'impeccable');
  if (!existsSync(bin)) return [];
  const r = spawnSync(bin, ['detect', '--json', rel], { cwd: root, encoding: 'utf8', timeout: 8000 });
  if (r.status !== 2 || !r.stdout) return [];
  try {
    const parsed = JSON.parse(r.stdout) as ImpeccableFinding[] | { findings?: ImpeccableFinding[] };
    const findings = Array.isArray(parsed) ? parsed : (parsed.findings ?? []);
    return findings.slice(0, MAX_LINES).map((f) => `${f.file ?? f.path ?? rel}${f.line ? `:${f.line}` : ''} ${f.rule ?? f.ruleId ?? f.id ?? 'impeccable'}: ${f.message ?? f.description ?? ''}`.trim());
  } catch {
    return [];
  }
}

export function postEdit(i: HookInput): unknown {
  const root = rootOf(i);
  const file = i.tool_input?.file_path;
  if (!file || !hasDesign(root)) return undefined;
  const rel = relPath(root, file);
  if (rel.startsWith('..') || rel.startsWith('design/') || !UI_FILE_RE.test(rel)) return undefined;
  const findings = impeccable(root, rel);
  if (!findings.length) return undefined;
  return { decision: 'block', reason: `impeccable found generic-UI patterns in ${rel}. Fix them using design tokens:\n${findings.join('\n')}` };
}

function changedFiles(root: string): string[] | undefined {
  try {
    const git = (...a: string[]) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const tracked = git('diff', '--name-only', 'HEAD');
    const untracked = git('ls-files', '--others', '--exclude-standard');
    return [...new Set(`${tracked}\n${untracked}`.split('\n').filter(Boolean))].filter((p) => existsSync(join(root, p)));
  } catch {
    return undefined;
  }
}

export function stop(i: HookInput): unknown {
  const root = rootOf(i);
  if (!hasDesign(root)) return undefined;
  const changed = changedFiles(root);
  if (!changed?.length) return undefined;
  const ui = changed.filter((p) => !p.startsWith('design/') && UI_FILE_RE.test(p));
  const designTouched = changed.some((p) => p.startsWith('design/'));
  const vs = [...(ui.length ? checkPaths(root, ui) : []), ...(designTouched ? checkPaths(root, undefined, { drift: true }) : [])];
  const errors = vs.filter((v) => v.severity === 'error');
  const counter = join(tmpdir(), `designhub-stop-${(i.session_id ?? 'x').replace(/[^\w-]/g, '')}`);
  if (!errors.length) {
    try { writeFileSync(counter, '0'); } catch { /* ignore */ }
    return undefined;
  }
  let rounds = 0;
  try { rounds = Number(readFileSync(counter, 'utf8')) || 0; } catch { /* first round */ }
  if (rounds >= MAX_STOP_ROUNDS) {
    try { writeFileSync(counter, '0'); } catch { /* ignore */ }
    return { systemMessage: `DesignHub: ${errors.length} design violations remain after ${MAX_STOP_ROUNDS} rounds. Run design_check to see them.` };
  }
  try { writeFileSync(counter, String(rounds + 1)); } catch { /* ignore */ }
  return { decision: 'block', reason: `Fix these design violations before finishing (round ${rounds + 1}/${MAX_STOP_ROUNDS}):\n${list(errors)}` };
}

/* ---------- shell commands ---------- */

const DESIGN_PATH = /(?:^|[\s'"=:(/])(?:\.\/)?design\//;
/** Commands that only read. A shell command touching design/ must be made of these (git: only these subcommands). */
const READ_ONLY = new Set(['cat', 'head', 'tail', 'less', 'more', 'ls', 'tree', 'grep', 'egrep', 'rg', 'wc', 'diff', 'jq', 'stat', 'file', 'du', 'echo', 'printf', 'sort', 'uniq', 'cut', 'awk', 'true', 'cd', 'pwd', 'test', '[']);
const GIT_OK = new Set(['add', 'commit', 'diff', 'log', 'status', 'show', 'blame', 'push', 'fetch', 'ls-files', 'ls-tree', 'rev-parse', 'grep', 'branch']);
/** git subcommands that move the whole tree; design/ changing after them is expected. */
const GIT_MOVES = new Set(['checkout', 'switch', 'pull', 'merge', 'rebase', 'reset', 'stash', 'cherry-pick', 'revert', 'am', 'worktree']);

const segments = (cmd: string) => cmd.split(/&&|\|\||;|\||\n/).map((x) => x.trim().replace(/^(?:sudo|env\s+\S+=\S+|\S+=\S+)\s+/, '')).filter(Boolean);

/** Why a shell command may change design/ outside design_propose, or undefined when it only reads. */
export function shellWritesDesign(cmd: string): string | undefined {
  if (!DESIGN_PATH.test(cmd)) return undefined;
  if (/>{1,2}\s*['"]?(?:\.\/)?design\//.test(cmd) || /\btee\b[^|;&]*design\//.test(cmd)) return 'redirects output into design/';
  for (const seg of segments(cmd)) {
    if (!DESIGN_PATH.test(seg)) continue;
    const [bin = '', sub = ''] = seg.split(/\s+/);
    const name = bin.split('/').pop()!;
    if (name === 'git') { if (!GIT_OK.has(sub)) return `runs git ${sub} on design/`; continue; }
    if (name === 'find' && !/-delete|-exec|-ok/.test(seg)) continue;
    if (name === 'sed' && !/\s-i|--in-place/.test(seg)) continue;
    if ((name === 'node' || name === 'npx') && /cli\.m?js\s+(check|extract)\b|designhub-format\s+check/.test(seg)) continue;
    if (!READ_ONLY.has(name)) return `runs ${name} on design/`;
  }
  return undefined;
}

export function preBash(i: HookInput): unknown {
  const root = rootOf(i);
  const cmd = i.tool_input?.command;
  if (!cmd || !hasDesign(root)) return undefined;
  const why = shellWritesDesign(cmd);
  if (!why) return undefined;
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `This command ${why}. design/ changes go through design_propose, which validates them and keeps review status. Reading design/ from the shell is fine.` } };
}

/** After any shell command: if design/ changed and DesignHub did not make the change, stop and say so. */
export function postBash(i: HookInput): unknown {
  const root = rootOf(i);
  const cmd = i.tool_input?.command ?? '';
  if (!hasDesign(root)) return undefined;
  const rev = designRev(loadDesign(root));
  const known = recordedRev(root);
  const moved = segments(cmd).some((seg) => { const [b = '', sub = ''] = seg.split(/\s+/); return b.split('/').pop() === 'git' && GIT_MOVES.has(sub); });
  if (!known || moved) { recordRev(root, rev); return undefined; }
  if (rev === known) return undefined;
  recordRev(root, rev);
  return { decision: 'block', reason: 'design/ changed outside design_propose (by this shell command). Undo it with `git checkout -- design/` and make the change with design_propose, so it is validated and goes to review.' };
}

const HANDLERS: Record<string, (i: HookInput) => unknown> = { 'session-start': sessionStart, 'pre-edit': preEdit, 'post-edit': postEdit, 'pre-bash': preBash, 'post-bash': postBash, stop };

export async function main(argv = process.argv.slice(2)) {
  const handler = HANDLERS[argv[0] ?? ''];
  if (!handler) {
    process.stderr.write(`designhub hook: unknown event ${argv[0]}\n`);
    return;
  }
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let input: HookInput = {};
  try { input = raw ? (JSON.parse(raw) as HookInput) : {}; } catch { /* empty input */ }
  try {
    const res = handler(input);
    if (res) out(res);
  } catch (e) {
    // a broken hook must never block the user's session
    process.stderr.write(`designhub hook ${argv[0]} failed: ${(e as Error).message}\n`);
  }
}

if (process.argv[1] && /hook\.(mjs|ts|js)$/.test(process.argv[1])) await main();
