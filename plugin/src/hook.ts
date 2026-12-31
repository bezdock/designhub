// DesignHub hooks for Claude Code. Deterministic, no LLM calls, one line per violation.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildManifest, checkCode, checkComponentUsage, checkPaths, codeContext, designRev, formatViolation, hasErrors, isReactNative, isUiFile, loadDesign, manifestJson,
  loadWorkspace, recordedRev, recordRev, reviewItems, systemFor, type Violation,
} from '@designhub/format';
import { type Agent, fromClaude, type HookInput, merge, toClaude } from './agents.js';
import { DESIGNHUB_WRITE, drift, openComments, openQuestions, screenHeads } from './screens.js';


const MAX_STOP_ROUNDS = 3;
const MAX_LINES = 12;

const out = (o: unknown) => process.stdout.write(JSON.stringify(o));
const list = (vs: Violation[]) => {
  const lines = vs.slice(0, MAX_LINES).map(formatViolation);
  if (vs.length > MAX_LINES) lines.push(`…and ${vs.length - MAX_LINES} more (design_check for all)`);
  return lines.join('\n');
};
const rootOf = (i: HookInput) => resolve(process.env.CLAUDE_PROJECT_DIR || i.cwd || process.cwd());
const hasDesign = (root: string) => existsSync(join(root, 'design', 'manifest.json'));
/** Design systems in the project: folders relative to it ('' = the project root). designhub.json lists them in a monorepo. */
const systemDirs = (root: string): string[] => { try { return loadWorkspace(root).filter((d) => hasDesign(join(root, d))); } catch { return []; } };
/** The system root that holds a file (the longest listed folder containing it), or undefined. */
function systemRoot(root: string, file: string): string | undefined {
  const rel = relPath(root, file);
  if (rel.startsWith('..')) return undefined;
  const d = systemFor(systemDirs(root), rel);
  return d === undefined ? undefined : join(root, d);
}
const relPath = (root: string, p: string) => relative(root, resolve(root, p)).split(sep).join('/');
/** How to run the format CLI: the designhub npm CLI sets DESIGNHUB_CLI, the plugin runs its own cli.mjs. */
const cliCmd = () => process.env.DESIGNHUB_CLI ?? `node "${join(fileURLToPath(new URL('.', import.meta.url)), 'cli.mjs')}"`;

function sessionStart(i: HookInput): unknown {
  const project = rootOf(i);
  const dirs = systemDirs(project);
  if (!dirs.length) {
    return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `DesignHub: no design/ folder here. For UI work, use the designhub-bootstrap skill to propose one. CLI: ${cliCmd()}` } };
  }
  const parts = dirs.map((d) => systemContext(join(project, d), d));
  if (dirs.length > 1) parts.push(`Monorepo: each folder above has its own system. Pass system: "<folder>" to DesignHub tools; UI files follow the system of their folder.`);
  const native = dirs.filter((d) => isReactNative(loadDesign(join(project, d))));
  if (native.length < dirs.length) parts.push('Style UI with design tokens only (CSS var = -- + token name with dots as dashes).');
  if (native.length) parts.push(`${dirs.length > 1 ? `${native.join(', ')}: ` : ''}Style UI with design tokens only, imported from design/generated/tokens.ts (color[theme].x, space.x, type.x). Typed numbers and hex colors are blocked.`);
  parts.push('Change the system only via design_propose; humans approve.');
  return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: parts.join('\n') } };
}

function systemContext(root: string, dir: string): string {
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
  const comments = openComments(root);
  const questions = openQuestions(root);
  const screens = screenHeads(root);
  return [
    `DesignHub manifest (${dir ? `${dir}/` : ''}design/): ${manifestJson(m)}`,
    ...(rejected.length ? ['Rejected, fix per note:', ...rejected] : []),
    ...(comments.length ? [`Open comments to act on (then: designhub comments done <id> --fix <sha> "note"):`, ...comments.slice(0, 5).map((c) => `- ${c.id} ${c.on}: ${c.text.length > 120 ? `${c.text.slice(0, 119)}…` : c.text}`)] : []),
    ...(questions ? [`${questions} open questions for the human (designhub questions): wait for answers.`] : []),
    ...(screens.length ? ['Screens: designhub screens|screen|op|play|render --check. Code only from approved screens (designhub gen, drift).'] : []),
  ].join('\n');
}

