import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Page } from '@playwright/test';

/** Every design/ file of a repo on disk, by its path in that repo. */
export function designOf(root: string, dir = join(root, 'design'), out: Record<string, string> = {}) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) designOf(root, p, out);
    else out[relative(root, p)] = readFileSync(p, 'utf8');
  }
  return out;
}

/** Signs the page in with one repo, `acme/<name>`, whose main branch holds these files. */
export async function stubRepo(page: Page, name: string, files: Record<string, string>) {
  await page.route('**/api/session', (r) => r.fulfill({ json: { login: 'reviewer', installUrl: null } }));
  await page.route('**/api/github/**', (r) => {
    const path = decodeURIComponent(new URL(r.request().url()).pathname.replace('/api/github', ''));
    const json = (body: unknown, status = 200) => r.fulfill({ status, json: body });
    const blob = (p: string) => json({ content: Buffer.from(files[p]!).toString('base64'), encoding: 'base64' });
    if (path === '/user') return json({ login: 'reviewer' });
    if (path === '/user/repos') return json([{ name, owner: { login: 'acme' }, default_branch: 'main' }]);
    const at = path.startsWith(`/repos/acme/${name}/`) ? path.slice(`/repos/acme/${name}`.length) : '';
    if (at === '/contents/design/manifest.json') return blob('design/manifest.json');
    if (at === '/pulls') return json([]);
    if (at === '/git/ref/heads/main') return json({ object: { sha: 'main' } });
    if (at === '/git/trees/main') return json({ truncated: false, tree: Object.keys(files).map((p) => ({ path: p, type: 'blob', sha: encodeURIComponent(p) })) });
    if (at.startsWith('/git/blobs/')) return blob(decodeURIComponent(at.slice('/git/blobs/'.length)));
    return json({ message: 'Not Found' }, 404);
  });
}
