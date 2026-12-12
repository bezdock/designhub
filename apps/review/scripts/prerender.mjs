// Renders the landing to HTML and writes it into dist/index.html. Runs after `vite build`.
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'vite';

const dir = resolve(import.meta.dirname, '..');
const out = resolve(dir, 'dist-ssr');
await build({ root: dir, logLevel: 'warn', build: { ssr: 'src/prerender.tsx', outDir: out, emptyOutDir: true, sourcemap: false } });
const { render, renderShell, renderSignIn } = await import(resolve(out, 'prerender.js'));
const html = render();
const shell = renderShell();
const signin = renderSignIn();
rmSync(out, { recursive: true, force: true });

const file = resolve(dir, 'dist/index.html');
const page = readFileSync(file, 'utf8');
const marker = '<div id="root"></div>';
if (!page.includes(marker)) throw new Error('prerender: #root not found in dist/index.html');
const guard = '<script src="/route-guard.js"></script>';
// Fetch the landing's chunks in parallel with the entry instead of after it.
const manifest = JSON.parse(readFileSync(resolve(dir, 'dist/.vite/manifest.json'), 'utf8'));
const seen = new Set();
const walk = (key) => { const c = manifest[key]; if (!c || seen.has(c.file)) return; seen.add(c.file); (c.imports ?? []).forEach(walk); };
walk('src/views/Landing.tsx');
const entry = Object.values(manifest).find((c) => c.isEntry)?.file;
const preload = [...seen].filter((f) => f !== entry).map((f) => `<link rel="modulepreload" crossorigin href="/${f}">`).join('');
rmSync(resolve(dir, 'dist/.vite'), { recursive: true, force: true });
// Inline the stylesheet: one fewer round trip before first paint (it is ~13 KB compressed).
const cssLink = /<link rel="stylesheet" crossorigin href="\/(assets\/[^"]+\.css)">/.exec(page);
const styled = cssLink ? page.replace(cssLink[0], () => `<style>${readFileSync(resolve(dir, 'dist', cssLink[1]), 'utf8')}</style>`) : page;
writeFileSync(file, styled.replace('</head>', `${preload}</head>`).replace(marker, `<div id="root">${html}</div><template id="dh-shell">${shell}</template><template id="dh-signin">${signin}</template>${guard}`));
console.log(`prerendered landing: ${(html.length / 1024).toFixed(0)} KB of HTML`);

// What is deployed, for /api/health. Pages sets CF_PAGES_COMMIT_SHA and CF_PAGES_BRANCH during the build.
const pkg = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
const env = process.env;
writeFileSync(resolve(dir, 'dist/version.json'), JSON.stringify({
  version: pkg.version,
  commit: env.CF_PAGES_COMMIT_SHA ?? env.GITHUB_SHA ?? null,
  branch: env.CF_PAGES_BRANCH ?? env.GITHUB_REF_NAME ?? null,
  builtAt: new Date().toISOString(),
}));

// The static legal pages (/privacy, /terms, /security) style themselves with the design tokens.
copyFileSync(resolve(dir, '../../design/generated/tokens.css'), resolve(dir, 'dist/tokens.css'));

// Static /docs pages from content/docs, listed in the sitemap.
const { loadDocs, renderPage, SITE } = await import('./docs.mjs');
const docs = loadDocs(resolve(dir, 'content/docs'));
mkdirSync(resolve(dir, 'dist/docs'), { recursive: true });
for (const d of docs) writeFileSync(resolve(dir, d.slug === 'index' ? 'dist/docs/index.html' : `dist/docs/${d.slug}.html`), renderPage(d, docs));
const sitemap = resolve(dir, 'dist/sitemap.xml');
const today = new Date().toISOString().slice(0, 10);
writeFileSync(sitemap, readFileSync(sitemap, 'utf8').replace('</urlset>', docs.map((d) => `  <url><loc>${SITE}${d.url}</loc><lastmod>${today}</lastmod></url>\n`).join('') + '</urlset>'));
console.log(`docs: ${docs.length} pages`);
