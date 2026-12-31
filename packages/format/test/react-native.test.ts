import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyDecision, buildDesign, checkCode, checkPaths, codeContext, extractValues, itemContent, loadDesign, parseDesign, propose, readDesignFiles, reviewItems, tokensTs, validateDesign } from '../src/index.js';
import { FIXTURE, fixtureCopy, readJson } from './helpers.js';

const TYPE = 'design/tokens/type.tokens.json';
const target = (root: string, t: string | null = 'react-native') => propose(root, { kind: 'manifest', name: 'manifest', content: { target: t }, reason: 'app' });
function nativeCopy(): string {
  const root = fixtureCopy();
  expect(target(root).ok).toBe(true);
  return root;
}
const faces = (f: Record<string, string>) => ({ kind: 'tokens' as const, name: 'type', reason: 'fonts the app loads', content: { type: { family: { sans: { $extensions: { designhub: { faces: f } } } } } } });

/** The generated file's exports, evaluated. */
function load(ts: string): Record<string, any> {
  const js = ts.replace(/^export type .*$/gm, '').replace(/ as const;/g, ';').replace(/^export const (\w+) =/gm, 'out.$1 =');
  return new Function(`const out = {};\n${js}\nreturn out;`)() as Record<string, any>;
}

describe('the react-native target', () => {
  it('is set through the manifest, checked, and removed with null', () => {
    const root = nativeCopy();
    expect(readJson(root, 'design/manifest.json').target).toBe('react-native');
    expect(checkPaths(root)).toEqual([]);
    expect(target(root, 'flutter').ok).toBe(false);
    expect(target(root, null).ok).toBe(true);
    expect(readJson(root, 'design/manifest.json')).not.toHaveProperty('target');
    expect(tokensTs(loadDesign(root))).toBe(tokensTs(loadDesign(FIXTURE)));
  });
  it('is suggested when the stack is React Native', () => {
    const files = readDesignFiles(FIXTURE);
    const m = JSON.parse(files['design/manifest.json']!);
    const rules = (stack: string, extra = {}) => validateDesign(parseDesign({ ...files, 'design/manifest.json': JSON.stringify({ ...m, stack, ...extra }) }, { exists: () => true }), { drift: false }).map((v) => `${v.rule} ${v.severity}`);
    expect(rules('react-native-expo')).toEqual(['manifest-target warn']);
    expect(rules('react-native-expo', { target: 'react-native' })).toEqual([]);
    expect(rules('react-tailwind4')).toEqual([]);
  });
});

describe('tokens.ts for React Native', () => {
  it('holds numbers, hex colors per theme and text styles', () => {
    const root = nativeCopy();
    const t = load(tokensTs(loadDesign(root)));
    expect(JSON.stringify(t)).not.toContain('var(');
    expect(t.color.light.textDefault).toBe('#0b121a');
    expect(t.color.dark.textDefault).not.toBe(t.color.light.textDefault);
    expect(t.color.light).not.toHaveProperty('ink950'); // primitives stay out when there are semantic colors
    expect(t.space[4]).toBe(16);
    expect(t.motion.durationFast).toBe(120);
    expect(t.motion.easeStandard).toEqual([0.2, 0, 0, 1]);
    expect(t.motion.transitionPush).toEqual({ duration: 200, easing: [0.2, 0, 0, 1] });
    expect(t.type.labelMd).toEqual({ fontFamily: 'IBM Plex Sans', fontWeight: '500', fontSize: 14, lineHeight: 17, letterSpacing: 0.1 });
  });
  it('keeps rem, seconds, alpha, shadows, gradients and awkward names', () => {
    const c = (alpha?: number) => ({ colorSpace: 'srgb', components: [1, 0.4, 0], ...(alpha === undefined ? {} : { alpha }) });
    const d = (value: number, unit = 'px') => ({ value, unit });
    const t = load(tokensTs(parseDesign({
      'design/manifest.json': JSON.stringify({ target: 'react-native' }),
      'design/tokens/a.tokens.json': JSON.stringify({
        color: { $type: 'color', brand: { $value: c() }, veil: { $value: c(0.5) } },
        switch: { $type: 'dimension', '1-5': { $value: d(6) }, '15': { $value: d(1.25, 'rem') }, 'x-y-z': { $value: d(1) } },
        time: { $type: 'duration', slow: { $value: d(0.4, 's') } },
        lift: { $type: 'shadow', card: { $value: { color: '{color.veil}', offsetX: d(0), offsetY: d(4), blur: d(12), spread: d(0) } } },
        fade: { $type: 'gradient', top: { $value: [{ color: '{color.brand}', position: 0 }, { color: '{color.veil}', position: 1 }], $extensions: { designhub: { angle: 90 } } } },
        $extensions: { designhub: { status: 'draft', by: 'agent' } },
      }),
    })));
    expect(t.color).toEqual({ brand: '#ff6600', veil: '#ff660080' });
    expect(t._switch).toEqual({ '1_5': 6, 15: 20, xYZ: 1 });
    expect(t.time).toEqual({ slow: 400 });
    expect(t.lift.card).toBe('0px 4px 12px 0px #ff660080');
    expect(t.fade.top).toEqual({ colors: ['#ff6600', '#ff660080'], locations: [0, 1], angle: 90 });
  });
});

