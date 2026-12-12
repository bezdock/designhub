// Builds the static /docs pages from content/docs/*.md. Plain HTML, no scripts, styled with /tokens.css and /docs.css.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Marked } from 'marked';

export const SITE = 'https://designhub.bezdock.com';
/** Sidebar order. Each slug is a file in content/docs; index is /docs/. */
export const ORDER = ['index', 'getting-started', 'design-folder', 'reviewing', 'agents', 'ci', 'self-hosting'];

const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const slugify = (s) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** Where a docs page's share card is written by scripts/share-cards.mjs. */
export const ogImageFor = (slug) => `/og/docs/${slug}.png`;
export const urlFor = (slug) => (slug === 'index' ? '/docs/' : `/docs/${slug}`);

function frontMatter(src, file) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(src);
  if (!m) throw new Error(`${file}: missing front matter`);
  const meta = Object.fromEntries(m[1].split('\n').map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
  for (const k of ['title', 'description']) if (!meta[k]) throw new Error(`${file}: front matter needs ${k}`);
  return { meta, body: src.slice(m[0].length) };
}

/** Read and render every page. Returns [{ slug, url, title, nav, description, html, headings, links }]. */
export function loadDocs(dir) {
  const files = readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3));
  const extra = files.filter((f) => !ORDER.includes(f));
  if (extra.length) throw new Error(`docs not in ORDER: ${extra.join(', ')}`);
  return ORDER.map((slug) => {
    const { meta, body } = frontMatter(readFileSync(resolve(dir, `${slug}.md`), 'utf8'), `${slug}.md`);
    const headings = [];
    const links = [];
    const marked = new Marked({ gfm: true });
    marked.use({
      renderer: {
        heading({ tokens, depth }) {
          const text = this.parser.parseInline(tokens);
          const id = slugify(text);
          if (depth === 2) headings.push({ id, text });
          return `<h${depth} id="${id}"><a class="anchor" href="#${id}">${text}</a></h${depth}>\n`;
        },
        link({ href, title, tokens }) {
          links.push(href);
          const text = this.parser.parseInline(tokens);
          const external = /^https?:\/\//.test(href);
          return `<a href="${esc(href)}"${title ? ` title="${esc(title)}"` : ''}${external ? ' rel="noopener"' : ''}>${text}</a>`;
        },
        table(token) {
          return `<div class="table">${marked.Renderer.prototype.table.call(this, token)}</div>`;
        },
        html({ text }) { return esc(text); },
      },
    });
    const html = marked.parse(body);
    return { slug, url: urlFor(slug), title: meta.title, nav: meta.nav || meta.title, description: meta.description, html, headings, links };
  });
}

/** The bar at the top of the docs and tools pages. `current` is 'docs' or 'tools'. */
export function siteHeader(current) {
  const cur = (k) => (k === current ? ' aria-current="page"' : '');
  return `<header class="top">
      <a class="brand" href="/">DesignHub</a>
      <a href="/docs/"${cur('docs')}>Docs</a>
      <a href="/tools/contrast"${cur('tools')}>Tools</a>
      <a href="/app?demo">Demo</a>
      <a href="https://github.com/bezdock/designhub" rel="noopener">GitHub</a>
    </header>`;
}

export function siteFooter() {
  return `<footer>
      <span>&copy; 2026 Bezdock&trade;</span>
      <a href="/tools/contrast">Contrast checker</a>
      <a href="/tools/tokens">Token checker</a>
      <a href="/privacy">Privacy</a>
      <a href="/terms">Terms</a>
      <a href="/security">Security</a>
    </footer>`;
}

export function renderPage(doc, docs) {
  const i = docs.indexOf(doc);
  const prev = docs[i - 1];
  const next = docs[i + 1];
  const nav = docs.map((d) => `<li><a href="${d.url}"${d === doc ? ' aria-current="page"' : ''}>${esc(d.nav)}</a></li>`).join('');
  const toc = doc.headings.length > 2
    ? `<nav class="toc" aria-label="On this page"><p>On this page</p><ul>${doc.headings.map((h) => `<li><a href="#${h.id}">${h.text}</a></li>`).join('')}</ul></nav>`
    : '';
  const pager = [
    prev ? `<a class="prev" href="${prev.url}"><span>Previous</span>${esc(prev.nav)}</a>` : '<span></span>',
    next ? `<a class="next" href="${next.url}"><span>Next</span>${esc(next.nav)}</a>` : '<span></span>',
  ].join('');
  const title = doc.slug === 'index' ? 'Docs · DesignHub' : `${doc.title} · DesignHub docs`;
  const ld = { '@context': 'https://schema.org', '@type': 'TechArticle', headline: doc.title, description: doc.description, url: SITE + doc.url, publisher: { '@type': 'Organization', name: 'Bezdock' } };
  return `<!doctype html>
<html lang="en" data-theme="dark">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="referrer" content="no-referrer" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(doc.description)}" />
    <link rel="canonical" href="${SITE}${doc.url}" />
    <meta property="og:type" content="article" />
    <meta property="og:title" content="${esc(doc.title)}" />
    <meta property="og:description" content="${esc(doc.description)}" />
    <meta property="og:url" content="${SITE}${doc.url}" />
    <meta property="og:image" content="${SITE}${ogImageFor(doc.slug)}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${esc(doc.title)}, DesignHub docs" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="/tokens.css" />
    <link rel="stylesheet" href="/docs.css" />
    <script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>
  </head>
  <body>
    <a class="skip" href="#content">Skip to content</a>
    ${siteHeader('docs')}
    <div class="layout">
      <nav class="side" aria-label="Docs"><ul>${nav}</ul></nav>
      <main id="content">
        <article>
          <h1>${esc(doc.title)}</h1>
          ${toc}
          ${doc.html}
        </article>
        <nav class="pager" aria-label="More docs">${pager}</nav>
        <p class="edit"><a href="https://github.com/bezdock/designhub/edit/main/apps/review/content/docs/${doc.slug}.md" rel="noopener">Suggest a change to this page</a></p>
      </main>
    </div>
    ${siteFooter()}
  </body>
</html>
`;
}
