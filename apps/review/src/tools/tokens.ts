// /tools/tokens: check a token file against DTCG 2025.10 and convert older formats. Runs entirely in the browser.
import { checkTokenFile, convertTokens, parseJson } from '@designhub/format/core';
import { importLink } from '../lib/importLink';
import { $ } from './dom';

const EXAMPLE = {
  global: {
    colors: {
      brandBlue: { value: '#3366ff', type: 'color' },
      onBrand: { value: 'rgba(255, 255, 255, 0.92)', type: 'color', description: 'Text on the brand color' },
      link: { value: '{global.colors.brandBlue}', type: 'color' },
    },
    spacing: { sm: { value: '8', type: 'spacing' }, md: { value: '16px', type: 'spacing' } },
    body: { value: { fontFamily: 'Inter, sans-serif', fontWeight: 'Regular', fontSize: '16', lineHeight: '150%' }, type: 'typography' },
    cardShadow: { value: { x: '0', y: '2', blur: '8', spread: '0', color: '#0000001f', type: 'dropShadow' }, type: 'boxShadow' },
  },
  $themes: [],
  $metadata: { tokenSetOrder: ['global'] },
};

const input = $<HTMLTextAreaElement>('#input');
let downloadUrl: string | undefined;

function list(sel: string, box: string, lines: string[]) {
  $(box).hidden = lines.length === 0;
  $(sel).replaceChildren(...lines.map((l) => Object.assign(document.createElement('li'), { textContent: l })));
}

function check() {
  const text = input.value.trim();
  const result = $('#result');
  if (!text) { result.hidden = true; return; }
  result.hidden = false;
  const summary = $('#summary');
  const parsed = parseJson(text);
  if (parsed.error) {
    const at = parsed.error.line ? ` on line ${parsed.error.line}, column ${parsed.error.column}` : '';
    summary.textContent = `This isn't valid JSON${at}, so nothing was checked.`;
    summary.className = 'summary fail';
    for (const b of ['#problems-box', '#changes-box', '#notes-box', '#output-box']) $(b).hidden = true;
    return;
  }
  if (!parsed.json || typeof parsed.json !== 'object' || Array.isArray(parsed.json)) {
    summary.textContent = 'A token file is a JSON object of groups and tokens.';
    summary.className = 'summary fail';
    for (const b of ['#problems-box', '#changes-box', '#notes-box', '#output-box']) $(b).hidden = true;
    return;
  }
  const conv = convertTokens(parsed.json as Record<string, unknown>);
  const { violations, tokens } = checkTokenFile(conv.json);
  const errors = violations.filter((v) => v.severity === 'error').length;
  const warnings = violations.length - errors;
  const changed = conv.changes.length > 0;
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  summary.textContent = tokens === 0
    ? 'No tokens found. A token is an object with a $value (or a value, in older formats).'
    : errors
      ? `${plural(tokens, 'token')}, ${plural(errors, 'problem')}${warnings ? ` and ${plural(warnings, 'warning')}` : ''}${changed ? ' after converting' : ''}.`
      : `${plural(tokens, 'token')}, and ${changed ? 'the converted file follows' : 'the file follows'} DTCG${warnings ? `, with ${plural(warnings, 'warning')}` : ''}.`;
  summary.className = `summary ${errors || tokens === 0 ? 'fail' : 'pass'}`;
  list('#problems', '#problems-box', violations.map((v) => `${v.severity === 'warn' ? 'Warning: ' : ''}${v.msg}${v.fix ? `. Fix: ${v.fix}` : ''}`));
  list('#changes', '#changes-box', conv.changes);
  list('#notes', '#notes-box', conv.notes);

  const out = `${JSON.stringify(conv.json, null, 2)}\n`;
  $('#output-box').hidden = tokens === 0;
  $('#output').textContent = out;
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = URL.createObjectURL(new Blob([out], { type: 'application/json' }));
  $<HTMLAnchorElement>('#download').href = downloadUrl;
  const link = importLink(conv.json);
  const demo = $<HTMLAnchorElement>('#to-demo');
  demo.hidden = !link;
  $('#too-big').hidden = !!link;
  if (link) demo.href = link;
}

$('#tokens-form').addEventListener('submit', (e) => { e.preventDefault(); check(); });
let timer: number | undefined;
input.addEventListener('input', () => { clearTimeout(timer); timer = window.setTimeout(check, 300); });
$('#example').addEventListener('click', () => { input.value = JSON.stringify(EXAMPLE, null, 2); check(); });
$<HTMLInputElement>('#file').addEventListener('change', async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  input.value = await f.text();
  check();
});
$('#copy').addEventListener('click', async () => {
  const b = $('#copy');
  try { await navigator.clipboard.writeText($('#output').textContent ?? ''); b.textContent = 'Copied'; }
  catch { b.textContent = 'Select the text to copy it'; }
  setTimeout(() => { b.textContent = 'Copy'; }, 2000);
});