describe('font names per weight', () => {
  const plex = { 400: 'IBMPlexSans_400Regular', 500: 'IBMPlexSans_500Medium', 600: 'IBMPlexSans_600SemiBold', 700: 'IBMPlexSans_700Bold' };
  it('name the font in each text style instead of a weight', () => {
    const root = nativeCopy();
    expect(propose(root, faces(plex))).toMatchObject({ ok: true });
    const t = load(tokensTs(loadDesign(root)));
    expect(t.type.familySans).toEqual(plex);
    expect(t.type.labelMd).toEqual({ fontFamily: 'IBMPlexSans_500Medium', fontSize: 14, lineHeight: 17, letterSpacing: 0.1 });
  });
  it('must cover every weight a text style uses', () => {
    const root = nativeCopy();
    const r = propose(root, faces({ 400: 'IBMPlexSans_400Regular' }));
    expect(r.ok).toBe(false);
    expect(r.violations.find((v) => v.rule === 'font-face')?.msg).toMatch(/type\.\S+ uses weight \d00, and type\.family\.sans has no font for it \(400\)/);
    expect(propose(root, faces({ bold: 'X' })).violations.map((v) => v.rule)).toContain('font-face');
  });
  it('count as reviewed content and survive approval', () => {
    const root = nativeCopy();
    propose(root, faces(plex));
    const files = readDesignFiles(root);
    const item = reviewItems(parseDesign(files)).find((i) => i.path === TYPE && i.token === 'type.family.sans') ?? reviewItems(parseDesign(files)).find((i) => i.path === TYPE)!;
    const after = applyDecision(files, item, { action: 'approve' }, 'akhiakl', '2026-12-31');
    expect(JSON.parse(after[TYPE]!).type.family.sans.$extensions.designhub.faces).toEqual(plex);
    expect(itemContent(files, item)).not.toBe(itemContent(readDesignFiles(FIXTURE), item));
  });
});

