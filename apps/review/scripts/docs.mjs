// Builds the static /docs pages from content/docs/*.md. Plain HTML styled with /tokens.css, /top.css and /docs.css; /theme.js and /docs.js are the only scripts.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Marked } from 'marked';

/** The DesignHub mark, same paths as src/ui/Icon.tsx. */
const MARK_BASE = 'M6 2h12a4 4 0 0 1 4 4v.5H2V6a4 4 0 0 1 4-4ZM2 8.5h9V22H8a6 6 0 0 1-6-6Z';
const MARK_PIECE = 'M14.5 10h7.5L14.5 19.5Z';

export const SITE = 'https://designhub.bezdock.com';
/** Sidebar order. Each slug is a file in content/docs; index is /docs/. */
export const ORDER = ['index', 'getting-started', 'design-folder', 'screens', 'brand', 'reviewing', 'teams', 'agents', 'ci', 'cli', 'self-hosting', 'run-locally', 'migrate-to-dtcg', 'changelog'];

const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const slugify = (s) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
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

const THEME_ICONS = {
  system: 'M3 4.5h14v9H3zM7 16.5h6M10 13.5v3',
  light: 'M10 13.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM10 2v1.5M10 16.5V18M2 10h1.5M16.5 10H18M4.3 4.3l1.1 1.1M14.6 14.6l1.1 1.1M4.3 15.7l1.1-1.1M14.6 5.4l1.1-1.1',
  dark: 'M16.5 12.2A7 7 0 0 1 7.8 3.5a7 7 0 1 0 8.7 8.7Z',
};

/** The bar at the top of the docs, tools and legal pages, matching the landing's. `current` is 'docs', 'tools' or ''. /theme.js wires the switch. */
export function siteHeader(current) {
  const cur = (k) => (k === current ? ' aria-current="page"' : '');
  const theme = Object.entries(THEME_ICONS).map(([id, d]) => `<button type="button" data-theme-set="${id}" aria-label="${id[0].toUpperCase()}${id.slice(1)} theme" title="${id[0].toUpperCase()}${id.slice(1)} theme"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20"><path d="${d}"/></svg></button>`).join('');
  return `<header class="top"><div class="top-in">
      <a class="brand" href="/"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"><path d="${MARK_BASE}"/><path d="${MARK_PIECE}"/></svg>DesignHub</a>
      <nav aria-label="Site">
        <a class="wide" href="/#how">How it works</a>
        <a class="wide" href="/#review">Review</a>
        <a class="wide" href="/#code">Code</a>
        <a href="/docs/"${cur('docs')}>Docs</a>
        <a href="/tools/contrast"${cur('tools')}>Tools</a>
      </nav>
      <div class="theme" role="group" aria-label="Colour theme">${theme}</div>
      <a class="signin" href="/app?signin">Sign in</a>
    </div></header>`;
}

export function siteFooter() {
  return `<footer>
      <span>&copy; 2026 Bezdock&trade;</span>
      <nav aria-label="Product"><a href="/docs/">Docs</a><a href="/tools/contrast">Contrast checker</a><a href="/tools/tokens">Token checker</a></nav>
      <nav aria-label="Legal"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/security">Security</a></nav>
    </footer>`;
}

