// designhub-native, the Rust binary behind the screen commands: where to find it and how to run it.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

/** $DESIGNHUB_NATIVE, the project's npm install (@bezdock/designhub-<os>-<cpu>), or PATH. Undefined when absent. */
export function nativeBin(root: string): string | undefined {
  const exe = process.platform === 'win32' ? 'designhub-native.exe' : 'designhub-native';
  const cands = [
    process.env.DESIGNHUB_NATIVE,
    join(root, 'node_modules', '@bezdock', `designhub-${process.platform}-${process.arch}`, 'bin', exe),
    ...(process.env.PATH ?? '').split(delimiter).filter(Boolean).map((d) => join(d, exe)),
  ];
  return cands.find((c): c is string => !!c && existsSync(c));
}

export const NATIVE_MISSING = 'screens need designhub-native: npm i -D @bezdock/designhub in this repo (it installs the binary for your platform), or set DESIGNHUB_NATIVE';

/** Runs designhub-native against a design root. */
export function runNativeIn(root: string, args: string[], input?: string): { status: number; out: string } {
  const bin = nativeBin(root);
  if (!bin) return { status: 2, out: NATIVE_MISSING };
  const r = spawnSync(bin, ['--root', root, ...args], { encoding: 'utf8', input, timeout: 30_000, maxBuffer: 32 * 1024 * 1024 });
  return { status: r.status ?? 2, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trimEnd() };
}