function newText(i: HookInput): string {
  const t = i.tool_input ?? {};
  if (typeof t.content === 'string') return t.content;
  if (typeof t.new_string === 'string') return t.new_string;
  if (Array.isArray(t.edits)) return t.edits.map((e) => e.new_string ?? '').join('\n');
  return '';
}

function preEdit(i: HookInput): unknown {
  const file = i.tool_input?.file_path;
  const root = file && systemRoot(rootOf(i), file);
  if (!file || !root) return undefined;
  const rel = relPath(root, resolve(rootOf(i), file));
  if (rel.startsWith('design/')) {
    const reason = rel.startsWith('design/generated/')
      ? 'design/generated/ is build output. It is rebuilt by design_propose and the review app.'
      : 'design/ changes go through design_propose (validates, keeps review status, rebuilds the manifest). Use design_propose instead of editing files.';
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } };
  }
  // only a React Native system checks .ts files, so load the design for those before deciding
  if (!isUiFile(rel, true)) return undefined;
  const design = loadDesign(root);
  if (!isUiFile(rel, isReactNative(design))) return undefined;
  const screen = screenHeads(root).find((h) => h.impl === rel);
  if (screen && screen.status !== 'approved' && !existsSync(join(root, rel))) {
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `${rel} builds screen ${screen.id}, which is ${screen.status}. Code is built from approved screens: get the screen approved in DesignHub Review first, then run designhub gen ${screen.id}.` } };
  }
  const text = newText(i);
  const vs = [...checkCode(rel, text, codeContext(design)), ...checkComponentUsage(rel, text, design)].map((v) => ({ ...v, path: `${v.path} (new text)` }));
  if (!vs.length) return undefined;
  if (hasErrors(vs)) {
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `Use design tokens, not raw values:\n${list(vs)}` } };
  }
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: `DesignHub warnings:\n${list(vs)}` } };
}

interface ImpeccableFinding { file?: string; path?: string; line?: number; rule?: string; id?: string; ruleId?: string; message?: string; description?: string }

