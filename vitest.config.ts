import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts', 'plugin/test/**/*.test.ts'], testTimeout: 20000, env: { DESIGNHUB_NATIVE: resolve(__dirname, 'target/debug/designhub-native') } },
});
