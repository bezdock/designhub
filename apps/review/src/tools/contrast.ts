// /tools/contrast: APCA and WCAG 2 contrast for a text color on a background. Runs entirely in the browser.
import { type ColorValue, contrast, dtcgColor, flatten, hexOf, THRESHOLDS } from '@designhub/format/core';
import { importLink } from '../lib/importLink';
import { $, setColor } from './dom';

const USES = [
  { size: 'body', label: 'Body text' },
  { size: 'large', label: 'Large text' },
  { size: 'ui', label: 'Icons, borders, focus rings' },
] as const;

const fg = $<HTMLInputElement>('#fg');
const bg = $<HTMLInputElement>('#bg');
const fgPick = $<HTMLInputElement>('#fg-pick');
const bgPick = $<HTMLInputElement>('#bg-pick');

// A shared link opens on its own colors.
const q = new URLSearchParams(location.search);
if (q.get('text')) fg.value = q.get('text')!;
if (q.get('bg')) bg.value = q.get('bg')!;

function render() {
  const text = dtcgColor(fg.value) as ColorValue | undefined;
  const surface = dtcgColor(bg.value) as ColorValue | undefined;
  const error = $('#error');
  const result = $('#result');
  if (!text || !surface) {
    error.textContent = `${!text ? 'The text color' : 'The background color'} isn't a color this checker can read. Try a hex value like #1a1a1a.`;
    error.hidden = false;
    result.hidden = true;
    return;
  }
  error.hidden = true;
  result.hidden = false;
  // A see-through background sits on white here; a see-through text color is blended onto the background.
  const bgHex = (surface.alpha ?? 1) < 1 ? flatten(surface, '#ffffff') : hexOf(surface);
  const fgHex = flatten(text, bgHex);
  fgPick.value = fgHex;
  bgPick.value = bgHex;
  const { lc, wcag } = contrast(fgHex, bgHex);

  const preview = $('#preview');
  setColor(preview, fgHex, bgHex);
  $('#lc').textContent = `Lc ${lc}`;
  $('#polarity').textContent = luminance(fgHex) < luminance(bgHex) ? 'dark text on a light background' : 'light text on a dark background';
  $('#wcag').textContent = `${wcag}:1`;

  const rows = $('#rows');
  rows.replaceChildren(...USES.map(({ size, label }) => {
    const min = THRESHOLDS[size];
    const ok = lc >= min.lc && wcag >= min.wcag;
    const tr = document.createElement('tr');
    const cells = [label, `Lc ${min.lc} and ${min.wcag}:1`, ok ? 'Pass' : lc >= min.lc ? 'Fails WCAG 2' : wcag >= min.wcag ? 'Fails APCA' : 'Fails both'];
    for (const [i, c] of cells.entries()) {
      const td = document.createElement(i === 0 ? 'th' : 'td');
      if (i === 0) td.scope = 'row';
      td.textContent = c;
      if (i === 2) td.className = ok ? 'pass' : 'fail';
      tr.append(td);
    }
    return tr;
  }));

  // The demo gets a two-token file with this pair, checked like any other change in its sample pull request.
  const link = importLink({
    $extensions: { designhub: { status: 'in_review', by: 'agent', pairs: [['color.text', 'color.surface']] } },
    color: { $type: 'color', text: { $value: text }, surface: { $value: surface } },
  });
  $<HTMLAnchorElement>('#to-demo').href = link ?? '/app?demo';

  const url = new URL(location.href);
  url.searchParams.set('text', fg.value.trim());
  url.searchParams.set('bg', bg.value.trim());
  history.replaceState(null, '', url);
}

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
}

fg.addEventListener('input', render);
bg.addEventListener('input', render);
fgPick.addEventListener('input', () => { fg.value = fgPick.value; render(); });
bgPick.addEventListener('input', () => { bg.value = bgPick.value; render(); });
$('#swap').addEventListener('click', () => { [fg.value, bg.value] = [bg.value, fg.value]; render(); });
$('#pair').addEventListener('submit', (e) => e.preventDefault());
render();