/** Run impeccable's detector if the project has it installed. Never downloads anything. */
function impeccable(root: string, rel: string): string[] {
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

function postEdit(i: HookInput): unknown {
  const file = i.tool_input?.file_path;
  const root = file && systemRoot(rootOf(i), file);
  if (!file || !root) return undefined;
  const rel = relPath(root, resolve(rootOf(i), file));
  if (rel.startsWith('..') || rel.startsWith('design/') || !isUiFile(rel)) return undefined;
  const findings = impeccable(root, rel);
  if (!findings.length) return undefined;
  return { decision: 'block', reason: `impeccable found generic-UI patterns in ${rel}. Fix them using design tokens:\n${findings.join('\n')}` };
}

function changedFiles(root: string): string[] | undefined {
  try {
    const git = (...a: string[]) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const tracked = git('diff', '--name-only', '--relative', 'HEAD');
    const untracked = git('ls-files', '--others', '--exclude-standard');
    return [...new Set(`${tracked}\n${untracked}`.split('\n').filter(Boolean))].filter((p) => existsSync(join(root, p)));
  } catch {
    return undefined;
  }
}

/** Violations in what changed under one system root; paths are shown relative to the project. */
function changedViolations(project: string, dir: string, others: string[]): Violation[] {
  const root = join(project, dir);
  // a nested system owns its own files
  const nested = others.filter((o) => o !== dir && (dir === '' || o.startsWith(`${dir}/`))).map((o) => `${dir ? o.slice(dir.length + 1) : o}/`);
  const changed = (changedFiles(root) ?? []).filter((p) => !nested.some((n) => p.startsWith(n)));
  if (!changed.length) return [];
  const ui = changed.filter((p) => !p.startsWith('design/') && isUiFile(p, true));
  const designTouched = changed.some((p) => p.startsWith('design/'));
  const vs = [...(ui.length ? checkPaths(root, ui) : []), ...(designTouched ? checkPaths(root, undefined, { drift: true }) : [])];
  return dir ? vs.map((v) => ({ ...v, path: `${dir}/${v.path}` })) : vs;
}

function stop(i: HookInput): unknown {
  const project = rootOf(i);
  const dirs = systemDirs(project);
  if (!dirs.length) return undefined;
  const vs = dirs.flatMap((d) => changedViolations(project, d, dirs));
  const errors = vs.filter((v) => v.severity === 'error');
  // code for screens must match them
  const drifted: string[] = [];
  for (const d of dirs) {
    const root = join(project, d);
    const changed = changedFiles(root) ?? [];
    const ids = screenHeads(root).filter((h) => h.status === 'approved' && changed.includes(h.impl)).map((h) => h.id);
    drifted.push(...drift(root, ids).map((l) => (d ? `${d}/${l}` : l)));
  }
  for (const l of drifted) errors.push({ path: l.split(' ')[0] ?? '', rule: 'drift', severity: 'error', msg: l.split(' ').slice(1).join(' ') } as Violation);
  const comments = dirs.reduce((n, d) => n + openComments(join(project, d)).length, 0);
  const counter = join(tmpdir(), `designhub-stop-${(i.session_id ?? 'x').replace(/[^\w-]/g, '')}`);
  if (!errors.length) {
    try { writeFileSync(counter, '0'); } catch { /* ignore */ }
    return comments ? { systemMessage: `DesignHub: ${comments} review comments are still open (designhub comments).` } : undefined;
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

function preBash(i: HookInput): unknown {
  const root = rootOf(i);
  const cmd = i.tool_input?.command;
  if (!cmd || !hasDesign(root)) return undefined;
  const why = shellWritesDesign(cmd);
  if (!why) return undefined;
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `This command ${why}. design/ changes go through design_propose, which validates them and keeps review status. Reading design/ from the shell is fine.` } };
}

/** After any shell command: if design/ changed and DesignHub did not make the change, stop and say so. */
function postBash(i: HookInput): unknown {
  const project = rootOf(i);
  const cmd = i.tool_input?.command ?? '';
  const moved = DESIGNHUB_WRITE.test(cmd) || segments(cmd).some((seg) => { const [b = '', sub = ''] = seg.split(/\s+/); return b.split('/').pop() === 'git' && GIT_MOVES.has(sub); });
  const hit: string[] = [];
  for (const d of systemDirs(project)) {
    const root = join(project, d);
    const rev = designRev(loadDesign(root));
    const known = recordedRev(root);
    if (!known || moved) { recordRev(root, rev); continue; }
    if (rev === known) continue;
    recordRev(root, rev);
    hit.push(`${d ? `${d}/` : ''}design/`);
  }
  if (!hit.length) return undefined;
  return { decision: 'block', reason: `${hit.join(', ')} changed outside design_propose (by this shell command). Undo it with \`git checkout -- ${hit.join(' ')}\` and make the change with design_propose, so it is validated and goes to review.` };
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
  // --agent=codex|gemini: translate the other agent's input and output (see agents.ts)
  const agent = (argv.find((a) => a.startsWith('--agent='))?.slice(8) ?? 'claude') as Agent;
  try {
    const res = fromClaude(agent, merge(toClaude(agent, input).map(handler)));
    if (res) out(res);
  } catch (e) {
    // a broken hook must never block the user's session
    process.stderr.write(`designhub hook ${argv[0]} failed: ${(e as Error).message}\n`);
  }
}

if (process.argv[1] && /hook\.(mjs|ts|js)$/.test(process.argv[1])) await main();
