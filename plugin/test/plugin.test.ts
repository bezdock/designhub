import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';
import { readDesignFiles } from '@designhub/format';
import { addedIgnores, APPROVAL_TRAILER, brandChange, changedUiFiles, COMMENT_MARK, commentBody, pendingChanges, runCi, statusGuard, upsertComment, withUsage } from '../src/ci';
import { shellWritesDesign } from '../src/hook';
import { parsePatch } from '../src/agents';
import { setup } from '../src/setup';

const PLUGIN = resolve(import.meta.dirname, '..');
const REPO = resolve(PLUGIN, '..');
const FIXTURE = join(REPO, 'fixtures/sample');
const HOOK = join(PLUGIN, 'dist/hook.mjs');

function repoCopy(): string {
  const dir = mkdtempSync(join(tmpdir(), 'designhub-plugin-'));
  cpSync(FIXTURE, dir, { recursive: true });
  const g = (...a: string[]) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
  g('init', '-q', '-b', 'main');
  g('-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '-A');
  g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
  return dir;
}
const hook = (event: string, input: object, root: string) => {
  const r = spawnSync(process.execPath, [HOOK, event], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  expect(r.stderr).toBe('');
  return r.stdout ? JSON.parse(r.stdout) : undefined;
};

describe('plugin package', () => {
  it('has a marketplace on the release tag, manifest, MCP config and hooks pointing at built bundles', () => {
    const market = JSON.parse(readFileSync(join(REPO, '.claude-plugin/marketplace.json'), 'utf8'));
    expect(market.plugins[0]).toMatchObject({ name: 'designhub', source: { source: 'git-subdir', url: 'bezdock/designhub', path: 'plugin', ref: 'v1' } });
    expect(JSON.parse(readFileSync(join(PLUGIN, '.claude-plugin/plugin.json'), 'utf8')).name).toBe('designhub');
    const hooks = readFileSync(join(PLUGIN, 'hooks/hooks.json'), 'utf8');
    for (const m of hooks.matchAll(/dist\/(\w+\.mjs)/g)) expect(existsSync(join(PLUGIN, 'dist', m[1]!))).toBe(true);
    expect(JSON.parse(readFileSync(join(PLUGIN, '.mcp.json'), 'utf8')).mcpServers.designhub.args[0]).toBe('${CLAUDE_PLUGIN_ROOT}/dist/mcp.mjs');
    for (const s of ['designhub', 'designhub-bootstrap', 'designhub-discovery', 'designhub-expert']) {
      const md = readFileSync(join(PLUGIN, `skills/${s}/SKILL.md`), 'utf8');
      expect(md).toMatch(new RegExp(`^---\\nname: ${s}\\ndescription: .+\\n---\\n`));
      expect(md.split('\n').length).toBeLessThan(150);
    }
  });

  it('release workflow publishes dist/ on the tag the marketplace reads', () => {
    const wf = readFileSync(join(REPO, '.github/workflows/release.yml'), 'utf8');
    expect(wf).toContain('git add -f plugin/dist');
    expect(wf).toContain('scripts/smoke-plugin.mjs');
    expect(readFileSync(join(REPO, 'check/action.yml'), 'utf8')).toContain('plugin/dist/ci.mjs');
  });
});

describe('hooks (bundled)', () => {
  const root = repoCopy();

  it('session-start injects the manifest and rejected notes', () => {
    const ctx = hook('session-start', {}, root).hookSpecificOutput.additionalContext as string;
    expect(ctx).toMatch(/^DesignHub manifest \(design\/\): \{"v":1,"gen":1,"name":"Ledgerline"/);
    expect(ctx).toContain('- component card: Card needs a border in dark mode');
    expect(ctx).toContain('- c-0001 ledger#balance: "You are owed" alone is vague.');
    expect(ctx).toContain('1 open questions for the human');
    // manifest and rules stay small; open comments add the reviewer's own words (360: the sample manifest grew with screens and in-review layout tokens)
    expect((ctx.length - ctx.split('\n').filter((l) => l.startsWith('- c-')).join('').length) / 3).toBeLessThan(360);
  });

  it('session-start points to bootstrap when there is no design/', () => {
    const empty = mkdtempSync(join(tmpdir(), 'designhub-none-'));
    expect(hook('session-start', {}, empty).hookSpecificOutput.additionalContext).toMatch(/designhub-bootstrap/);
  });

  it('pre-edit blocks hand edits to design/ and hardcoded values, warns on in-review tokens', () => {
    const deny = (o: { hookSpecificOutput: { permissionDecision: string; permissionDecisionReason?: string } }) => o.hookSpecificOutput;
    expect(deny(hook('pre-edit', { tool_input: { file_path: join(root, 'design/tokens/color.tokens.json'), content: '{}' } }, root)).permissionDecision).toBe('deny');
    expect(deny(hook('pre-edit', { tool_input: { file_path: 'design/generated/tokens.css', content: '' } }, root)).permissionDecisionReason).toMatch(/build output/);
    const hard = deny(hook('pre-edit', { tool_input: { file_path: 'src/x.tsx', content: 'const s = { color: "#0b121a", fontSize: "18px" };' } }, root));
    expect(hard.permissionDecision).toBe('deny');
    expect(hard.permissionDecisionReason).toContain('hardcoded-color: #0b121a -> var(--color-text-default)');
    const warn = hook('pre-edit', { tool_input: { file_path: 'src/x.css', new_string: '.a { transition-duration: var(--motion-duration-fast); }' } }, root).hookSpecificOutput;
    // Warnings add context but never decide: 'allow' would skip the user's own permission prompt for the edit.
    expect(warn.permissionDecision).toBeUndefined();
    expect(warn.additionalContext).toContain('motion.duration.fast is in review');
    expect(hook('pre-edit', { tool_input: { file_path: 'src/x.css', new_string: '.a { color: var(--color-text-default); }' } }, root)).toBeUndefined();
    expect(hook('pre-edit', { tool_input: { file_path: 'README.md', content: '#fff' } }, root)).toBeUndefined();
  });

  it('post-edit relays impeccable findings only when it is installed locally', () => {
    expect(hook('post-edit', { tool_input: { file_path: 'src/components/Button.tsx' } }, root)).toBeUndefined();
    const bin = join(root, 'node_modules/.bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'impeccable'), `#!/bin/sh\necho '[{"file":"src/components/Button.tsx","line":3,"rule":"gradient-text","message":"Gradient text on heading"}]'\nexit 2\n`);
    chmodSync(join(bin, 'impeccable'), 0o755);
    const r = hook('post-edit', { tool_input: { file_path: 'src/components/Button.tsx' } }, root);
    expect(r.decision).toBe('block');
    expect(r.reason).toContain('src/components/Button.tsx:3 gradient-text: Gradient text on heading');
  });

  it('stop blocks on new violations for at most 3 rounds', () => {
    const r2 = repoCopy();
    // nothing to fix: open review comments are a note, never a block
    expect(hook('stop', { session_id: 's1' }, r2)).toEqual({ systemMessage: 'DesignHub: 1 review comments are still open (designhub comments).' });
    writeFileSync(join(r2, 'src/New.tsx'), 'export const N = () => <p style={{ color: "#123456" }} />;\n');
    const sid = `s${Date.now()}`;
    for (let i = 1; i <= 3; i++) {
      const r = hook('stop', { session_id: sid }, r2);
      expect(r.decision).toBe('block');
      expect(r.reason).toContain(`round ${i}/3`);
      expect(r.reason).toContain('src/New.tsx:1 hardcoded-color');
    }
    expect(hook('stop', { session_id: sid }, r2).systemMessage).toMatch(/remain after 3 rounds/);
  });
});

describe('hooks and screens', () => {
  const NATIVE = join(REPO, 'target/debug/designhub-native');
  const withNative = (event: string, input: object, root: string) => {
    const r = spawnSync(process.execPath, [HOOK, event], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root, DESIGNHUB_NATIVE: NATIVE } });
    expect(r.stderr).toBe('');
    return r.stdout ? JSON.parse(r.stdout) : undefined;
  };

  it('pre-edit refuses to start code for a screen that is not approved', () => {
    const root = repoCopy();
    const r = hook('pre-edit', { tool_input: { file_path: join(root, 'src/screens/Settings.tsx'), content: 'export {}' } }, root).hookSpecificOutput;
    expect(r.permissionDecision).toBe('deny');
    expect(r.permissionDecisionReason).toContain('builds screen settings, which is draft');
    expect(hook('pre-edit', { tool_input: { file_path: join(root, 'src/Other.tsx'), content: 'export {}' } }, root)).toBeUndefined();
  });

  it('post-bash accepts design/ changes made by designhub commands', () => {
    const root = repoCopy();
    hook('session-start', {}, root);
    execFileSync(NATIVE, ['--root', root, 'op', 'ledger', 'set #balance pad=space.8']);
    expect(hook('post-bash', { tool_input: { command: 'designhub op ledger "set #balance pad=space.8"' } }, root)).toBeUndefined();
    execFileSync(NATIVE, ['--root', root, 'op', 'ledger', 'set #balance pad=space.6']);
    expect(hook('post-bash', { tool_input: { command: 'echo hi' } }, root).decision).toBe('block');
  });

  it('stop blocks when code for an approved screen drifts from it', () => {
    const root = repoCopy();
    const f = join(root, 'design/screens/ledger.screen');
    writeFileSync(f, readFileSync(f, 'utf8').replace('status in_review by=agent', 'status approved by=akhiakl'));
    execFileSync(NATIVE, ['--root', root, 'gen', 'ledger']);
    const g = (...a: string[]) => execFileSync('git', a, { cwd: root, stdio: 'ignore' });
    g('-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '-A');
    g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'gen');
    const code = join(root, 'src/screens/Ledger.tsx');
    writeFileSync(code, readFileSync(code, 'utf8').replace('data-dh="ledger#page/balance"', 'data-dh="ledger#page/total"'));
    const r = withNative('stop', { session_id: `d${Date.now()}` }, root);
    expect(r.decision).toBe('block');
    expect(r.reason).toContain('#page/balance (stack) is in the screen but not in the code');
  });
});

describe('hooks in a monorepo', () => {
  function mono(): string {
    const dir = mkdtempSync(join(tmpdir(), 'designhub-mono-'));
    cpSync(FIXTURE, join(dir, 'apps/web'), { recursive: true });
    cpSync(FIXTURE, join(dir, 'apps/admin'), { recursive: true });
    writeFileSync(join(dir, 'designhub.json'), JSON.stringify({ systems: ['apps/web', 'apps/admin'] }));
    const g = (...a: string[]) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
    g('init', '-q', '-b', 'main');
    g('-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '-A');
    g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
    return dir;
  }

  it('injects every system and checks files against their own system', () => {
    const root = mono();
    const ctx = hook('session-start', {}, root).hookSpecificOutput.additionalContext as string;
    expect(ctx).toContain('DesignHub manifest (apps/web/design/)');
    expect(ctx).toContain('DesignHub manifest (apps/admin/design/)');
    expect(ctx).toContain('system: "<folder>"');
    expect(hook('pre-edit', { tool_input: { file_path: 'apps/admin/design/brand.md', content: 'x' } }, root).hookSpecificOutput.permissionDecision).toBe('deny');
    const hard = hook('pre-edit', { tool_input: { file_path: 'apps/web/src/x.tsx', content: 'const s = { color: "#0b121a" };' } }, root).hookSpecificOutput;
    expect(hard.permissionDecisionReason).toContain('src/x.tsx (new text):1 hardcoded-color');
    expect(hook('pre-edit', { tool_input: { file_path: 'tools/x.tsx', content: 'const s = { color: "#0b121a" };' } }, root)).toBeUndefined();
  });

  it('stop and the shell guard cover every system', () => {
    const root = mono();
    hook('session-start', {}, root);
    writeFileSync(join(root, 'apps/admin/src/New.tsx'), 'export const N = () => <p style={{ color: "#123456" }} />;\n');
    expect(hook('stop', { session_id: `m${Date.now()}` }, root).reason).toContain('apps/admin/src/New.tsx:1 hardcoded-color');
    writeFileSync(join(root, 'apps/web/design/brand.md'), 'changed\n');
    expect(hook('post-bash', { tool_input: { command: 'node script.js' } }, root).reason).toContain('apps/web/design/ changed outside design_propose');
  });
});

describe('ci status guard', () => {
  const base = readDesignFiles(FIXTURE);
  const edit = (path: string, f: (o: Record<string, any>) => void) => {
    const o = JSON.parse(base[path]!);
    f(o);
    return { ...base, [path]: `${JSON.stringify(o, null, 2)}\n` };
  };
  const BTN = 'design/components/button.contract.json';
  const INPUT = 'design/components/input.contract.json';

  it('passes an unchanged tree', () => expect(statusGuard(base, base, () => '')).toEqual([]));
  it('fails approved content edited without review', () => {
    const head = edit(BTN, (o) => { o.rules.push('new rule'); });
    expect(statusGuard(base, head, () => '').map((v) => v.rule)).toEqual(['status-approved-edited']);
  });
  it('fails an approval made outside the review app, passes one with the trailer', () => {
    const head = edit(INPUT, (o) => { o.$extensions.designhub = { status: 'approved', by: 'akhiakl' }; });
    expect(statusGuard(base, head, () => 'manual edit').map((v) => v.rule)).toEqual(['status-unreviewed-approval']);
    expect(statusGuard(base, head, () => `design: approve component input\n\n${APPROVAL_TRAILER('akhiakl')}.`)).toEqual([]);
  });
  it('fails agent approvals, including per-token ones', () => {
    const head = edit('design/tokens/color.tokens.json', (o) => { o.color.clay['600'].$extensions.designhub = { status: 'approved', by: 'agent' }; });
    expect(statusGuard(base, head, () => '').map((v) => v.rule)).toEqual(['status-agent-approved']);
  });
  it('runs end to end against git history', () => {
    const root = repoCopy();
    expect(runCi(root, 'HEAD').filter((v) => v.severity === 'error')).toEqual([]);
    const p = join(root, BTN);
    const o = JSON.parse(readFileSync(p, 'utf8'));
    o.rules.push('sneaky');
    writeFileSync(p, `${JSON.stringify(o, null, 2)}\n`);
    expect(runCi(root, 'HEAD').map((v) => v.rule)).toContain('status-approved-edited');
  });
});

describe('bundled MCP server', () => {
  it('starts over stdio and serves the 10 tools', async () => {
    const client = new Client({ name: 't', version: '0' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(PLUGIN, 'dist/mcp.mjs')], env: { ...process.env, DESIGNHUB_ROOT: FIXTURE } as Record<string, string> }));
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(10);
    const r = await client.callTool({ name: 'design_manifest', arguments: {} });
    expect((r.content as { text: string }[])[0]!.text).toContain('"name":"Ledgerline"');
    await client.close();
  });
});

describe('shell guard', () => {
  it('lets the shell read design/ but not write it', () => {
    for (const ok of ['cat design/manifest.json', 'grep -r color design/tokens | head', 'git add design/ && git commit -m x', 'ls src', 'sed -n 1,5p design/brand.md', 'find design -name "*.svg"', 'node /p/dist/cli.mjs check .']) expect(shellWritesDesign(ok), ok).toBeUndefined();
    for (const bad of ['echo x > design/brand.md', "sed -i 's/a/b/' design/tokens/color.tokens.json", 'node -e "require(\'fs\').writeFileSync(\'design/x\', 1)"', 'rm -rf design/icons', 'cat x | tee design/brand.md', 'git checkout -- design/', 'cp a.json ./design/components/a.contract.json', 'python3 fix.py design/tokens']) expect(shellWritesDesign(bad), bad).toBeDefined();
  });
  it('pre-bash denies, post-bash catches a change it could not see coming, and git moves re-baseline', () => {
    const root = repoCopy();
    hook('session-start', { session_id: 'b', cwd: root }, root);
    expect(hook('pre-bash', { cwd: root, tool_name: 'Bash', tool_input: { command: 'echo hi >> design/brand.md' } }, root).hookSpecificOutput.permissionDecision).toBe('deny');
    expect(hook('post-bash', { cwd: root, tool_input: { command: 'ls' } }, root)).toBeUndefined();
    // a script that writes design/ without naming it
    writeFileSync(join(root, 'design/brand.md'), `${readFileSync(join(root, 'design/brand.md'), 'utf8')}\nextra\n`);
    expect(hook('post-bash', { cwd: root, tool_input: { command: 'node scripts/fix.js' } }, root)).toMatchObject({ decision: 'block' });
    writeFileSync(join(root, 'design/brand.md'), `${readFileSync(join(root, 'design/brand.md'), 'utf8')}more\n`);
    expect(hook('post-bash', { cwd: root, tool_input: { command: 'git stash pop' } }, root)).toBeUndefined();
  });
});

describe('ci brand summary', () => {
  it('says when a PR starts inheriting or updates the brand', () => {
    const base = readDesignFiles(join(REPO, 'fixtures/sample'));
    const brand = { 'design/brand/tokens/color.tokens.json': `${JSON.stringify({ $extensions: { designhub: { status: 'approved', by: 'ana' } }, color: { $type: 'color', ink: { $value: { colorSpace: 'oklch', components: [0.2, 0, 0] } } } })}\n` };
    const lock = (sha: string) => JSON.stringify({ repo: 'acme/brand', ref: 'main', sha, path: 'design', hash: 'x' });
    const added = { ...base, ...brand, 'design/brand.lock.json': lock('a'.repeat(40)) };
    expect(brandChange(base, base)).toBeUndefined();
    expect(brandChange(base, added)).toBe('Inherits the brand acme/brand@aaaaaaa (1 tokens).');
    const moved = { ...added, 'design/brand.lock.json': lock('b'.repeat(40)), 'design/brand/tokens/color.tokens.json': brand['design/brand/tokens/color.tokens.json'].replace('0.2', '0.3') };
    expect(brandChange(added, moved)).toBe('Brand acme/brand updated aaaaaaa to bbbbbbb: 1 token changed.');
  });
});

describe('ci on pull requests', () => {
  const commit = (root: string, msg: string) => {
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '-A'], { cwd: root });
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', msg], { cwd: root });
  };
  it('checks the UI files a PR changes and reports new raw-value overrides', () => {
    const root = repoCopy();
    mkdirSync(join(root, 'src/new'), { recursive: true });
    writeFileSync(join(root, 'src/new/A.css'), '.a { color: #ff0000; }\n.b { color: #00ff00; } /* designhub-ignore: brand partner logo color */\n');
    commit(root, 'ui');
    expect(changedUiFiles(root, 'HEAD~1')).toEqual(['src/new/A.css']);
    expect(addedIgnores(root, 'HEAD~1')).toEqual([{ path: 'src/new/A.css', line: 2, reason: 'brand partner logo color', text: expect.stringContaining('designhub-ignore') }]);
    const rules = runCi(root, 'HEAD~1').map((v) => `${v.path}:${v.line} ${v.rule}`);
    expect(rules).toContain('src/new/A.css:1 hardcoded-color');
    expect(rules).toContain('src/new/A.css:2 ignore-added');
    expect(rules).not.toContain('src/new/A.css:2 hardcoded-color');
  });
  it('writes one sticky PR comment with pending items and a deep link', async () => {
    const base = readDesignFiles(FIXTURE);
    const o = JSON.parse(base['design/components/button.contract.json']!);
    o.rules.push('new'); o.$extensions.designhub = { status: 'in_review', by: 'agent' };
    const head = { ...base, 'design/components/button.contract.json': JSON.stringify(o) };
    const pending = withUsage(FIXTURE, pendingChanges(base, head));
    expect(pending.map((i) => i.name)).toEqual(['button']);
    expect(pending[0]!.usedIn).toBeGreaterThan(0);
    const body = commentBody({ repo: 'o/r', pr: 3, reviewUrl: 'https://designhub.bezdock.com', pending, vs: [], ignores: [{ path: 'a.css', line: 2, reason: 'why', text: '' }] });
    expect(body.startsWith(COMMENT_MARK)).toBe(true);
    expect(body).toContain('https://designhub.bezdock.com/app?repo=o%2Fr&pr=3');
    expect(body).toContain('`a.css:2` why');
    expect(body).toMatch(/\| component \| `button` \| to review \| \d+ files? \|/);
    const calls: string[] = [];
    const f = (async (url: string, init: RequestInit = {}) => {
      calls.push(`${init.method ?? 'GET'} ${url}`);
      return url.endsWith('per_page=100') ? Response.json([{ id: 9, body: `${COMMENT_MARK}\nold` }]) : Response.json({});
    }) as typeof fetch;
    expect(await upsertComment('o/r', 3, body, 't', f)).toBe('updated');
    expect(calls.at(-1)).toBe('PATCH https://api.github.com/repos/o/r/issues/comments/9');
  });
});

