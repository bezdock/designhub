// Share cards (Open Graph images) for every public page, rendered at build time from the design tokens.
// Each card shows the page's section, title and summary, and the DesignHub version, so a shared link says what it opens.
// Rendered with satori (layout to SVG) and resvg (SVG to PNG) in Node: no browser, nothing at the edge, so it works on
// Cloudflare Pages builds and in the Docker image alike. The landing keeps its hand-made public/og.png.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';

const dir = resolve(import.meta.dirname, '..');
// The geist package exports no package.json, so find its folder the way Node would: up from this script.
const geist = (() => {
  for (let d = dir; d !== dirname(d); d = dirname(d)) {
    const p = resolve(d, 'node_modules/geist');
    if (existsSync(p)) return p;
  }
  throw new Error('share-cards: the geist font package is not installed');
})();
const font = (path) => readFileSync(resolve(geist, 'dist/fonts', path));
const FONTS = [
  { name: 'Geist', data: font('geist-sans/Geist-Regular.ttf'), weight: 400 },
  { name: 'Geist', data: font('geist-sans/Geist-SemiBold.ttf'), weight: 600 },
  { name: 'GeistMono', data: font('geist-mono/GeistMono-Regular.ttf'), weight: 400 },
];

/** oklch(L% C H [/ alpha]) to #rrggbb (sRGB, clamped). A translucent colour is laid over `under`, itself an oklch() string. */
export function oklchToHex(value, under) {
  const m = /oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)\s*)?\)/.exec(value);
  if (!m) throw new Error(`share-cards: not an oklch colour: ${value}`);
  const [L, C, H] = [Number(m[1]) / 100, Number(m[2]), (Number(m[3]) * Math.PI) / 180];
  const a = C * Math.cos(H), b = C * Math.sin(H);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
  ];
  const gamma = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
  const alpha = m[4] === undefined ? 1 : Number(m[4]);
  const base = alpha < 1 && under ? oklchToHex(under).slice(1).match(/../g).map((x) => parseInt(x, 16) / 255) : [0, 0, 0];
  return `#${lin.map((x, i) => Math.round((Math.min(1, Math.max(0, gamma(x))) * alpha + base[i] * (1 - alpha)) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** The dark theme's colours, resolved from design/generated/tokens.css. */
export function darkColors(css = readFileSync(resolve(dir, '../../design/generated/tokens.css'), 'utf8')) {
  const block = (sel) => {
    const i = css.indexOf(`${sel} {`);
    return i < 0 ? '' : css.slice(i, css.indexOf('}', i));
  };
  const vars = new Map();
  for (const text of [block(':root'), block('[data-theme="dark"]')]) {
    for (const m of text.matchAll(/--([\w-]+):\s*([^;]+);/g)) vars.set(m[1], m[2].trim());
  }
  const resolveVar = (name, depth = 0) => {
    const v = vars.get(name);
    if (!v || depth > 5) throw new Error(`share-cards: token --${name} not found`);
    const ref = /^var\(--([\w-]+)\)$/.exec(v);
    return ref ? resolveVar(ref[1], depth + 1) : v;
  };
  const hex = (n) => oklchToHex(resolveVar(`color-${n}`), resolveVar('color-canvas'));
  return { canvas: hex('canvas'), ink: hex('ink'), muted: hex('ink-muted'), faint: hex('ink-faint'), line: hex('line'), accent: hex('accent') };
}

const icon = readFileSync(resolve(dir, 'src/ui/Icon.tsx'), 'utf8');
const markPath = (name) => new RegExp(`${name} = '([^']+)'`).exec(icon)[1];

const h = (type, style, children) => ({ type, props: { style, children } });

/** One 1200x630 card as PNG bytes. */
export async function renderCard({ kicker, title, description, version }, colors = darkColors()) {
  const mark = {
    type: 'svg',
    props: { width: 44, height: 44, viewBox: '0 0 24 24', fill: colors.ink, children: [
      { type: 'path', props: { d: markPath('MARK_BASE') } }, { type: 'path', props: { d: markPath('MARK_PIECE') } },
    ] },
  };
  const card = h('div', {
    // satori adds padding outside width and height, so these are the inner size of a 1200x630 card.
    width: 1040, height: 486, padding: '72px 80px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
    backgroundColor: colors.canvas, backgroundImage: `radial-gradient(circle, ${colors.line} 1px, transparent 1px)`, backgroundSize: '24px 24px',
    color: colors.ink, fontFamily: 'Geist',
  }, [
    h('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between' }, [
      h('div', { display: 'flex', alignItems: 'center', gap: 16, fontSize: 34, fontWeight: 600, letterSpacing: '-0.03em' }, [mark, 'DesignHub']),
      h('div', { display: 'flex', fontFamily: 'GeistMono', fontSize: 22, color: colors.faint }, `v${version}`),
    ]),
    h('div', { display: 'flex', flexDirection: 'column' }, [
      h('div', { display: 'flex', fontSize: 26, fontWeight: 600, color: colors.accent, letterSpacing: '0.02em', textTransform: 'uppercase' }, kicker),
      h('div', { display: 'flex', marginTop: 16, fontSize: title.length > 40 ? 64 : 76, lineHeight: 1.05, fontWeight: 600, letterSpacing: '-0.04em', maxWidth: 1000 }, title),
      description ? h('div', { display: 'flex', marginTop: 24, fontSize: 28, lineHeight: 1.35, color: colors.muted, maxWidth: 960 }, description.length > 150 ? `${description.slice(0, 147)}…` : description) : null,
    ].filter(Boolean)),
    h('div', { display: 'flex', alignItems: 'center', gap: 12, fontFamily: 'GeistMono', fontSize: 22, color: colors.faint }, [
      h('div', { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent }, []), 'designhub.bezdock.com',
    ]),
  ]);
  const svg = await satori(card, { width: 1200, height: 630, fonts: FONTS });
  return new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng();
}
