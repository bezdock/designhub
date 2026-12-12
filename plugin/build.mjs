// Bundles the MCP server, hooks, CLI and CI checker into self-contained files.
// dist/ is not on main: the release workflow commits it on the vX.Y.Z tag and moves v1, which the marketplace and check@v1 read.
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const { version } = JSON.parse(readFileSync(new URL('.claude-plugin/plugin.json', import.meta.url), 'utf8'));

const banner = { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" };
const entries = {
  mcp: '../packages/mcp/dist/index.js',
  cli: '../packages/format/dist/cli.js',
  hook: 'src/hook.ts',
  ci: 'src/ci.ts',
  setup: 'src/setup.ts',
};
await build({
  entryPoints: entries,
  outdir: process.argv[2] ?? 'dist',
  outExtension: { '.js': '.mjs' },
  bundle: true,
  splitting: true,
  chunkNames: 'chunks/[name]-[hash]',
  platform: 'node',
  format: 'esm',
  target: 'node22',
  minify: true,
  legalComments: 'none',
  banner,
  define: { DESIGNHUB_VERSION: JSON.stringify(version) },
  logLevel: 'warning',
});