describe('other agents', () => {
  const run = (event: string, agent: string, input: object, root: string) => {
    const r = spawnSync(process.execPath, [HOOK, event, `--agent=${agent}`], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
    expect(r.stderr).toBe('');
    return r.stdout ? JSON.parse(r.stdout) : undefined;
  };

  it('reads Codex apply_patch edits file by file', () => {
    const root = repoCopy();
    const patch = ['*** Begin Patch', '*** Add File: src/a.css', '+.a { color: #123456; }', '*** Update File: design/brand.md', '@@', '+x', '*** End Patch'].join('\n');
    expect(parsePatch(patch).map((f) => f.path)).toEqual(['src/a.css', 'design/brand.md']);
    const r = run('pre-edit', 'codex', { cwd: root, tool_name: 'apply_patch', tool_input: { command: patch } }, root);
    expect(r.hookSpecificOutput.permissionDecision).toBe('deny');
    expect(r.hookSpecificOutput.permissionDecisionReason).toContain('design_propose');
    expect(r.hookSpecificOutput.permissionDecisionReason).toContain('hardcoded-color');
  });

  it('speaks Gemini CLI tool names and decisions', () => {
    const root = repoCopy();
    expect(run('pre-edit', 'gemini', { cwd: root, tool_name: 'write_file', tool_input: { file_path: 'src/a.css', content: '.a { color: #123456; }' } }, root)).toMatchObject({ decision: 'deny' });
    expect(run('pre-bash', 'gemini', { cwd: root, tool_name: 'run_shell_command', tool_input: { command: 'echo x > design/brand.md' } }, root)).toMatchObject({ decision: 'deny' });
    expect(run('pre-edit', 'gemini', { cwd: root, tool_name: 'replace', tool_input: { file_path: 'src/a.css', new_string: '.a { color: var(--color-text-default); }' } }, root)).toBeUndefined();
    expect(run('session-start', 'gemini', { cwd: root }, root).hookSpecificOutput.additionalContext).toContain('DesignHub manifest');
  });

  it('writes MCP, rules and hook config for Cursor, Codex and Gemini', () => {
    const p = mkdtempSync(join(tmpdir(), 'designhub-agents-'));
    writeFileSync(join(p, 'AGENTS.md'), '# Agents\n');
    const dist = join(PLUGIN, 'dist');
    expect(setup('cursor', p, dist)).toHaveLength(2);
    expect(JSON.parse(readFileSync(join(p, '.cursor/mcp.json'), 'utf8')).mcpServers.designhub.args[0]).toBe(join(dist, 'mcp.mjs'));
    setup('codex', p, dist);
    expect(readFileSync(join(p, '.codex/config.toml'), 'utf8')).toContain('[mcp_servers.designhub]');
    expect(readFileSync(join(p, 'AGENTS.md'), 'utf8')).toMatch(/^# Agents\n\n<!-- designhub -->/);
    expect(JSON.parse(readFileSync(join(p, '.codex/hooks.json'), 'utf8')).hooks.PreToolUse[0].hooks[0].command).toContain('pre-edit --agent=codex');
    expect(setup('codex', p, dist)).toEqual([join(p, '.codex/hooks.json')]);
    setup('gemini', p, dist);
    const g = JSON.parse(readFileSync(join(p, '.gemini/settings.json'), 'utf8'));
    expect(g.hooks.BeforeTool.map((h: { matcher: string }) => h.matcher)).toEqual(['^(write_file|replace)$', '^run_shell_command$']);
  });
});