describe('code check for React Native', () => {
  const root = nativeCopy();
  mkdirSync(join(root, 'app/parts'), { recursive: true });
  const lines = (name: string, src: string) => { writeFileSync(join(root, name), src); return checkPaths(root, [name]).map((v) => `${v.line} ${v.rule} ${v.msg}${v.fix ? ` -> ${v.fix}` : ''}`); };

  it('finds typed numbers and hex colors, and names the token', () => {
    expect(lines('app/A.tsx', [
      "import { View } from 'react-native';",
      "const s = { paddingTop: 17, gap: compact ? 8 : 12, marginLeft: -20 };",
      "const t = { fontSize: 14, lineHeight: 20, letterSpacing: 0.2 };",
      "const r = { borderTopLeftRadius: 9, bottom: insets.bottom + 24 };",
      "opacity.value = withTiming(1, { duration: 300 });",
      "const e = FadeIn.duration(200);",
      "const c = { color: '#0b121a' };",
    ].join('\n'))).toEqual([
      '2 hardcoded-spacing paddingTop: 17 -> space[4]',
      '2 hardcoded-spacing gap: 8 -> space[2]',
      '2 hardcoded-spacing gap: 12 -> space[3]',
      '2 hardcoded-spacing marginLeft: 20 -> space[4]',
      expect.stringMatching(/^3 hardcoded-font-size fontSize: 14 -> \.\.\.type\.\w+$/),
      '3 hardcoded-line-height lineHeight: 20 -> it comes with the text style',
      '3 hardcoded-letter-spacing letterSpacing: 0.2 -> it comes with the text style',
      expect.stringMatching(/^4 hardcoded-radius borderTopLeftRadius: 9 -> radius\.\w+$/),
      expect.stringMatching(/^5 hardcoded-duration duration: 300 -> motion\.duration\w+$/),
      expect.stringMatching(/^6 hardcoded-duration duration: 200 -> motion\.duration\w+$/),
      '7 hardcoded-color #0b121a -> color[theme].textDefault',
    ]);
  });
  it('leaves tokens, factors, hairlines, text and ignored lines alone', () => {
    expect(lines('app/B.tsx', [
      "const s = { padding: space[4], gap: space.inset * 2, margin: 0, borderRadius: radius.full, marginTop: 1 };",
      "const w = { width: '100%', height: 16, flex: 1, borderWidth: 2 };",
      "// paddingTop: 18",
      "const p = { paddingTop: space[3] }; // was 18",
      "type P = { gap: number; label: 'padding: 18' };",
      "/* designhub-ignore-next-line[hardcoded-spacing]: matches the ring drawing */",
      "const q = { paddingTop: 18 };",
    ].join('\n'))).toEqual([]);
  });
  it('checks sizes only when the system has size tokens', () => {
    const src = "const s = { height: big ? 56 : size.control, width: 16, minHeight: 90 };\n";
    expect(lines('app/C.tsx', src)).toEqual([expect.stringMatching(/^1 hardcoded-size height: 56 -> size\.\w+$/), expect.stringMatching(/^1 hardcoded-size minHeight: 90 -> size\.\w+$/)]);
    const none = parseDesign({ 'design/manifest.json': JSON.stringify({ target: 'react-native' }) });
    expect(checkCode('app/C.tsx', src, codeContext(none))).toEqual([]);
  });
  it('reads .ts files that style views, not ones that hold data', () => {
    expect(lines('app/parts/styles.ts', "import { StyleSheet } from 'react-native';\nexport const s = StyleSheet.create({ a: { padding: 18 } });")).toHaveLength(1);
    expect(lines('app/parts/profile.ts', 'export const me = { gap: 18, note: "#ffffff" };')).toEqual([]);
  });
  it('takes a folder', () => {
    expect(new Set(checkPaths(root, ['app']).map((v) => v.path))).toEqual(new Set(['app/A.tsx', 'app/C.tsx', 'app/parts/styles.ts']));
    expect(checkPaths(root, ['app/parts/']).map((v) => v.path)).toEqual(['app/parts/styles.ts']);
  });
  it('does not touch web projects', () => {
    const web = fixtureCopy();
    writeFileSync(join(web, 'src/N.tsx'), "import { View } from 'react-native';\nconst s = { paddingTop: 18, fontSize: 14 };\n");
    writeFileSync(join(web, 'src/n.ts'), "import { View } from 'react-native';\nconst s = { color: '#fff' };\n");
    expect(checkPaths(web, ['src/N.tsx', 'src/n.ts'])).toEqual([]);
  });
  it('counts typed numbers when bootstrapping from an app', () => {
    const ex = extractValues(["import { View } from 'react-native';\nconst s = { padding: 18, margin: 18, fontSize: 15 };\n", 'const s = { padding: 99 };']);
    expect(ex.spacing).toEqual([['18', 2]]);
    expect(ex.fontSizes).toEqual([['15', 1]]);
  });
  it('builds an up-to-date tokens.ts', () => {
    const r = nativeCopy();
    expect(buildDesign(r).changed).toEqual([]);
  });
});
