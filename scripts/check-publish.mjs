// Runs before `npm publish` of @bezdock/designhub. The screen commands need designhub-native, which npm installs through
// the optional dependencies that native-packages.mjs writes in the release workflow. Published from a checkout, the CLI
// would go out without them and every screen command would fail.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pkgName, TARGETS } from './native-packages.mjs';

/** The platform packages a CLI package.json should list and doesn't, at its own version. */
export const missingNative = (pkg) => TARGETS.map(pkgName).filter((n) => pkg.optionalDependencies?.[n] !== pkg.version);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const missing = missingNative(JSON.parse(readFileSync('package.json', 'utf8')));
  if (missing.length) {
    console.error(`Not published: the screen commands would not work without ${missing.join(', ')}.\nPublish with the release workflow (Actions > release), which builds and lists them.`);
    process.exit(1);
  }
}