export function renderPage(doc, docs) {
  const i = docs.indexOf(doc);
  const prev = docs[i - 1];
  const next = docs[i + 1];
  const nav = docs.map((d) => `<li><a href="${d.url}"${d === doc ? ' aria-current="page"' : ''}>${esc(d.nav)}</a></li>`).join('');
  const links = `<ul>${doc.headings.map((h) => `<li><a href="#${h.id}">${h.text}</a></li>`).join('')}</ul>`;
  const many = doc.headings.length > 2;
  // Phones and laptops: a closed disclosure above the text. Wide screens: a sticky rail to the right.
  const toc = many ? `<details class="toc"><summary>On this page</summary>${links}</details>` : '';
  const rail = many ? `<aside class="rail"><nav aria-label="On this page"><p>On this page</p>${links}</nav></aside>` : '';
  const pager = [
    prev ? `<a class="prev" href="${prev.url}"><span>Previous</span>${esc(prev.nav)}</a>` : '<span></span>',
    next ? `<a class="next" href="${next.url}"><span>Next</span>${esc(next.nav)}</a>` : '<span></span>',
  ].join('');
  const title = doc.slug === 'index' ? 'Docs · DesignHub' : `${doc.title} · DesignHub docs`;
  const crumbs = [{ name: 'DesignHub', url: `${SITE}/` }, { name: 'Docs', url: `${SITE}/docs/` }, ...(doc.slug === 'index' ? [] : [{ name: doc.nav, url: SITE + doc.url }])];
  const ld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'TechArticle', headline: doc.title, description: doc.description, url: SITE + doc.url, inLanguage: 'en', isPartOf: { '@id': `${SITE}/#site` }, publisher: { '@type': 'Organization', name: 'Bezdock', url: 'https://bezdock.com/' } },
    { '@type': 'BreadcrumbList', itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.url })) },
  ] };
  return `<!doctype html>
<html lang="en">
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
    <link rel="alternate" type="application/atom+xml" title="DesignHub changelog" href="/changelog.xml" />
    <script src="/theme.js"></script>
    <link rel="stylesheet" href="/tokens.css" />
    <link rel="stylesheet" href="/top.css" />
    <link rel="stylesheet" href="/docs.css" />
    <script src="/docs.js" defer></script>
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
      ${rail}
    </div>
    ${siteFooter()}
  </body>
</html>
`;
}

/** The Atom feed at /changelog.xml: one entry per `## YYYY-MM-DD` section of changelog.md. */
export function changelogFeed(dir) {
  const { body } = frontMatter(readFileSync(resolve(dir, 'changelog.md'), 'utf8'), 'changelog.md');
  const sections = body.split(/^## /m).slice(1).map((s) => {
    const nl = s.indexOf('\n');
    return { date: s.slice(0, nl).trim(), md: s.slice(nl + 1).trim() };
  });
  for (const s of sections) if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date)) throw new Error(`changelog.md: heading "${s.date}" is not a date`);
  const abs = (html) => html.replace(/href="\//g, `href="${SITE}/`);
  const entries = sections.map((s) => `  <entry>
    <title>DesignHub changes, ${s.date}</title>
    <id>${SITE}/docs/changelog#${s.date}</id>
    <link href="${SITE}/docs/changelog#${s.date}" />
    <updated>${s.date}T00:00:00Z</updated>
    <content type="html">${esc(abs(new Marked({ gfm: true }).parse(s.md)))}</content>
  </entry>`);
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>DesignHub changelog</title>
  <subtitle>Design systems your coding agents follow.</subtitle>
  <id>${SITE}/changelog.xml</id>
  <link rel="self" href="${SITE}/changelog.xml" />
  <link href="${SITE}/docs/changelog" />
  <updated>${sections[0]?.date ?? '2026-01-01'}T00:00:00Z</updated>
  <author><name>Bezdock</name><uri>https://bezdock.com/</uri></author>
${entries.join('\n')}
</feed>
`;
}

/** /llms-full.txt: every docs page as markdown, for AI assistants and answer engines. */
export function llmsFull(dir, docs) {
  const pages = docs.map((d) => {
    const { body } = frontMatter(readFileSync(resolve(dir, `${d.slug}.md`), 'utf8'), d.slug);
    return `# ${d.title}\n\nURL: ${SITE}${d.url}\n\n${body.trim()}\n`;
  });
  return `# DesignHub docs\n\n> Design systems your coding agents follow. Every page of ${SITE}/docs/ in one file.\n\n${pages.join('\n---\n\n')}`;
}
