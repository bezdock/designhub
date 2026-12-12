// Turn the built site into Vercel's Build Output (https://vercel.com/docs/build-output-api): one Node function that serves
// every page and API route, the same way the Node server does, and the hashed /assets/ files on Vercel's CDN.
// Run after the site build: `pnpm build:vercel` at the repository root does both. Writes .vercel/output/ at the root.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const app = fileURLToPath(new URL('..', import.meta.url));
const root = fileURLToPath(new URL('../../..', import.meta.url));

/** Files under /assets/ have content hashes in their names, so the CDN serves them; everything else goes to the function. */
export function vercelConfig() {
  return {
    version: 3,
    routes: [
      { src: '^/assets/(.*)$', headers: { 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' }, continue: true },
      { handle: 'filesystem' },
      { src: '^/(.*)$', dest: '/index' },
    ],
  };
}

export const FUNCTION_CONFIG = { runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', maxDuration: 30 };

export async function buildVercel(out = `${root}.vercel/output`) {
  const dist = `${app}dist`;
  const fn = `${out}/functions/index.func`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(fn, { recursive: true });
  await build({
    entryPoints: [`${app}vercel/index.ts`],
    outfile: `${fn}/index.mjs`,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    sourcemap: true,
    logLevel: 'warning',
    banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  });
  cpSync(dist, `${fn}/dist`, { recursive: true });
  writeFileSync(`${fn}/.vc-config.json`, JSON.stringify(FUNCTION_CONFIG, null, 2));
  cpSync(`${dist}/assets`, `${out}/static/assets`, { recursive: true });
  writeFileSync(`${out}/config.json`, JSON.stringify(vercelConfig(), null, 2));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(await buildVercel());
