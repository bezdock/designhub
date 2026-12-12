import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CI_WORKFLOW, claudeSettings, detectAgents, init, parseInitArgs, runner } from '../src/init';

const repo = () => mkdtempSync(join(tmpdir(), 'dh-init-'));

describe('designhub init', () => {
  it('reads arguments', () => {
    expect(parseInitArgs([])).toEqual({ dir: '.', agents: [], ci: true, help: false });
    expect(parseInitArgs(['app', '--agent', 'cursor', '--agent=codex', '--no-ci'])).toEqual({ dir: 'app', agents: ['cursor', 'codex'], ci: false, help: false });
    expect(() => parseInitArgs(['--agent', 'vim'])).toThrow(/one of/);
    expect(() => parseInitArgs(['--nope'])).toThrow(/unknown option/);
    expect(() => parseInitArgs(['a', 'b'])).toThrow(/unexpected/);
  });

  it('finds the agents a repo already uses', () => {
    const d = repo();
    expect(detectAgents(d)).toEqual([]);
    mkdirSync(join(d, '.cursor'));
    writeFileSync(join(d, 'CLAUDE.md'), '');
    writeFileSync(join(d, 'GEMINI.md'), '');
    expect(detectAgents(d)).toEqual(['claude', 'cursor', 'gemini']);
  });

  it('adds the plugin to Claude Code project settings without dropping existing ones', () => {
    const s = claudeSettings({ permissions: { allow: ['Bash(ls)'] }, enabledPlugins: { 'x@y': true } });
    expect(s.permissions).toEqual({ allow: ['Bash(ls)'] });
    expect(s.enabledPlugins).toEqual({ 'x@y': true, 'designhub@designhub': true });
    expect(s.extraKnownMarketplaces).toEqual({ designhub: { source: { source: 'github', repo: 'bezdock/designhub' } } });
  });

  it('runs through npx unless installed globally', () => {
    const n = runner(true, '1');
    expect([n.command, ...n.mcpArgs]).toEqual(['npx', '-y', '@bezdock/designhub@1', 'mcp']);
    expect(n.hook('pre-edit', 'codex')).toBe('npx -y @bezdock/designhub@1 hook pre-edit --agent=codex');
    const g = runner(false, '1');
    expect([g.command, ...g.mcpArgs]).toEqual(['designhub', 'mcp']);
  });

  it('defaults to Claude Code, writes the CI check once and is idempotent', () => {
    const d = repo();
    const o = { dir: d, agents: [], ci: true, help: false };
    const first = init(o, runner(true, '1'));
    expect(first.written.sort()).toEqual(['.claude/settings.json', '.github/workflows/design.yml']);
    expect(readFileSync(join(d, '.github/workflows/design.yml'), 'utf8')).toBe(CI_WORKFLOW);
    expect(init(o, runner(true, '1')).written).toEqual([]);
  });

  it('configures other agents with the CLI as their MCP server and hooks', () => {
    const d = repo();
    const { written } = init({ dir: d, agents: ['codex'], ci: false, help: false }, runner(true, '1'));
    expect(written).toContain('AGENTS.md');
    expect(readFileSync(join(d, '.codex/config.toml'), 'utf8')).toContain('args = ["-y", "@bezdock/designhub@1", "mcp"]');
    expect(readFileSync(join(d, '.codex/hooks.json'), 'utf8')).toContain('npx -y @bezdock/designhub@1 hook stop --agent=codex');
  });
});
