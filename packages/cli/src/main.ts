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
  demo [dir]                 Write a sample app with screens and open its clickable prototype
  brand add|pull|status      Inherit a shared brand from its own repo; local tokens override it

Screens (fast native binary):
  ctx [files...]             Context pack: manifest, open comments, what the files use
  q <text>                   Search tokens, components, screens, comments
  tokens [glob]              Tokens as name: value lines
  component <name>           A component contract, compact
  screens                    One line per screen: status, states, platforms
  screen <id>                A screen (--outline, --node <ref>, --state <s>, --full)
  flow [start]               Navigation edges, or the screens reachable from start
  play <screen> <steps...>   Simulate taps, swipes and keys through the flow
  op <screen> <ops...>       Edit a screen: set, insert, move, remove, use, state, on, off
  new <screen|pattern> <id>  Create a screen from stdin
  diff <screen>              Node-level diff against git
  render <screen>            HTML, a prototype (--proto), browser checks (--check) or a screenshot (--png)
  gen [screens...]           Code from approved screens: React + Tailwind v4, or Expo (--target expo)
  drift [screens...]         Does the code still match the screens
  comments, questions, ask   Review comments for agents to act on, and discovery questions

Run designhub <command> --help for its options.
Docs: https://designhub.bezdock.com/docs/
`;

const say = (s: string) => process.stdout.write(`${s}\n`);

/** `designhub <command> --help` for the commands without a module of their own. */
const COMMAND_HELP: Record<string, string> = {
  check: `Validate design/, and UI files when you name them.

Usage: designhub check [root] [files...]

  root       The repo root, with design/ in it. Default: the current folder.
  files      UI files to check for raw colors, sizes, spacing, radii and durations.

Prints one line per problem with the token to use instead. Exits 1 on errors.
`,
  build: `Regenerate design/manifest.json and design/generated/.

Usage: designhub build [root]

  root       The repo root, with design/ in it. Default: the current folder.

Writes the CSS variables, Tailwind theme, tokens.ts and DESIGN.md from the approved items.
`,
  migrate: `Rewrite deprecated tokens and components to their replacements.

Usage: designhub migrate [root] [files...] [--write]

  root       The repo root, with design/ in it. Default: the current folder.
  files      Only these files. Default: every UI file in the repo.
  --write    Change the files. Without it, a dry run that lists the edits.
`,
  mcp: `Run the DesignHub MCP server over stdio, for agents without the plugin.

Usage: designhub mcp [--root <dir>]

  --root     The repo root, with design/ in it. Default: DESIGNHUB_ROOT, CLAUDE_PROJECT_DIR or the current folder.
`,
  hook: `Run a guard hook. init writes these for Codex CLI and Gemini CLI; you don't run them by hand.

Usage: designhub hook <event> --agent=<claude|codex|gemini>

  event      session-start, pre-edit, post-edit, pre-bash, post-bash or stop. Reads the agent's hook JSON on stdin.
`,
};

async function run(argv: string[]) {
  const [cmd, ...args] = argv;
  if (cmd === 'render') {
    const { render, RENDER_HELP } = await import('./render.js');
    if (args.includes('--help') || args.includes('-h')) return void process.stdout.write(RENDER_HELP);
    process.exitCode = await render(args);
    return;
  }
  if (cmd && (await import('./native.js')).NATIVE.has(cmd)) {
    const { runNative } = await import('./native.js');
    const r = runNative([cmd, ...args.map((a) => (a === '-h' ? '--help' : a))]);
    if (r.error) throw r.error;
    process.exitCode = r.status ?? 1;
    return;
  }
  // `designhub help init` and `designhub init --help` both work.
  if (cmd === 'help' && args[0]) return run([args[0], '--help']);
  if (cmd && COMMAND_HELP[cmd] && (args.includes('--help') || args.includes('-h'))) return void process.stdout.write(COMMAND_HELP[cmd]);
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
        // screens, patterns, interactions and comments are checked by the native binary
        const { existsSync } = await import('node:fs');
        const { join } = await import('node:path');
        if (['screens', 'patterns', 'comments'].some((d) => existsSync(join(root, 'design', d)))) {
          const { runNative, nativePath, MISSING } = await import('./native.js');
          if (!nativePath()) {
            say(`warn screens not checked: ${MISSING.split('\n')[0]}`);
            return;
          }
          const r = runNative(['check', '--root', root]);
          if (r.status !== 0) process.exitCode = 1;
        }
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
    case 'brand': {
      const { brand } = await import('./brand.js');
      return brand(args);
    }
    case 'demo': {
      const { demo } = await import('./demo.js');
      return demo(args);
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
