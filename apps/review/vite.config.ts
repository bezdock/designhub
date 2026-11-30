import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const repo = resolve(import.meta.dirname, '../..');

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 4317, fs: { allow: [repo] } },
  build: { target: 'es2022', sourcemap: true, manifest: true },
});
