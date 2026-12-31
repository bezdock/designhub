// The pure parts of `designhub host`: arguments, the GitHub App manifest and the files it writes. index.ts does the I/O.
import { randomBytes } from 'node:crypto';

export const DEFAULT_IMAGE = 'ghcr.io/bezdock/designhub:latest';
const DEFAULT_PORT = 8787;

export interface Options {
  dir: string;
  url?: string;
  org?: string;
  port: number;
  image: string;
  start: boolean;
  force: boolean;
  yes: boolean;
  help: boolean;
}

/** `designhub host [dir] [--url <url>] [--org <name>] [--port <n>] [--image <ref>] [--no-start] [--force] [--yes]` */
export function parseArgs(argv: string[]): Options {
  const o: Options = { dir: 'designhub', port: DEFAULT_PORT, image: DEFAULT_IMAGE, start: true, force: false, yes: false, help: false };
  const value = (i: number, flag: string) => {
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) throw new Error(`${flag} needs a value`);
    return v;
  };
  let dirSet = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const [flag, inline] = a.startsWith('--') && a.includes('=') ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a, undefined];
    const take = () => inline ?? value(i++, flag);
    switch (flag) {
      case '--url': o.url = take(); break;
      case '--org': o.org = take(); break;
      case '--port': {
        const n = Number(take());
        if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error('--port must be a number from 1 to 65535');
        o.port = n;
        break;
      }
      case '--image': o.image = take(); break;
      case '--no-start': o.start = false; break;
      case '--force': o.force = true; break;
      case '--yes': case '-y': o.yes = true; break;
      case '--help': case '-h': o.help = true; break;
      default:
        if (a.startsWith('-')) throw new Error(`unknown option ${a}`);
        if (dirSet) throw new Error(`unexpected argument ${a}`);
        o.dir = a;
        dirSet = true;
    }
  }
  return o;
}

/** The public address, without a trailing slash. HTTPS, except for localhost while trying it out. */
export function normalizeUrl(input: string): string {
  const raw = input.trim();
  const u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) throw new Error('use an https:// address (http:// works only for localhost)');
  if (u.pathname !== '/' || u.search || u.hash) throw new Error('use the bare address, with no path, such as https://review.example.com');
  return u.origin;
}

/** GitHub refuses webhook addresses it can't reach, so a local install gets the hook switched off. */
const isLocal = (url: string) => ['localhost', '127.0.0.1'].includes(new URL(url).hostname);

/** The GitHub App, created on github.com from this manifest: same name and permissions as the /setup page. */
export function manifest(url: string, redirectUrl: string) {
  return {
    name: 'DesignHub Review',
    url,
    redirect_url: redirectUrl,
    callback_urls: [`${url}/api/auth/callback`],
    setup_url: `${url}/start`,
    setup_on_update: true,
    hook_attributes: isLocal(url) ? { url, active: false } : { url: `${url}/api/webhooks/github`, active: true },
    public: false,
    default_permissions: { contents: 'write', pull_requests: 'write', checks: 'write', metadata: 'read' },
    default_events: ['push', 'pull_request'],
  };
}

/** Where the manifest form posts: the organization's app settings, or the personal account's. */
export const newAppUrl = (org: string | undefined, state: string) =>
  `${org?.trim() ? `https://github.com/organizations/${encodeURIComponent(org.trim())}/settings/apps/new` : 'https://github.com/settings/apps/new'}?state=${encodeURIComponent(state)}`;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The local page that sends the manifest to GitHub. */
export function formPage(action: string, body: object): string {
  return `<!doctype html><meta charset="utf-8"><title>Create the DesignHub GitHub App</title>
<body style="font:16px system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem">
<h1 style="font-size:1.4rem">Create the DesignHub GitHub App</h1>
<p>GitHub shows you the app before it's created. It's private, with Contents, Pull requests and Checks write access, and sends push and pull request events to your install.</p>
<form method="post" action="${escapeHtml(action)}"><input type="hidden" name="manifest" value="${escapeHtml(JSON.stringify(body))}">
<button style="font:inherit;padding:.6rem 1rem">Continue on GitHub</button></form>`;
}

export const donePage = (ok: boolean, text: string) =>
  `<!doctype html><meta charset="utf-8"><title>DesignHub</title><body style="font:16px system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1 style="font-size:1.4rem">${ok ? 'Done' : 'Something went wrong'}</h1><p>${escapeHtml(text)}</p>`;

/** The code from the address GitHub sent the browser to, or a bare code. Checks state when the address has one. */
export function codeFrom(input: string, state: string): string | undefined {
  const raw = input.trim();
  if (/^[\w-]+$/.test(raw)) return raw;
  try {
    const u = new URL(raw);
    const s = u.searchParams.get('state');
    if (s !== null && s !== state) return undefined;
    const code = u.searchParams.get('code');
    return code && /^[\w-]+$/.test(code) ? code : undefined;
  } catch {
    return undefined;
  }
}

export interface AppCredentials { id: number; slug: string; html_url: string; client_id: string; client_secret: string; pem: string; webhook_secret?: string | null }

export const newSessionSecret = () => randomBytes(48).toString('base64url');

/** The .env file. The private key goes on one line with \n for each line break, which the server turns back. */
export function envFile(url: string, app: AppCredentials, sessionSecret: string): string {
  const line = (k: string, v: string) => {
    if (/[\r\n]/.test(v)) throw new Error(`${k} has a line break`);
    return `${k}=${v}`;
  };
  return [
    '# Written by designhub host. Keep this file private: it holds your GitHub App keys.',
    line('DESIGNHUB_URL', url),
    line('DESIGNHUB_MODE', 'app'),
    line('GITHUB_CLIENT_ID', app.client_id),
    line('GITHUB_CLIENT_SECRET', app.client_secret),
    line('GITHUB_APP_ID', String(app.id)),
    line('GITHUB_APP_PRIVATE_KEY', app.pem.trim().replace(/\r?\n/g, '\\n')),
    line('SESSION_SECRET', sessionSecret),
    line('GITHUB_WEBHOOK_SECRET', app.webhook_secret ?? ''),
    '',
    '# Kill switches, off when empty. Run `docker compose up -d` after a change.',
    'GLOBAL_READ_ONLY=',
    'MAINTENANCE_BANNER=',
    'DISABLE_NEW_SIGNUPS=',
    'DISABLE_WEBHOOK_INGEST=',
    '',
  ].join('\n');
}

export function composeFile(image: string, port: number): string {
  return `# Written by designhub host. Update with: docker compose pull && docker compose up -d
services:
  designhub:
    image: ${image}
    env_file: .env
    ports:
      - "${port}:8787"
    restart: unless-stopped
`;
}

export const HELP = `Set up your own DesignHub review app with Docker.

Usage: designhub host [dir] [options]

  dir             Folder for .env and compose.yaml (default: designhub)
  --url <url>     The address people will open, such as https://review.example.com
  --org <name>    Create the GitHub App in this organization (default: your account)
  --port <n>      Port on this machine (default: ${DEFAULT_PORT})
  --image <ref>   Docker image (default: ${DEFAULT_IMAGE})
  --no-start      Write the files but don't start the container
  --force         Replace an existing .env
  -y, --yes       Use the defaults instead of asking
  -h, --help      Show this help

Docs: https://designhub.bezdock.com/docs/self-hosting
`;
