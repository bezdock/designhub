import { applyDecision, contrast, decisionChanges, parseDesign, reviewItems } from '@designhub/format/core';
import { fixtureFiles } from '../lib/demo';
import { hex, resolveCss, themeSets } from '../lib/model';
import { surfaceOf } from './previews';

/** Background lightness steps for the contrast tile. */
const STEPS_L = [0.42, 0.55, 0.66, 0.5];

export const TOKEN = 'color.status.overdue';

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
  const design = parseDesign(head);
  const item = reviewItems(design).find((i) => i.token === TOKEN)!;
  const after = applyDecision(head, item, { action: 'approve' }, 'you', '2026-11-30');
  const written = Object.keys(decisionChanges(head, after)).sort();
  const themes = themeSets(design).map(({ theme, set }) => {
    const fg = resolveCss(set, TOKEN);
    const bg = resolveCss(set, 'color.surface.default');
    const c = fg?.type === 'color' && bg?.type === 'color' ? contrast(hex(fg.value), hex(bg.value)) : undefined;
    return { theme, css: fg?.css ?? '', text: fg?.text ?? '', surface: surfaceOf(set, theme === 'dark'), lc: c ? Math.abs(c.lc) : 0, wcag: c?.wcag ?? 0, bg: bg?.css ?? '' };
  });
  const ink = hex({ colorSpace: 'oklch', components: [0.99, 0.003, 90] });
  const steps = STEPS_L.map((l) => {
    const bg = hex({ colorSpace: 'oklch', components: [l, 0.14, 45] });
    const c = contrast(ink, bg);
    return { l, bg, fg: ink, lc: Math.round(Math.abs(c.lc) * 10) / 10, wcag: Math.round(c.wcag * 100) / 100 };
  });
  return JSON.parse(JSON.stringify({ contrast: steps, item, written, themes, manifest: files['design/manifest.json']!.trim() }));
}
