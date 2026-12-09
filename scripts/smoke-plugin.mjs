// Fresh-install smoke test for a release: extracts plugin/ and check/ from a git ref (as Claude Code and Actions
// would fetch them), then runs the hooks, the MCP server and the CI checker against a fresh copy of the fixture.
// Usage: node scripts/smoke-plugin.mjs [ref]   (default HEAD)
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '..');
const ref = process.argv[2] ?? 'HEAD';
const fail = (msg) => { console.error(`smoke: ${msg}`); process.exit(1); };
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

// 1. What an install gets: only files committed at the ref.
const install = mkdtempSync(join(tmpdir(), 'designhub-install-'));
execFileSync('sh', ['-c', `git archive ${JSON.stringify(ref)} plugin check | tar -x -C ${JSON.stringify(install)}`], { cwd: repo });
const plugin = join(install, 'plugin');
for (const f of [...JSON.stringify(JSON.parse(readFileSync(join(plugin, 'hooks/hooks.json'), 'utf8'))).matchAll(/dist\/[\w-]+\.mjs/g)].map((m) => m[0]).concat('dist/mcp.mjs', 'dist/ci.mjs', 'dist/setup.mjs')) {
  if (!existsSync(join(plugin, f))) fail(`${f} is missing at ${ref}: plugin/dist was not committed`);
}

// 2. A fresh project that uses DesignHub.
const proj = mkdtempSync(join(tmpdir(), 'designhub-project-'));
cpSync(join(repo, 'fixtures/sample'), proj, { recursive: true });
git(proj, 'init', '-q', '-b', 'main');
git(proj, '-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '-A');
git(proj, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');

const hook = (event, input) => {
  const r = spawnSync(process.execPath, [join(plugin, 'dist/hook.mjs'), event], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: proj, CLAUDE_PLUGIN_ROOT: plugin } });
  if (r.status !== 0 || r.stderr) fail(`hook ${event}: ${r.stderr}`);
  return r.stdout ? JSON.parse(r.stdout) : undefined;
};
const start = hook('session-start', { session_id: 'smoke', cwd: proj });
if (!start?.hookSpecificOutput?.additionalContext?.includes('DesignHub manifest')) fail('session-start did not inject the manifest');
const pre = hook('pre-edit', { cwd: proj, tool_name: 'Write', tool_input: { file_path: join(proj, 'src/x.css'), content: '.a { color: #ff0000; }' } });
if (pre?.hookSpecificOutput?.permissionDecision !== 'deny') fail('pre-edit did not block a raw colour');

// 3. MCP server answers over stdio.
const mcp = spawnSync(process.execPath, [join(plugin, 'dist/mcp.mjs')], {
  cwd: proj, encoding: 'utf8', timeout: 15000, env: { ...process.env, CLAUDE_PROJECT_DIR: proj },
  input: [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '0' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'design_manifest', arguments: {} } },
  ].map((m) => JSON.stringify(m)).join('\n') + '\n',
});
if (!/"id":2/.test(mcp.stdout) || !/rev/.test(mcp.stdout)) fail(`MCP server did not answer design_manifest: ${mcp.stderr}`);

// 4. The CI action's entry point.
const ci = spawnSync(process.execPath, [join(install, 'check', '..', 'plugin', 'dist', 'ci.mjs'), '--root', proj], { encoding: 'utf8' });
if (ci.status !== 0) fail(`ci.mjs failed on the fixture:\n${ci.stdout}${ci.stderr}`);
console.log(`smoke: ${ref} installs and runs (hooks, MCP, CI)`);
