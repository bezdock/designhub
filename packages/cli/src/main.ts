#!/usr/bin/env node
// designhub: the DesignHub command line. Each command loads only what it needs.
import { resolve } from 'node:path';

declare const VERSION: string;
const version = typeof VERSION === 'string' ? VERSION : '0.0.0-dev';

const HELP = `DesignHub ${version}: design systems your coding agents follow.

Usage: designhub <command> [options]

Commands:
  init [dir]                 Set up a repo: Claude Code plugin or agent config, and the CI check
  check [root] [files...]    Validate design/, and UI files when you name them
  build [root]               Regenerate design/manifest.json and design/generated/
  migrate [root] [--write]   Rewrite deprecated tokens and components to their replacements
  mcp [--root <dir>]         Run the MCP server over stdio, for agents without the plugin
  hook <event> --agent=<a>   Run a guard hook (written by init for Codex CLI and Gemini CLI)
  host [dir]                 Run your own review app with Docker

Run designhub <command> --help for its options.
Docs: https://designhub.bezdock.com/docs/
`;

const say = (s: string) => process.stdout.write(`${s}\n`);

async function run(argv: string[]) {
  const [cmd, ...args] = argv;
  // `designhub help init` and `designhub init --help` both work.
  if (cmd === 'help' && args[0]) return run([args[0], '--help']);
  switch (cmd) {
    case undefined: case 'help': case '-h': case '--help': return void process.stdout.write(HELP);
    case '-v': case '--version': return say(version);
    case 'init': {
      const { init, parseInitArgs, runner, INIT_HELP } = await import('./init.js');
      const o = parseInitArgs(args);
      if (o.help) return void process.stdout.write(INIT_HELP);
      o.dir = resolve(o.dir);
      // Agents run the CLI by name when it is installed globally, otherwise through npx.
      const { delimiter, join } = await import('node:path');
      const { existsSync } = await import('node:fs');
      const exe = process.platform === 'win32' ? ['designhub.cmd'] : ['designhub'];
      const onPath = (process.env.PATH ?? '').split(delimiter).some((d) => d && !/[\\/]_npx[\\/]/.test(d) && exe.some((e) => existsSync(join(d, e))));
      const { written, next } = init(o, runner(!onPath, version.split('.')[0] ?? '1'));
      say(written.length ? `Wrote ${written.join(', ')}` : 'Already set up.');
      say('\nNext:');
      next.forEach((s, i) => say(`  ${i + 1}. ${s}`));
      return;
    }
    case 'check': case 'build': case 'migrate': {
      if (args.includes('--help') || args.includes('-h')) return void process.stdout.write(HELP);
      const { buildDesign, checkPaths, migrateCode, formatViolation, hasErrors } = await import('@designhub/format');
      const write = args.includes('--write');
      const rest = args.filter((a) => a !== '--write');
      const root = resolve(rest[0] ?? '.');
      if (cmd === 'build') {
        const { manifest, changed } = buildDesign(root);
        say(changed.length ? `updated ${changed.join(', ')}` : 'up to date');
        return say(`rev ${manifest.rev}`);
      }
      if (cmd === 'check') {
        const vs = checkPaths(root, rest.slice(1));
        for (const v of vs) say(formatViolation(v));
        say(vs.length ? `${vs.filter((v) => v.severity === 'error').length} errors, ${vs.filter((v) => v.severity === 'warn').length} warnings` : 'ok');
        process.exitCode = hasErrors(vs) ? 1 : 0;
        return;
      }
      const r = migrateCode(root, rest.slice(1), write);
      if (!r.migrations.length) return say('nothing deprecated with a replacement');
      for (const e of r.edits) say(`${e.path}:${e.line} ${e.from} -> ${e.to}`);
      return say(`${r.edits.length} edits in ${r.files.length} files${write ? '' : ' (dry run, add --write)'}`);
    }
    case 'mcp': {
      const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');
      const { createServer } = await import('@designhub/mcp');
      const flag = args.indexOf('--root');
      const root = resolve(flag >= 0 && args[flag + 1] ? args[flag + 1]! : (process.env.DESIGNHUB_ROOT ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd()));
      await createServer(root).connect(new StdioServerTransport());
      return;
    }
    case 'hook': {
      process.env.DESIGNHUB_CLI ??= 'designhub';
      const { main } = await import('../../../plugin/src/hook.js');
      return main(args);
    }
    case 'host': {
      const { host } = await import('./host.js');
      return host(args);
    }
    default:
      throw new Error(`unknown command ${cmd}. Run designhub --help`);
  }
}

run(process.argv.slice(2)).catch((e: Error) => {
  process.stderr.write(`\ndesignhub: ${e.message}\n`);
  process.exit(1);
});
