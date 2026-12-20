import { buildManifest, checkCode, codeContext, contrast, formatViolation, parseDesign } from '@designhub/format/core';
import { fixtureFiles } from '../lib/demo';
import { hex, resolveCss, themeSets } from '../lib/model';
import { LINE, PAGE, TOKEN } from './story-consts';

/**
 * The landing's numbers for the sample repo (Ledgerline): what the edit hook says to each value the agent tries,
 * and the contrast of the screens' text in each theme. Computed with the real format library, then frozen into
 * story.json so the landing ships none of it.
 * test/story.test.ts fails when story.json drifts; regenerate with `UPDATE=1 pnpm vitest run apps/review/test/story.test.ts`.
 */
export function computeStory() {
  const design = parseDesign(fixtureFiles().files);
  const ctx = codeContext(design);
  const sets = themeSets(design);
  const light = sets.find((s) => s.theme === 'light')!.set;
  const primary = hex(resolveCss(light, TOKEN)!.value as string);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(primary.slice(i, i + 2), 16));
  // the PreToolUse hook's reason, as plugin/src/hook.ts builds it
  const guard = [primary, `rgb(${r}, ${g}, ${b})`, `var(--color-${TOKEN.split('.').slice(1).join('-')})`].map((value) => ({
    value,
    hook: checkCode(PAGE, LINE.replace('$', value), ctx).map((v) => formatViolation({ ...v, path: `${v.path} (new text)` })),
  }));
  const pairs = [['color.text.default', 'color.surface.default'], ['color.text.on-action', 'color.action.primary'], ['color.text.muted', 'color.surface.default']];
  const themes = sets.map(({ theme, set }) => ({
    theme,
    primary: resolveCss(set, TOKEN)?.text ?? '',
    pairs: pairs.map(([fg, bg]) => {
      const c = contrast(hex(resolveCss(set, fg!)!.value as string), hex(resolveCss(set, bg!)!.value as string));
      return { fg, bg, lc: Math.round(Math.abs(c.lc)), wcag: Number(c.wcag.toFixed(1)) };
    }),
  }));
  // the callouts on the design/ cloud, one per layer, read from the sample's files
  const files = design.files;
  const status = (path: string) => /^\s*status (\w+)/m.exec(files[path] ?? '')?.[1] ?? '';
  const flow = design.flows.find((f) => f.name === 'onboarding')?.data;
  const cloud = [
    { kind: 'Token', name: TOKEN, value: themes.find((t) => t.theme === 'light')!.primary, layer: 0 },
    { kind: 'Icon', name: 'design/icons', value: `${design.icons.length} SVGs`, layer: 1 },
    { kind: 'Component', name: 'button', value: String(buildManifest(design).components.button), layer: 2 },
    { kind: 'Screen', name: 'ledger.screen', value: status('design/screens/ledger.screen'), layer: 3 },
    { kind: 'Flow', name: 'onboarding', value: `${flow?.nodes.length ?? 0} screens`, layer: 4 },
  ];
  return JSON.parse(JSON.stringify({ guard, themes, cloud }));
}
