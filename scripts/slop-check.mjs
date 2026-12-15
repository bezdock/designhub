// Fails on writing that reads as machine-generated, in every tracked text file: em dashes, stock hype words and filler
// phrases, and emoji used as bullets or decoration in docs. Run with `pnpm lint`; CI runs it on every PR.
// A line that must keep a match (a quoted example, say) can end with `slop-ok`.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const SKIP = /(^|\/)(pnpm-lock\.yaml|dist\/|node_modules\/)|\.(png|jpe?g|gif|webp|ico|woff2?|ttf|pdf|webm|mp4)$/;
const PROSE = /\.(md|html|txt|tsx)$/;

const WORDS = [
  'seamless(ly)?', 'leverag(e|es|ed|ing)', 'supercharg(e|es|ed|ing)', 'effortless(ly)?', 'cutting[- ]edge',
  'game[- ]chang(er|ing)', 'revolutioni[sz](e|es|ing)', 'unleash(es|ing)?', 'elevate[sd]?', 'delv(e|es|ing)',
  'world[- ]class', 'best[- ]in[- ]class', 'next[- ]level', 'blazing(ly)?[- ]fast', 'empower(s|ing)?',
  'unlock(s|ing)? the', 'in today.s', 'it.s worth noting', 'needless to say', 'whether you.re', 'look no further',
  'dive (deep|into)', 'deep dive', 'robust and', 'powerful and', 'not just .{1,40}, (it|but)',
];
const PHRASE = new RegExp(`\\b(${WORDS.join('|')})\\b`, 'i');
const EMOJI = /\p{Extended_Pictographic}/u;
// Glyphs the docs and CLI really use: the Claude Code transcript markers, arrows, check marks.
const ALLOWED_GLYPHS = /[●⎿✓✗→←↑↓©®™]/gu;

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter((f) => f && !SKIP.test(f));
const problems = [];
for (const file of files) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch { continue; }
  if (text.includes('\0')) continue;
  text.split('\n').forEach((line, i) => {
    if (/slop-ok( -->)?\s*$/.test(line)) return;
    const at = `${file}:${i + 1}`;
    if (line.includes('\u2014')) problems.push(`${at}  em dash: use a comma, colon, period or parentheses`);
    if (!PROSE.test(file)) return;
    const m = PHRASE.exec(line);
    if (m) problems.push(`${at}  "${m[0]}": say the concrete thing instead`);
    if (file.endsWith('.md') && EMOJI.test(line.replace(ALLOWED_GLYPHS, ''))) problems.push(`${at}  emoji in docs`);
  });
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} slop finding(s). See CONTRIBUTING.md, "Writing".`);
  process.exit(1);
}
console.log(`slop-check: ${files.length} files clean`);
