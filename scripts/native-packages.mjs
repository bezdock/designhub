// Builds the per-platform npm packages that carry designhub-native, and points @bezdock/designhub at them.
// Usage: node scripts/native-packages.mjs <version> <artifacts dir> <out dir>
// <artifacts dir>/<os>-<cpu>/designhub-native[.exe] comes from the release workflow's build matrix.
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** npm os/cpu pairs we publish, with the Rust target that builds each. */
export const TARGETS = [
  { os: 'linux', cpu: 'x64', rust: 'x86_64-unknown-linux-musl' },
  { os: 'linux', cpu: 'arm64', rust: 'aarch64-unknown-linux-musl' },
  { os: 'darwin', cpu: 'x64', rust: 'x86_64-apple-darwin' },
  { os: 'darwin', cpu: 'arm64', rust: 'aarch64-apple-darwin' },
  { os: 'win32', cpu: 'x64', rust: 'x86_64-pc-windows-msvc' },
  { os: 'win32', cpu: 'arm64', rust: 'aarch64-pc-windows-msvc' },
];

export const pkgName = (t) => `@bezdock/designhub-${t.os}-${t.cpu}`;

export function nativePackages(version, artifacts, out, cliPkgPath) {
  const written = [];
  for (const t of TARGETS) {
    const exe = t.os === 'win32' ? 'designhub-native.exe' : 'designhub-native';
    const src = join(artifacts, `${t.os}-${t.cpu}`, exe);
    if (!existsSync(src)) throw new Error(`missing ${src}`);
    const dir = join(out, `${t.os}-${t.cpu}`);
    mkdirSync(join(dir, 'bin'), { recursive: true });
    copyFileSync(src, join(dir, 'bin', exe));
    if (t.os !== 'win32') chmodSync(join(dir, 'bin', exe), 0o755);
    const pkg = {
      name: pkgName(t),
      version,
      description: `designhub-native for ${t.os} ${t.cpu}, installed by @bezdock/designhub`,
      os: [t.os],
      cpu: [t.cpu],
      ...(t.os === 'linux' ? { libc: ['glibc', 'musl'] } : {}),
      files: ['bin'],
      license: 'Apache-2.0',
      repository: { type: 'git', url: 'git+https://github.com/bezdock/designhub.git' },
      homepage: 'https://designhub.bezdock.com',
      publishConfig: { access: 'public', provenance: true },
    };
    writeFileSync(join(dir, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
    writeFileSync(join(dir, 'README.md'), `# ${pkg.name}\n\nThe ${t.os} ${t.cpu} build of designhub-native. Install [@bezdock/designhub](https://www.npmjs.com/package/@bezdock/designhub) instead; npm picks this package for you.\n`);
    written.push(dir);
  }
  if (cliPkgPath) {
    const cli = JSON.parse(readFileSync(cliPkgPath, 'utf8'));
    cli.optionalDependencies = Object.fromEntries(TARGETS.map((t) => [pkgName(t), version]));
    writeFileSync(cliPkgPath, `${JSON.stringify(cli, null, 2)}\n`);
  }
  return written;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, artifacts, out] = process.argv.slice(2);
  if (!version || !artifacts || !out) {
    console.error('usage: node scripts/native-packages.mjs <version> <artifacts dir> <out dir>');
    process.exit(2);
  }
  for (const d of nativePackages(version, artifacts, out, join(fileURLToPath(new URL('..', import.meta.url)), 'packages/cli/package.json'))) console.log(d);
}
