import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetFlagCache } from '../server/flags';
import { vercelHandler, vercelSource } from '../vercel/handler';
// @ts-expect-error: a plain .mjs build script
import { FUNCTION_CONFIG, vercelConfig } from '../scripts/build-vercel.mjs';

let dist: string;
let server: Server | undefined;
beforeEach(() => {
  resetFlagCache();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  dist = mkdtempSync(join(tmpdir(), 'dh-vercel-'));
  const put = (p: string, body: string) => { mkdirSync(join(dist, p, '..'), { recursive: true }); writeFileSync(join(dist, p), body); };
  put('index.html', '<html><body>app</body></html>');
  put('tools/contrast.html', '<html><body>tool</body></html>');
  put('_headers', '/*\n  X-Content-Type-Options: nosniff\n');
});
afterEach(() => { server?.close(); vi.restoreAllMocks(); });

async function serve(source: Record<string, string>) {
  server = createServer(vercelHandler(dist, source));
  await new Promise<void>((ok) => server!.listen(0, ok));
  const port = (server.address() as AddressInfo).port;
  return (path: string, init?: RequestInit) => fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'manual', ...init });
}

describe('Vercel Function', () => {
  it('serves only the review app by default, like the Docker image', async () => {
    expect(vercelSource({}).DESIGNHUB_MODE).toBe('app');
    expect(vercelSource({ DESIGNHUB_MODE: 'site' }).DESIGNHUB_MODE).toBe('site');
    const get = await serve({});
    expect((await get('/')).headers.get('Location')).toBe('/?signin');
    expect((await get('/tools/contrast')).status).toBe(404);
    const app = await get('/?signin');
    expect(await app.text()).toContain('app');
    expect(app.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('answers the API routes from the same handler', async () => {
    const get = await serve({});
    expect((await get('/api/health')).status).toBe(200);
    expect((await get('/api/webhooks/github', { method: 'POST', body: '{}' })).status).toBe(503);
    expect((await get('/api/nope')).status).toBe(404);
  });

  it('builds output that sends everything but hashed assets to the function', () => {
    const { routes } = vercelConfig();
    expect(routes.at(-2)).toEqual({ handle: 'filesystem' });
    expect(routes.at(-1)).toEqual({ src: '^/(.*)$', dest: '/index' });
    expect(routes[0].src).toBe('^/assets/(.*)$');
    expect(FUNCTION_CONFIG).toMatchObject({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs' });
  });
});
