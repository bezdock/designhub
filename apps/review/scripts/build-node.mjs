// Bundle node/server.ts and everything it imports into dist-node/server.mjs: one file, no node_modules at runtime.
import { build } from 'esbuild';

await build({
  entryPoints: [new URL('../node/server.ts', import.meta.url).pathname],
  outfile: new URL('../dist-node/server.mjs', import.meta.url).pathname,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  logLevel: 'warning',
  // Some dependencies are CommonJS and call require(); give the ES module bundle one.
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
});
console.log('dist-node/server.mjs');
