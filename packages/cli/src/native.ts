// Finds and runs designhub-native, the Rust binary behind the screen commands.
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Commands the native binary implements. `check` stays in Node and adds the native screen check. */
export const NATIVE = new Set(['put', 'ctx', 'q', 'tokens', 'component', 'screens', 'screen', 'flow', 'comments', 'questions', 'ask', 'play', 'drift', 'op', 'new', 'diff', 'render', 'gen']);

/** npm package that carries the binary for this platform. */
function platformPackage(platform = process.platform, arch = process.arch): string {
  return `@bezdock/designhub-${platform}-${arch}`;
}

const exe = process.platform === 'win32' ? 'designhub-native.exe' : 'designhub-native';

/** Path to the binary: $DESIGNHUB_NATIVE, the platform package, or a local cargo build when run from the repo. */
export function nativePath(): string | undefined {
  const env = process.env.DESIGNHUB_NATIVE;
  if (env && existsSync(env)) return env;
  try {
    const req = createRequire(import.meta.url);
    const pkg = req.resolve(`${platformPackage()}/package.json`);
    const p = join(dirname(pkg), 'bin', exe);
    if (existsSync(p)) return p;
  } catch { /* optional dependency not installed for this platform */ }
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    for (const profile of ['release', 'debug']) {
      const p = join(dir, 'target', profile, exe);
      if (existsSync(p)) return p;
    }
    dir = resolve(dir, '..');
  }
  return undefined;
}

export const MISSING = `the screen commands need the designhub-native binary, which npm installs as ${platformPackage()}.
If you installed with --no-optional or --omit=optional, reinstall without it. If npm has no such package for this release, update
@bezdock/designhub, or build it from the repo (cargo build --release -p designhub-cli) and set DESIGNHUB_NATIVE to its path.`;

export function runNative(args: string[], opts: { input?: string; capture?: boolean } = {}): SpawnSyncReturns<string> {
  const bin = nativePath();
  if (!bin) throw new Error(MISSING);
  return spawnSync(bin, args, {
    encoding: 'utf8',
    input: opts.input,
    stdio: opts.capture ? ['pipe', 'pipe', 'pipe'] : opts.input !== undefined ? ['pipe', 'inherit', 'inherit'] : 'inherit',
    maxBuffer: 64 * 1024 * 1024,
  });
}
