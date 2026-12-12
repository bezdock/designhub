// designhub init: sets up a repository for DesignHub. Claude Code gets the plugin through the project's settings; Cursor,
// Codex CLI and Gemini CLI get the MCP server, rules and hooks; every repo gets the CI check.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { AGENTS as OTHER_AGENTS, type Runner, setup, type SetupAgent } from '../../../plugin/src/setup.js';

export const AGENTS = ['claude', ...OTHER_AGENTS] as const;
export type Agent = (typeof AGENTS)[number];
export const PACKAGE = '@bezdock/designhub';

export interface InitOptions { dir: string; agents: Agent[]; ci: boolean; help: boolean }

export const INIT_HELP = `Set up DesignHub in a repository.

Usage: designhub init [dir] [options]

  dir               The repository (default: the current folder)
  --agent <name>    claude, cursor, codex or gemini. Repeat for several.
                    Default: the agents the repo already has config for, or claude.
  --no-ci           Don't add the GitHub Actions check
  -h, --help        Show this help

Docs: https://designhub.bezdock.com/docs/getting-started
`;

export function parseInitArgs(argv: string[]): InitOptions {
  const o: InitOptions = { dir: '.', agents: [], ci: true, help: false };
  let dirSet = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '-h' || a === '--help') o.help = true;
    else if (a === '--no-ci') o.ci = false;
    else if (a === '--agent' || a.startsWith('--agent=')) {
      const v = a.includes('=') ? a.slice(8) : argv[++i];
      if (!v || !AGENTS.includes(v as Agent)) throw new Error(`--agent must be one of ${AGENTS.join(', ')}`);
      if (!o.agents.includes(v as Agent)) o.agents.push(v as Agent);
    } else if (a.startsWith('-')) throw new Error(`unknown option ${a}`);
    else if (dirSet) throw new Error(`unexpected argument ${a}`);
    else { o.dir = a; dirSet = true; }
  }
  return o;
}

/** The agents a repo already has config for. */
export function detectAgents(dir: string): Agent[] {
  const has = (...ps: string[]) => ps.some((p) => existsSync(join(dir, p)));
  const found: Agent[] = [];
  if (has('.claude', 'CLAUDE.md')) found.push('claude');
  if (has('.cursor', '.cursorrules')) found.push('cursor');
  if (has('.codex', 'AGENTS.md')) found.push('codex');
  if (has('.gemini', 'GEMINI.md')) found.push('gemini');
  return found;
}

export const CI_WORKFLOW = `# DesignHub: validates design/ and the UI code each pull request changes. https://designhub.bezdock.com/docs/ci
name: design
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  design:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: bezdock/designhub/check@v1
`;

/** Claude Code: the project settings make everyone who trusts the repo get the DesignHub plugin. */
export function claudeSettings(current: Record<string, unknown>): Record<string, unknown> {
  return {
    ...current,
    extraKnownMarketplaces: { ...(current.extraKnownMarketplaces as object), designhub: { source: { source: 'github', repo: 'bezdock/designhub' } } },
    enabledPlugins: { ...(current.enabledPlugins as object), 'designhub@designhub': true },
  };
}

/** How other agents start the CLI. From npx, they run it through npx too; from a global install, by name. */
export function runner(fromNpx: boolean, major: string): Runner {
  const [command, base] = fromNpx ? ['npx', ['-y', `${PACKAGE}@${major}`]] : ['designhub', []];
  const line = [command, ...base].join(' ');
  return { command, mcpArgs: [...base, 'mcp'], hook: (event, agent) => `${line} hook ${event} --agent=${agent}` };
}

const readJson = (p: string): Record<string, unknown> => { try { return JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>; } catch { return {}; } };
const write = (p: string, s: string) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, s); };

/** Write the files. Returns what was written, relative to the repo, and the next steps to print. */
export function init(o: InitOptions, run: Runner): { written: string[]; next: string[] } {
  const dir = o.dir;
  const agents = o.agents.length ? o.agents : detectAgents(dir).length ? detectAgents(dir) : (['claude'] as Agent[]);
  const written: string[] = [];
  if (agents.includes('claude')) {
    const p = join(dir, '.claude/settings.json');
    const cur = readJson(p);
    const next = claudeSettings(cur);
    if (JSON.stringify(next) !== JSON.stringify(cur)) { write(p, `${JSON.stringify(next, null, 2)}\n`); written.push(p); }
  }
  for (const a of agents) if (a !== 'claude') written.push(...setup(a as SetupAgent, dir, run));
  const wf = join(dir, '.github/workflows/design.yml');
  if (o.ci && !existsSync(wf)) { write(wf, CI_WORKFLOW); written.push(wf); }

  const next: string[] = [];
  if (agents.includes('claude')) next.push('Open Claude Code in this repo and trust it: it offers the DesignHub plugin. Then ask it to set up a design system.');
  else next.push('Ask your agent to set up a design system. It proposes design/ through the DesignHub MCP server.');
  next.push('Commit and open a pull request, then review it at https://designhub.bezdock.com/app');
  next.push('In Settings > Branches, make "DesignHub review" a required check on your default branch.');
  return { written: [...new Set(written)].map((p) => relative(dir, p) || p), next };
}
