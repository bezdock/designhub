// Layout and accessibility checks that need a real browser. Runs inside the rendered page (see render.ts).
// Each finding is one line: `rule #node message`. The page marks nodes with data-dh="screen#path".

export type Finding = { rule: string; node: string; msg: string };

/** The function body is serialized into the page, so it must not close over anything. */
export function pageChecks(): Finding[] {
  const out: Finding[] = [];
  const ref = (el: Element | null) => (el?.closest('[data-dh]')?.getAttribute('data-dh') ?? '').replace(/^[^#]*#/, '#');
  const add = (rule: string, el: Element | null, msg: string) => out.push({ rule, node: ref(el), msg });
  const root = document.scrollingElement ?? document.documentElement;
  const vw = window.innerWidth;
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };

  // overflow: nothing wider than the viewport
  if (root.scrollWidth > vw + 1) {
    let worst: Element | null = null;
    for (const el of document.querySelectorAll('[data-dh]')) {
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1 && visible(el)) worst = el;
    }
    add('overflow', worst, `page is ${root.scrollWidth}px wide at a ${vw}px viewport`);
  }

  // text clipped inside its box
  for (const el of document.querySelectorAll<HTMLElement>('[data-dh-kind="text"], .p-label, .p-meta, .p-amount')) {
    const s = getComputedStyle(el);
    if (s.overflow !== 'visible' && s.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 1) add('clip', el, 'text is cut off');
  }

  // target size: interactive elements at least --dh-min (44 iOS, 48 Android), 24 on the web
  const min = parseFloat(getComputedStyle(document.querySelector('.dh-device') ?? document.documentElement).getPropertyValue('--dh-min')) || 24;
  const interactive = [...document.querySelectorAll('button, a[href], input, [role="button"], [role="tab"], [data-dh-on]')].filter(visible);
  for (const el of interactive) {
    const r = el.getBoundingClientRect();
    if (r.height < min - 0.5 || r.width < Math.min(min, 24) - 0.5) add('target', el, `${Math.round(r.width)}x${Math.round(r.height)}px, needs ${min}px`);
  }

  // overlap: interactive elements must not cover each other
  const boxes = interactive.map((el) => ({ el, r: el.getBoundingClientRect() }));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!, b = boxes[j]!;
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w > 2 && h > 2) add('overlap', a.el, `overlaps ${ref(b.el)}`);
    }
  }

  // contrast: text against the nearest opaque background
  const rgb = (c: string) => {
    const m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?/.exec(c);
    return m ? [+m[1]!, +m[2]!, +m[3]!, m[4] === undefined ? 1 : +m[4]] : null;
  };
  const toRgb = (c: string) => {
    if (c.startsWith('rgb')) return rgb(c);
    const cv = document.createElement('canvas').getContext('2d');
    if (!cv) return null;
    cv.fillStyle = c;
    cv.fillRect(0, 0, 1, 1);
    const d = cv.getImageData(0, 0, 1, 1).data;
    return [d[0]!, d[1]!, d[2]!, d[3]! / 255];
  };
  const lum = (c: number[]) => {
    const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!);
  };
  const bgOf = (el: Element | null): number[] => {
    for (let e = el; e; e = e.parentElement) {
      const c = toRgb(getComputedStyle(e).backgroundColor);
      if (c && c[3]! > 0.9) return c;
    }
    return [255, 255, 255, 1];
  };
  const seen = new Set<Element>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || seen.has(el) || !n.textContent?.trim() || !visible(el) || el.closest('template, .dh-status')) continue;
    seen.add(el);
    const s = getComputedStyle(el);
    const fg = toRgb(s.color);
    if (!fg) continue;
    const bg = bgOf(el);
    const [l1, l2] = [lum(fg), lum(bg)].sort((a, b) => b - a) as [number, number];
    const ratio = (l1 + 0.05) / (l2 + 0.05);
    const large = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && +s.fontWeight >= 700);
    const need = large ? 3 : 4.5;
    if (ratio < need) add('contrast', el, `${ratio.toFixed(2)}:1, needs ${need}:1`);
  }

  // one primary action per view
  const primaries = [...document.querySelectorAll('[data-dh-primary]')].filter(visible);
  if (primaries.length > 1) add('primary', primaries[1] ?? null, `${primaries.length} primary actions on one view`);

  // headings: one h1, no skipped levels
  const hs = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter(visible);
  if (hs.filter((h) => h.tagName === 'H1').length > 1) add('headings', hs.find((h, i) => h.tagName === 'H1' && i > 0) ?? null, 'more than one h1');
  let last = 0;
  for (const h of hs) {
    const lv = +h.tagName[1]!;
    if (last && lv > last + 1) add('headings', h, `h${lv} after h${last}`);
    last = lv;
  }

  // measure: body text lines no longer than about 80 characters
  for (const el of document.querySelectorAll<HTMLElement>('p[data-dh-kind="text"]')) {
    const s = getComputedStyle(el);
    const ch = parseFloat(s.fontSize) * 0.5;
    if (el.getBoundingClientRect().width / ch > 90 && (el.textContent ?? '').length > 90) add('measure', el, 'line length over about 80 characters');
  }

  // images and icon-only controls need names
  for (const el of interactive) {
    const name = el.getAttribute('aria-label') || el.textContent?.trim() || (el as HTMLInputElement).placeholder;
    if (!name) add('name', el, 'interactive element without an accessible name');
  }
  return out;
}
