// Bundles the MCP server, hooks, CLI and CI checker into self-contained files.
// dist/ is committed: the plugin installs straight from GitHub with no npm install.
import { build } from 'esbuild';

const banner = { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" };
const entries = {
  mcp: '../packages/mcp/dist/index.js',
  cli: '../packages/format/dist/cli.js',
  hook: 'src/hook.ts',
  ci: 'src/ci.ts',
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
  logLevel: 'warning',
});
