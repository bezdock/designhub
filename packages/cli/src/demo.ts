// designhub demo: writes the Ledgerline sample (a design system, seven screens, comments and questions) to a folder
// and renders its clickable prototype, so you can see screens and interactions before setting up a repo.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runNative } from './native.js';

export const DEMO_HELP = `Write a sample app with screens and open its clickable prototype.

Usage: designhub demo [dir] [--platform web|ios|android] [--no-open]

  dir          Where to write it. Default: designhub-demo
  --platform   Device for the prototype. Default: ios

Then try, inside the folder: designhub screens, designhub screen ledger --outline,
designhub play ledgers "click #page/list/list-row" "click #add", designhub gen ledger --unapproved --dry
`;

function demoSource(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const p of [join(here, 'demo'), join(here, '..', 'demo'), resolve(here, '../../../fixtures/sample')]) {
    if (existsSync(join(p, 'design'))) return p;
  }
  throw new Error('the demo files are missing from this install');
}

export function demo(args: string[]) {
  if (args.includes('--help') || args.includes('-h')) return void process.stdout.write(DEMO_HELP);
  const pi = args.indexOf('--platform');
  const platform = pi >= 0 ? args[pi + 1] ?? 'ios' : 'ios';
  const dir = resolve(args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--platform') ?? 'designhub-demo');
  if (existsSync(dir) && readdirSync(dir).length) throw new Error(`${dir} is not empty`);
  const src = demoSource();
  cpSync(join(src, 'design'), join(dir, 'design'), { recursive: true });
  if (existsSync(join(src, 'src'))) cpSync(join(src, 'src'), join(dir, 'src'), { recursive: true });
  const flow = runNative(['flow', '--root', dir], { capture: true }).stdout;
  const start = /^entries (\S+)/m.exec(flow)?.[1] ?? 'ledgers';
  const out = join(dir, 'prototype.html');
  const r = runNative(['render', start, '--proto', '--platform', platform, '--root', dir, '--out', out], { capture: true });
  if (r.status !== 0) throw new Error(r.stderr.trim());
  process.stdout.write(`Wrote ${dir}\nPrototype: ${out}\n\n${DEMO_HELP.split('\n\n').slice(-1)[0]}`);
  if (!args.includes('--no-open') && process.stdout.isTTY) {
    const [cmd, a] = process.platform === 'darwin' ? ['open', [out]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', out]] : ['xdg-open', [out]];
    try { spawn(cmd, a, { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch { /* the printed path is enough */ }
  }
}
