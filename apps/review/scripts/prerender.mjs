// Renders the landing to HTML and writes it into dist/index.html. Runs after `vite build`.
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { build } from 'vite';

const TOOLS = ['contrast', 'tokens'];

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
const entry = manifest['index.html']?.file;
if (!entry) throw new Error('prerender: index.html is not in the build manifest');
const preload = [...seen].filter((f) => f !== entry).map((f) => `<link rel="modulepreload" crossorigin href="/${f}">`).join('');
rmSync(resolve(dir, 'dist/.vite'), { recursive: true, force: true });
// Inline the stylesheet: one fewer round trip before first paint (it is ~13 KB compressed).
const cssLink = /<link rel="stylesheet" crossorigin href="\/(assets\/[^"]+\.css)">/.exec(page);
const styled = cssLink ? page.replace(cssLink[0], () => `<style>${readFileSync(resolve(dir, 'dist', cssLink[1]), 'utf8')}</style>`) : page;
writeFileSync(file, styled.replace('</head>', `${preload}</head>`).replace(marker, `<div id="root">${html}</div><template id="dh-shell">${shell}</template><template id="dh-signin">${signin}</template>${guard}`));
console.log(`prerendered landing: ${(html.length / 1024).toFixed(0)} KB of HTML`);

// What is deployed, for /api/health. Pages and Vercel set the commit and branch during the build.
const pkg = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
const env = process.env;
writeFileSync(resolve(dir, 'dist/version.json'), JSON.stringify({
  version: pkg.version,
  commit: env.CF_PAGES_COMMIT_SHA ?? env.VERCEL_GIT_COMMIT_SHA ?? env.GITHUB_SHA ?? null,
  branch: env.CF_PAGES_BRANCH ?? env.VERCEL_GIT_COMMIT_REF ?? env.GITHUB_REF_NAME ?? null,
  builtAt: new Date().toISOString(),
}));

// The static legal pages (/privacy, /terms, /security) style themselves with the design tokens.
copyFileSync(resolve(dir, '../../design/generated/tokens.css'), resolve(dir, 'dist/tokens.css'));

// Static /docs pages from content/docs, listed in the sitemap.
const { loadDocs, renderPage, SITE, siteHeader, siteFooter } = await import('./docs.mjs');
const docs = loadDocs(resolve(dir, 'content/docs'));
mkdirSync(resolve(dir, 'dist/docs'), { recursive: true });
for (const d of docs) writeFileSync(resolve(dir, d.slug === 'index' ? 'dist/docs/index.html' : `dist/docs/${d.slug}.html`), renderPage(d, docs));
const sitemap = resolve(dir, 'dist/sitemap.xml');
const today = new Date().toISOString().slice(0, 10);
const urls = [...docs.map((d) => d.url), ...TOOLS.map((t) => `/tools/${t}`)];
writeFileSync(sitemap, readFileSync(sitemap, 'utf8').replace(/(<loc>https:\/\/designhub\.bezdock\.com\/<\/loc><lastmod>)[^<]+/, `$1${today}`).replace('</urlset>', urls.map((u) => `  <url><loc>${SITE}${u}</loc><lastmod>${today}</lastmod></url>\n`).join('') + '</urlset>'));
const { changelogFeed, llmsFull } = await import('./docs.mjs');
writeFileSync(resolve(dir, 'dist/changelog.xml'), changelogFeed(resolve(dir, 'content/docs')));
writeFileSync(resolve(dir, 'dist/llms-full.txt'), llmsFull(resolve(dir, 'content/docs'), docs));
console.log(`docs: ${docs.length} pages, changelog feed, llms-full.txt`);

// The free tools (vite builds them from tools/*.html) share the docs' header and footer.
for (const t of TOOLS) {
  const f = resolve(dir, `dist/tools/${t}.html`);
  const html = readFileSync(f, 'utf8');
  if (!html.includes('<!--dh-header-->') || !html.includes('<!--dh-footer-->')) throw new Error(`prerender: tools/${t}.html is missing its header or footer marker`);
  writeFileSync(f, html.replace('<!--dh-header-->', siteHeader('tools')).replace('<!--dh-footer-->', siteFooter()));
}
console.log(`tools: ${TOOLS.length} pages`);

// The legal pages (public/*.html, copied as is) get the same header.
for (const page of ['privacy', 'terms', 'security']) {
  const f = resolve(dir, `dist/${page}.html`);
  const html = readFileSync(f, 'utf8');
  if (!html.includes('<!--dh-header-->')) throw new Error(`prerender: ${page}.html is missing its header marker`);
  writeFileSync(f, html.replace('<!--dh-header-->', siteHeader('')));
}

// Share cards: one per docs page and tool, with its title, summary and the version.
const { renderCard } = await import('./share-cards.mjs');
const { ogImageFor } = await import('./docs.mjs');
const meta = (html, prop) => new RegExp(`<meta (?:property|name)="${prop}" content="([^"]*)"`).exec(html)?.[1];
const unesc = (s) => s?.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const cards = docs.map((d) => ({ file: ogImageFor(d.slug), kicker: 'Docs', title: d.title, description: d.description }));
for (const t of TOOLS) {
  const html = readFileSync(resolve(dir, `dist/tools/${t}.html`), 'utf8');
  const title = unesc(meta(html, 'og:title'));
  if (!title) throw new Error(`prerender: dist/tools/${t}.html has no og:title`);
  cards.push({ file: `/og/tools/${t}.png`, kicker: 'Free tool', title, description: unesc(meta(html, 'og:description')) });
  if (meta(html, 'og:image') !== `${SITE}/og/tools/${t}.png`) throw new Error(`prerender: tools/${t}.html should point og:image at /og/tools/${t}.png`);
}
for (const c of cards) {
  const out = resolve(dir, 'dist', c.file.slice(1));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, await renderCard({ ...c, version: pkg.version }));
}
console.log(`share cards: ${cards.length}`);
