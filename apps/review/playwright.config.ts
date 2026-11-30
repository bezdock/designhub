import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: { baseURL: 'http://localhost:4317', trace: 'off' },
  webServer: { command: 'pnpm exec vite preview --port 4317 --strictPort', port: 4317, reuseExistingServer: true },
});
