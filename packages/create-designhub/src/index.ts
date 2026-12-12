#!/usr/bin/env node
// npx create-designhub: creates the GitHub App, writes .env and compose.yaml, and starts the container.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import {
  type AppCredentials, codeFrom, composeFile, donePage, envFile, formPage, HELP, manifest, newAppUrl, newSessionSecret, normalizeUrl, parseArgs,
} from './lib.js';

const interactive = process.stdin.isTTY && process.stdout.isTTY;
const say = (s = '') => process.stdout.write(`${s}\n`);

async function ask(question: string, fallback: string, yes: boolean): Promise<string> {
  if (yes || !interactive) return fallback;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const a = (await rl.question(`${question}${fallback ? ` (${fallback})` : ''}: `)).trim();
    return a || fallback;
  } finally {
    rl.close();
  }
}

function openBrowser(url: string) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : ['xdg-open', [url]];
  try { spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch { /* the printed link is enough */ }
}

/** Runs GitHub's manifest flow through a page on 127.0.0.1 and returns the one-time code. A pasted address works too, for a browser on another machine. */
async function appCode(url: string, org: string | undefined): Promise<string> {
  const state = randomBytes(16).toString('hex');
  const ac = new AbortController();
  return new Promise<string>((done, fail) => {
    const server = createServer((req, res) => {
      const u = new URL(req.url ?? '/', 'http://127.0.0.1');
      const { port } = server.address() as AddressInfo;
      const html = (status: number, body: string) => { res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(body); };
      if (u.pathname === '/') return html(200, formPage(newAppUrl(org, state), manifest(url, `http://127.0.0.1:${port}/callback`)));
      if (u.pathname === '/callback') {
        const code = codeFrom(u.toString(), state);
        if (!code) return html(400, donePage(false, 'That link is not from this setup. Run the setup again.'));
        html(200, donePage(true, 'The GitHub App is created. You can close this tab and go back to the terminal.'));
        finish(code);
        return;
      }
      html(404, donePage(false, 'Not found'));
    });
    const finish = (code: string) => { ac.abort(); server.close(); done(code); };
    server.on('error', fail);
    server.listen(0, '127.0.0.1', async () => {
      const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
      say('\nCreate the GitHub App: open this page and press Continue on GitHub.');
      say(`  ${local}`);
      openBrowser(local);
      if (!interactive) return;
      say('If your browser is on another machine, open the page there through an SSH tunnel, or paste the address GitHub sent you to after creating the app.');
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try {
        for (;;) {
          const line = await rl.question('> ', { signal: ac.signal });
          const code = codeFrom(line, state);
          if (code) return finish(code);
          if (line.trim()) say('That isn\'t the address GitHub sent you to. It contains ?code=');
        }
      } catch { /* aborted once the browser came back */ } finally { rl.close(); }
    });
  });
}

async function convert(code: string): Promise<AppCredentials> {
  const res = await fetch(`https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`, {
    method: 'POST',
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'create-designhub', 'X-GitHub-Api-Version': '2022-11-28' },
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AppCredentials> & { message?: string };
  if (!res.ok || !data.client_id || !data.pem || !data.id) throw new Error(`GitHub didn't return the app's keys (${res.status} ${data.message ?? ''}). The code works once and for one hour: run the setup again.`);
  return data as AppCredentials;
}

async function healthy(port: number, seconds = 60): Promise<boolean> {
  for (let i = 0; i < seconds; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return true; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

async function main() {
  const opt = parseArgs(process.argv.slice(2));
  if (opt.help) return void process.stdout.write(HELP);
  const dir = resolve(opt.dir);
  const envPath = resolve(dir, '.env');
  const composePath = resolve(dir, 'compose.yaml');
  if (!opt.force && (existsSync(envPath) || existsSync(composePath))) throw new Error(`${dir} already has a .env or compose.yaml. Use another folder, or --force to replace them.`);
  if (opt.start && spawnSync('docker', ['compose', 'version'], { stdio: 'ignore' }).status !== 0) {
    throw new Error('Docker with Compose is needed to start DesignHub. Install Docker, or run again with --no-start to only write the files.');
  }

  say('Set up DesignHub\n');
  const url = normalizeUrl(opt.url ?? await ask('Address people will open', `http://localhost:${opt.port}`, opt.yes));
  const org = opt.org ?? await ask('GitHub organization for the app (empty for your own account)', '', opt.yes);

  const app = await convert(await appCode(url, org || undefined));
  await mkdir(dir, { recursive: true });
  await writeFile(envPath, envFile(url, app, newSessionSecret()), { mode: 0o600 });
  await writeFile(composePath, composeFile(opt.image, opt.port));
  say(`\nCreated the GitHub App "${app.slug}" and wrote .env and compose.yaml in ${dir}`);

  if (opt.start) {
    say('Starting DesignHub...');
    const up = spawnSync('docker', ['compose', 'up', '-d'], { cwd: dir, stdio: 'inherit' });
    if (up.status !== 0) throw new Error('docker compose up failed. Fix the error above, then run `docker compose up -d` in that folder.');
    say(await healthy(opt.port) ? `DesignHub is running on port ${opt.port}.` : 'The container started but isn\'t answering yet. Check `docker compose logs` in that folder.');
  }

  say('\nNext:');
  say(`  1. Install the app on the repositories that have design/: ${app.html_url}/installations/new`);
  if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(url)) say(`  2. Point ${new URL(url).host} at this machine over HTTPS, for example with Caddy or nginx in front of port ${opt.port}.`);
  say(`  ${/^http:/.test(url) ? 2 : 3}. Open ${url} and sign in with GitHub.`);
  if (!opt.start) say(`\nStart it later with: cd ${opt.dir} && docker compose up -d`);
}

main().catch((e: Error) => {
  process.stderr.write(`\ncreate-designhub: ${e.message}\n`);
  process.exit(1);
});
