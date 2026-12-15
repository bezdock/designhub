// Builds the core for the browser and copies it, with the prototype player, into the review app's public/.
// Both files are committed so the Pages build needs no Rust. CI rebuilds and fails if they changed.
import { execFileSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const REPO = resolve(import.meta.dirname, '..');
execFileSync('cargo', ['build', '-q', '--release', '-p', 'designhub-wasm', '--target', 'wasm32-unknown-unknown'], { cwd: REPO, stdio: 'inherit' });
copyFileSync(join(REPO, 'target/wasm32-unknown-unknown/release/designhub_wasm.wasm'), join(REPO, 'apps/review/public/designhub-core.wasm'));
copyFileSync(join(REPO, 'crates/core/assets/player.js'), join(REPO, 'apps/review/public/proto-player.js'));
console.log('apps/review/public/designhub-core.wasm, proto-player.js');
