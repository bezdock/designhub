import { applyDecision, buildManifest, checkCode, codeContext, contrast, decisionChanges, formatViolation, parseDesign, reviewItems } from '@designhub/format/core';
import { fixtureFiles } from '../lib/demo';
import { hex, resolveCss, themeSets } from '../lib/model';
import { surfaceOf } from './previews';

import { FIXED, PAGE, RAW, TOKEN } from './story-consts';

export { TOKEN };

/**
 * The landing's story: Ledgerline plus the token the agent proposes, the approval, and what that approval writes.
 * Computed with the real format library, then frozen into story.json so the landing ships none of it.
 * test/story.test.ts fails when story.json drifts; regenerate with `UPDATE=1 pnpm vitest run apps/review/test/story.test.ts`.
 */
export function computeStory() {
  const { files } = fixtureFiles();
  const colorFile = JSON.parse(files['design/tokens/color.tokens.json']!);
  colorFile.color.status = { overdue: { $value: '{color.clay.600}', $description: 'Overdue badge text on ledger rows', $extensions: { designhub: { status: 'in_review', by: 'agent' } } } };
  const head = { ...files, 'design/tokens/color.tokens.json': `${JSON.stringify(colorFile, null, 2)}\n` };
  const base = parseDesign(files);
  // the PreToolUse hook's reason, as plugin/src/hook.ts builds it
  const hook = checkCode(PAGE, RAW, codeContext(base)).map((v) => formatViolation({ ...v, path: `${v.path} (new text)` }));
  const design = parseDesign(head);
  const item = reviewItems(design).find((i) => i.token === TOKEN)!;
  const after = applyDecision(head, item, { action: 'approve' }, 'you', '2026-11-30');
  const written = Object.keys(decisionChanges(head, after)).sort();
  const approved = parseDesign(after);
  const check = checkCode(PAGE, FIXED, codeContext(approved)).map(formatViolation);
  const rev = { proposed: buildManifest(design).rev, approved: buildManifest(approved).rev };
  const themes = themeSets(design).map(({ theme, set }) => {
    const fg = resolveCss(set, TOKEN);
    const bg = resolveCss(set, 'color.surface.default');
    const c = fg?.type === 'color' && bg?.type === 'color' ? contrast(hex(fg.value), hex(bg.value)) : undefined;
    return { theme, css: fg?.css ?? '', text: fg?.text ?? '', surface: surfaceOf(set, theme === 'dark'), lc: c ? Math.abs(c.lc) : 0, wcag: c?.wcag ?? 0, bg: bg?.css ?? '' };
  });
  return JSON.parse(JSON.stringify({ item, written, themes, hook, check, rev, manifest: files['design/manifest.json']!.trim() }));
}
