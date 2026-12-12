// Set up DesignHub for coding agents other than Claude Code: MCP server, rules file and (where the agent has hooks) the
// same guard hooks. Usage: node setup.mjs <cursor|codex|gemini> [project dir]
// Writes absolute paths to this checkout of DesignHub, so each developer runs it once (the files can be gitignored).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const AGENTS = ['cursor', 'codex', 'gemini'] as const;
export type SetupAgent = (typeof AGENTS)[number];

const MARK = '<!-- designhub -->';
export const RULES = `${MARK}
## Design system (DesignHub)

This repo's design system lives in \`design/\` (in a monorepo, in each folder that designhub.json lists). Humans approve it in DesignHub Review.

- Call \`design_manifest\` first, then pull only the slice you need (\`design_tokens\`, \`design_component\`, \`design_find\`).
- Style UI with tokens only: CSS var = \`--\` + token name with dots as dashes. No raw colors, px font sizes, off-scale spacing, radius or durations.
- Never edit \`design/\` by hand or from the shell. Change the system only with \`design_propose\`; it goes to review.
- Run \`design_check\` on the UI files you changed before you finish. A raw value needs \`designhub-ignore[rule]: reason\`.
- When something you use is deprecated, \`design_migrate\` rewrites it to its replacement.
`;

const json = (p: string): Record<string, unknown> => { try { return JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>; } catch { return {}; } };
const write = (p: string, s: string) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, s); return p; };
const appendRules = (p: string) => {
  const cur = existsSync(p) ? readFileSync(p, 'utf8') : '';
  if (cur.includes(MARK)) return undefined;
  return write(p, `${cur ? `${cur.trimEnd()}\n\n` : ''}${RULES}`);
};

/** How the agent starts the MCP server and the hooks. */
export interface Runner { command: string; mcpArgs: string[]; hook: (event: string, agent: string) => string }

/** Absolute paths into a checkout's plugin/dist, run with node. */
export const distRunner = (dist: string): Runner => ({
  command: 'node',
  mcpArgs: [join(dist, 'mcp.mjs')],
  hook: (event, a) => `node "${join(dist, 'hook.mjs')}" ${event} --agent=${a}`,
});

/** Write the agent's config into `project`. Returns the files written. `run` is a plugin/dist folder or a Runner. */
export function setup(agent: SetupAgent, project: string, run: string | Runner): string[] {
  const r = typeof run === 'string' ? distRunner(run) : run;
  const node = r.command;
  const hook = r.hook;
  const out: (string | undefined)[] = [];
  if (agent === 'cursor') {
    const p = join(project, '.cursor/mcp.json');
    const cfg = json(p);
    cfg.mcpServers = { ...(cfg.mcpServers as object), designhub: { command: node, args: r.mcpArgs } };
    out.push(write(p, `${JSON.stringify(cfg, null, 2)}\n`));
    out.push(write(join(project, '.cursor/rules/designhub.mdc'), `---\ndescription: DesignHub design system rules\nalwaysApply: true\n---\n${RULES}`));
  }
  if (agent === 'codex') {
    const t = join(project, '.codex/config.toml');
    const cur = existsSync(t) ? readFileSync(t, 'utf8') : '';
    if (!cur.includes('[mcp_servers.designhub]')) out.push(write(t, `${cur ? `${cur.trimEnd()}\n\n` : ''}[mcp_servers.designhub]\ncommand = "${node}"\nargs = [${r.mcpArgs.map((a) => JSON.stringify(a)).join(', ')}]\n`));
    const h = (event: string) => [{ type: 'command', command: hook(event, 'codex'), timeout: 30 }];
    out.push(write(join(project, '.codex/hooks.json'), `${JSON.stringify({
      hooks: {
        SessionStart: [{ hooks: h('session-start') }],
        PreToolUse: [{ matcher: '^(apply_patch|Edit|Write)$', hooks: h('pre-edit') }, { matcher: '^Bash$', hooks: h('pre-bash') }],
        PostToolUse: [{ matcher: '^(apply_patch|Edit|Write)$', hooks: h('post-edit') }, { matcher: '^Bash$', hooks: h('post-bash') }],
        Stop: [{ hooks: h('stop') }],
      },
    }, null, 2)}\n`));
    out.push(appendRules(join(project, 'AGENTS.md')));
  }
  if (agent === 'gemini') {
    const p = join(project, '.gemini/settings.json');
    const cfg = json(p);
    const h = (event: string) => [{ type: 'command', name: `designhub-${event}`, command: hook(event, 'gemini'), timeout: 30000 }];
    cfg.mcpServers = { ...(cfg.mcpServers as object), designhub: { command: node, args: r.mcpArgs } };
    cfg.hooks = {
      ...(cfg.hooks as object),
      SessionStart: [{ hooks: h('session-start') }],
      BeforeTool: [{ matcher: '^(write_file|replace)$', hooks: h('pre-edit') }, { matcher: '^run_shell_command$', hooks: h('pre-bash') }],
      AfterTool: [{ matcher: '^run_shell_command$', hooks: h('post-bash') }],
    };
    out.push(write(p, `${JSON.stringify(cfg, null, 2)}\n`));
    out.push(appendRules(join(project, 'GEMINI.md')));
  }
  return out.filter((x): x is string => !!x);
}

if (process.argv[1] && /setup\.(mjs|ts|js)$/.test(process.argv[1])) {
  const [agent, dir] = process.argv.slice(2);
  if (!AGENTS.includes(agent as SetupAgent)) {
    console.log(`usage: node setup.mjs <${AGENTS.join('|')}> [project dir]`);
    process.exitCode = 1;
  } else {
    const files = setup(agent as SetupAgent, resolve(dir ?? '.'), dirname(fileURLToPath(import.meta.url)));
    console.log(files.length ? `wrote ${files.join(', ')}` : 'already set up');
    if (agent === 'cursor') console.log('Cursor gets the MCP server and rules. Guard hooks run in CI (bezdock/designhub/check@v1).');
  }
}
