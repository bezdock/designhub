// Bundles the CLI and the workspace packages it uses into dist/, so the npm package has no runtime dependencies.
import { cpSync, readFileSync, rmSync } from 'node:fs';
import { build } from 'esbuild';

const { version } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8'));
rmSync(new URL('dist', import.meta.url), { recursive: true, force: true });
await build({
  entryPoints: { designhub: 'src/main.ts' },
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  bundle: true,
  splitting: true,
  chunkNames: 'chunks/[name]-[hash]',
  platform: 'node',
  format: 'esm',
  target: 'node22',
  minify: true,
  legalComments: 'none',
  define: { VERSION: JSON.stringify(version), DESIGNHUB_VERSION: JSON.stringify(version) },
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'warning',
});

// `designhub demo` copies the sample app from here
for (const d of ['design', 'src']) {
  cpSync(new URL(`../../fixtures/sample/${d}`, import.meta.url), new URL(`dist/demo/${d}`, import.meta.url), { recursive: true, filter: (p) => !p.includes('node_modules') });
}
