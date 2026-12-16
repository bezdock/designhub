import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs build script, no types
import { loadDocs, ORDER, renderPage, urlFor } from '../scripts/docs.mjs';
import { indexable } from '../functions/_middleware';

type Doc = { slug: string; url: string; title: string; description: string; html: string; headings: { id: string }[]; links: string[] };
const docs: Doc[] = loadDocs(resolve(import.meta.dirname, '../content/docs'));

describe('docs', () => {
  it('renders every page in the sidebar order with a title and a search description', () => {
    expect(docs.map((d) => d.slug)).toEqual(ORDER);
    for (const d of docs) {
      expect(d.title.length).toBeGreaterThan(3);
      expect(d.description.length, d.slug).toBeGreaterThan(50);
      expect(d.description.length, d.slug).toBeLessThanOrEqual(170);
    }
  });

  it('only links to docs pages and headings that exist', () => {
    const urls = new Set(docs.map((d) => d.url));
    for (const d of docs) {
      for (const href of d.links.filter((h) => h.startsWith('/docs'))) {
        const [path, hash] = href.split('#');
        expect(urls, `${d.slug} links to ${href}`).toContain(path);
        if (hash) expect(docs.find((x) => x.url === path)!.html, `${d.slug} links to ${href}`).toContain(`id="${hash}"`);
      }
    }
  });

  it('writes self-contained pages: canonical URL, only the small same-origin theme.js and docs.js, no raw HTML from the markdown', () => {
    for (const d of docs) {
      const page = renderPage(d, docs);
      expect(page).toContain(`<link rel="canonical" href="https://designhub.bezdock.com${urlFor(d.slug)}" />`);
      expect(page.match(/<script\b[^>]*>/g)).toEqual(['<script src="/theme.js">', '<script src="/docs.js" defer>', '<script type="application/ld+json">']);
      expect(page).toContain('aria-current="page"');
      expect(page).not.toMatch(/<(iframe|style)\b/);
    }
  });

  it('lets search engines index the docs on the canonical domain only', () => {
    expect(indexable(new URL('https://designhub.bezdock.com/docs/'))).toBe(true);
    expect(indexable(new URL('https://designhub.bezdock.com/docs/getting-started'))).toBe(true);
    expect(indexable(new URL('https://designhub.bezdock.com/docs/getting-started/x'))).toBe(false);
    expect(indexable(new URL('https://designhub-7j9.pages.dev/docs/'))).toBe(false);
  });
});
