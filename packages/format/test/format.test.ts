import { createHash } from 'node:crypto';
import { buildOutputs, contrastMargins, GENERATOR_VERSION, pairContrast, parseDesign, readDesignFiles } from '../src/index.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildManifest, checkPaths, checkSvg, contrast, designMd, find, flattenFile, formatValue, generatedDrift, loadDesign,
  MANIFEST_MAX_BYTES, manifestJson, parseContractKey, resolveToken, tokenSet, validateDesign,
} from '../src/index.js';
import { findIgnores } from '../src/index.js';
import { FIXTURE, fixtureCopy, readJson, writeJson } from './helpers.js';

const errors = (vs: { severity: string }[]) => vs.filter((v) => v.severity === 'error');

describe('fixture', () => {
  const design = loadDesign(FIXTURE);
  it('validates with no errors or warnings', () => {
    expect(validateDesign(design)).toEqual([]);
  });
  it('has up-to-date generated files', () => {
    expect(generatedDrift(design)).toEqual([]);
  });
  it('manifest is tiny and matches the committed file', () => {
    const m = buildManifest(design);
    const json = manifestJson(m);
    expect(Buffer.byteLength(json)).toBeLessThan(MANIFEST_MAX_BYTES / 2);
    expect(readFileSync(join(FIXTURE, 'design/manifest.json'), 'utf8').trim()).toBe(json);
    expect(m).toMatchObject({ themes: ['light', 'dark'], icons: 7, flows: ['onboarding'], rejected: 1, screens: { draft: 1, in_review: 9 }, comments: 1, questions: 1 });
    expect(m.components).toEqual({ button: 'approved', card: 'draft', cta: 'in_review', input: 'in_review', 'list-row': 'in_review' });
    expect(m.pending).toBe(12);
  });
});

describe('tokens', () => {
  const design = loadDesign(FIXTURE);
  it('inherits group $type and per-token status', () => {
    const color = design.tokenFiles.find((f) => f.group === 'color')!;
    const ts = flattenFile(color);
    const clay = ts.find((t) => t.name === 'color.clay.600')!;
    expect(clay.type).toBe('color');
    expect(clay.status).toBe('in_review');
    expect(ts.find((t) => t.name === 'color.ink.950')!.status).toBe('approved');
  });
  it('resolves aliases per theme', () => {
    const light = resolveToken(tokenSet(design, 'light'), 'color.text.default');
    const dark = resolveToken(tokenSet(design, 'dark'), 'color.text.default');
    expect(formatValue('color', light.value)).toBe('oklch(18% 0.02 250)');
    expect(formatValue('color', dark.value)).toBe('oklch(98.5% 0.003 90)');
  });
  it('resolves composite aliases', () => {
    const r = resolveToken(tokenSet(design), 'type.label.md');
    expect(formatValue('typography', r.value)).toBe('500 14px/1.2 "IBM Plex Sans", system-ui, sans-serif ls=0.1px');
  });
  it('detects cycles and unknown targets', () => {
    const root = fixtureCopy();
    const p = 'design/tokens/space.tokens.json';
    const j = readJson(root, p);
    j.space.a = { $value: '{space.b}' };
    j.space.b = { $value: '{space.a}' };
    j.space.c = { $value: '{space.nope}' };
    writeJson(root, p, j);
    const msgs = errors(validateDesign(loadDesign(root), { drift: false })).map((v) => v.msg).join('\n');
    expect(msgs).toMatch(/alias cycle/);
    expect(msgs).toMatch(/unknown token \{space\.nope\}/);
  });
  it('rejects bad values and unknown types', () => {
    const root = fixtureCopy();
    const p = 'design/tokens/space.tokens.json';
    const j = readJson(root, p);
    j.space.bad = { $value: { value: 4, unit: 'vh' } };
    j.space.Upper = { $value: { value: 4, unit: 'px' } };
    writeJson(root, p, j);
    const rules = errors(validateDesign(loadDesign(root), { drift: false })).map((v) => v.rule);
    expect(rules).toContain('token-value');
    expect(rules).toContain('token-name');
  });
  it('requires theme parity', () => {
    const root = fixtureCopy();
    const p = 'design/tokens/themes/dark.tokens.json';
    const j = readJson(root, p);
    delete j.color.danger;
    writeJson(root, p, j);
    const vs = validateDesign(loadDesign(root), { drift: false });
    expect(vs.some((v) => v.rule === 'theme-parity' && v.msg.includes('color.danger'))).toBe(true);
  });
});

describe('one mistake, one finding', () => {
  const check = (root: string) => errors(validateDesign(loadDesign(root), { drift: false })) as { path: string; rule: string; msg: string }[];
  const edit = (p: string, f: (j: any) => void) => { const root = fixtureCopy(); const j = readJson(root, p); f(j); writeJson(root, p, j); return check(root); };
  const COLOR = 'design/tokens/color.tokens.json';

  it('reports a broken alias on the token that holds it, not on everything that leads to it', () => {
    const vs = edit(COLOR, (j) => { j.color.ink['950'] = { $value: '{color.nope}' }; });
    expect(vs).toEqual([expect.objectContaining({ path: COLOR, rule: 'token-alias', msg: 'color.ink.950: unknown token {color.nope} (from color.ink.950)' })]);
  });
  it('reports a cycle once', () => {
    const vs = edit('design/tokens/space.tokens.json', (j) => { j.space.a = { $value: '{space.b}' }; j.space.b = { $value: '{space.a}' }; j.space.c = { $value: '{space.b}' }; });
    expect(vs.map((v) => v.msg)).toEqual(['space.a: alias cycle: space.a -> space.b -> space.a']);
  });
  it('reports a bad value once, without contrast findings made from it', () => {
    const vs = edit(COLOR, (j) => { j.color.ink['950'].$value = { colorSpace: 'okclh', components: [0.2, 0, 0] }; });
    expect(vs.map((v) => [v.path, v.rule])).toEqual([[COLOR, 'token-value']]);
  });
  it('reports only the file that is not JSON', () => {
    const root = fixtureCopy();
    writeFileSync(join(root, COLOR), '{ "color": { ');
    expect(checkPaths(root).filter((v) => v.severity === 'error').map((v) => [v.path, v.rule])).toEqual([[COLOR, 'json']]);
  });
  it('says what is wrong in a file\'s designhub block', () => {
    const vs = edit(COLOR, (j) => { j.$extensions.designhub.pairs = [['color.text.default']]; });
    expect(vs.find((v) => v.rule === 'status')?.msg).toMatch(/^invalid \$extensions\.designhub: pairs\.0/);
  });
});

describe('type scale', () => {
  const warns = (sizes: number[]) => {
    const type = Object.fromEntries(sizes.map((n, i) => [`s${i}`, { $value: { fontFamily: ['Karla'], fontWeight: 400, fontSize: { value: n, unit: 'px' }, lineHeight: 1.4 } }]));
    const d = parseDesign({ 'design/tokens/type.tokens.json': JSON.stringify({ type: { $type: 'typography', ...type }, $extensions: { designhub: { status: 'draft', by: 'agent' } } }) });
    return validateDesign(d, { drift: false }).some((v) => v.rule === 'type-scale');
  };
  it('accepts app and web scales, whose steps widen as they grow', () => {
    expect(warns([11, 12, 13, 15, 17, 20, 24, 30, 52, 76])).toBe(false); // a React Native app
    expect(warns([11, 12, 13, 15, 16, 17, 20, 22, 28, 34])).toBe(false); // iOS text styles
    expect(warns([11, 12, 14, 16, 22, 24, 28, 32, 36, 45, 57])).toBe(false); // Material 3
    expect(warns([12, 14, 16, 24, 32, 48, 64])).toBe(false);
    expect(warns([14, 16, 18, 24, 40])).toBe(false);
  });
  it('warns about a size squeezed in between two steps', () => {
    expect(warns([14, 18, 19, 25, 33])).toBe(true);
  });
});

describe('contrast', () => {
  it('computes APCA and WCAG', () => {
    const c = contrast('#000000', '#ffffff');
    expect(c.wcag).toBe(21);
    expect(c.lc).toBeGreaterThan(100);
  });
  it('flags failing declared pairs per theme', () => {
    const root = fixtureCopy();
    const p = 'design/tokens/themes/dark.tokens.json';
    const j = readJson(root, p);
    j.color.text.muted.$value = '{color.ink.700}';
    writeJson(root, p, j);
    const vs = validateDesign(loadDesign(root), { drift: false }).filter((v) => v.rule === 'contrast');
    expect(vs).toHaveLength(1);
    expect(vs[0]!.msg).toMatch(/color\.text\.muted on color\.surface\.default \[dark\]/);
  });
});

describe('contracts', () => {
  it('parses token keys', () => {
    expect(parseContractKey('primary.root.bg@hover')).toEqual({ variant: 'primary', part: 'root', prop: 'bg', state: 'hover' });
    expect(parseContractKey('label.type')).toEqual({ part: 'label', prop: 'type' });
    expect(parseContractKey('bad')).toBeUndefined();
  });
  it('enforces semantic tokens, anatomy, states and types', () => {
    const root = fixtureCopy();
    const p = 'design/components/button.contract.json';
    const j = readJson(root, p);
    j.tokens['root.bg'] = '{color.moss.600}';
    j.tokens['halo.bg'] = '{color.focus}';
    j.tokens['root.radius'] = '{color.focus}';
    j.states = j.states.filter((s: string) => s !== 'focus-visible');
    writeJson(root, p, j);
    const msgs = errors(validateDesign(loadDesign(root), { drift: false })).map((v) => `${v.rule}: ${v.msg}`);
    expect(msgs).toEqual(expect.arrayContaining([
      'contract-semantic: root.bg: {color.moss.600} is a primitive',
      'contract-key: "halo.bg": part "halo" not in anatomy',
      'contract-type: root.radius: expects dimension, {color.focus} is color',
      'contract-states: interactive component must define "focus-visible"',
    ]));
  });
  it('rejects agent approval', () => {
    const root = fixtureCopy();
    const p = 'design/components/input.contract.json';
    const j = readJson(root, p);
    j.$extensions.designhub = { status: 'approved', by: 'agent' };
    writeJson(root, p, j);
    expect(validateDesign(loadDesign(root), { drift: false }).map((v) => v.rule)).toContain('status-agent-approved');
  });
});

describe('icons', () => {
  const ok = readFileSync(join(FIXTURE, 'design/icons/check.svg'), 'utf8');
  it('accepts the fixture icon', () => expect(checkSvg('x.svg', ok)).toEqual([]));
  it('flags hardcoded color, size attrs, raster, missing metadata', () => {
    const bad = '<svg xmlns="http://www.w3.org/2000/svg" width="24" viewBox="0 0 16 16"><path fill="#000" d="M0 0"/><image href="data:image/png;base64,AA"/></svg>';
    expect(checkSvg('x.svg', bad).map((v) => v.rule).sort()).toEqual(['icon-color', 'icon-dimensions', 'icon-grid', 'icon-meta', 'icon-raster']);
  });
});

describe('code checks', () => {
  it('reports hardcoded values with token fixes, unknown and unapproved usage', () => {
    const vs = checkPaths(FIXTURE, ['src/components/Card.tsx']);
    const lines = vs.map((v) => `${v.line} ${v.rule} ${v.msg}${v.fix ? ` -> ${v.fix}` : ''}`);
    expect(lines).toEqual([
      '5 hardcoded-color #f4f4f5 -> var(--color-surface-raised)',
      '5 hardcoded-spacing 20px -> var(--space-4)',
      '5 hardcoded-radius 12px -> var(--radius-md)',
      '5 hardcoded-duration 300ms -> var(--motion-duration-base)',
      '6 hardcoded-font-size 18px -> use the type.body.md type token',
      '6 unknown-token --color-text-subtle -> check design_tokens for the right name',
      '7 token-unapproved motion.duration.base is in review -> ok behind a prototype flag only',
      '1 component-unapproved input is in_review',
    ]);
  });
  it('passes token-only code and honors designhub-ignore', () => {
    expect(checkPaths(FIXTURE, ['src/components/Button.tsx'])).toEqual([]);
    const root = fixtureCopy();
    writeFileSync(join(root, 'src/x.css'), '.a { color: #fff; } /* designhub-ignore: canvas API needs hex */\n.b { margin: 0; border: 1px solid var(--color-border-default); }\n');
    expect(checkPaths(root, ['src/x.css'])).toEqual([]);
    writeFileSync(join(root, 'src/y.css'), '/* designhub-ignore-file: renderer chrome for other projects */\n.a { color: #fff; padding: 13px; }\n');
    expect(checkPaths(root, ['src/y.css'])).toEqual([]);
    writeFileSync(join(root, 'src/z.css'), '/* designhub-ignore-file */\n.a { color: #fff; }\n');
    expect(checkPaths(root, ['src/z.css']).map((v) => v.rule)).toEqual(['ignore-reason']);
  });
  it('designhub-ignore needs a reason, and [rules] narrow what it skips', () => {
    const root = fixtureCopy();
    writeFileSync(join(root, 'src/x.css'), [
      '.a { color: #fff; } /* designhub-ignore */',
      '.b { color: #fff; padding: 13px; } /* designhub-ignore[hardcoded-color]: chart lib wants hex */',
      '/* designhub-ignore-next-line: third-party embed */',
      '.c { color: #000; }',
    ].join('\n'));
    expect(checkPaths(root, ['src/x.css']).map((v) => `${v.line} ${v.rule}`)).toEqual(['1 ignore-reason', '1 hardcoded-color', '2 hardcoded-spacing']);
    expect(findIgnores('x // designhub-ignore[a,b]: because reasons').at(0)).toMatchObject({ rules: ['a', 'b'], reason: 'because reasons' });
    expect(findIgnores('{/* designhub-ignore: fixed viewport */}').at(0)?.reason).toBe('fixed viewport');
  });
});

describe('find', () => {
  const design = loadDesign(FIXTURE);
  it('ranks name matches first', () => {
    const hits = find(design, 'button');
    expect(hits[0]!.line).toBe('component button (approved) Triggers an action. One primary per view.');
  });
  it('filters by status and kind', () => {
    expect(find(design, 'status:in_review kind:component').map((h) => h.name)).toEqual(['cta', 'input', 'list-row']);
    expect(find(design, 'settled').map((h) => h.name)).toEqual(['check']);
  });
});

describe('DESIGN.md', () => {
  it('includes only approved items in google design.md shape', () => {
    const md = designMd(loadDesign(FIXTURE));
    expect(md.startsWith('---\nversion: alpha\nname: Ledgerline\n')).toBe(true);
    expect(md).toContain('text-default: "#0b121a"');
    expect(md).toContain('backgroundColor: "{colors.action-primary}"');
    expect(md).not.toMatch(/^### card/m);
    expect(md).not.toMatch(/^### input/m);
    expect(md).toContain('## Components');
    expect(md).not.toContain('motion:\n'); // motion file is in review
  });
});

describe('manifest collapse', () => {
  it('collapses components to status counts above 25', () => {
    const root = fixtureCopy();
    const base = readJson(root, 'design/components/card.contract.json');
    for (let i = 0; i < 30; i++) writeJson(root, `design/components/c${i}.contract.json`, { ...base, name: `c${i}` });
    const m = buildManifest(loadDesign(root));
    expect(m.components).toEqual({ approved: 1, draft: 31, in_review: 3 });
    expect(Buffer.byteLength(manifestJson(m))).toBeLessThan(MANIFEST_MAX_BYTES);
  });
});

describe('generator version', () => {
  it('outputs are pinned to GENERATOR_VERSION: bump it when this hash changes', () => {
    const { files } = buildOutputs(parseDesign(readDesignFiles(FIXTURE)));
    const h = createHash('sha256').update(JSON.stringify(Object.entries(files).sort())).digest('hex').slice(0, 16);
    expect({ gen: GENERATOR_VERSION, h }).toEqual({ gen: 1, h: 'a77756574600888b' });
  });
  it('a manifest from another generator version is an error with a fix', () => {
    const files = readDesignFiles(FIXTURE);
    const m = JSON.parse(files['design/manifest.json']!);
    const vs = validateDesign(parseDesign({ ...files, 'design/manifest.json': JSON.stringify({ ...m, gen: 0 }) }, { exists: () => true }));
    expect(vs.find((v) => v.rule === 'generator-version')?.msg).toContain('this DesignHub is v1');
  });
});

describe('contrast pairs', () => {
  const c = (l: number, alpha?: number) => ({ $type: 'color', $value: { colorSpace: 'oklch', components: [l, 0, 0], ...(alpha !== undefined ? { alpha } : {}) } });
  const set = tokenSet(parseDesign({ 'design/tokens/color.tokens.json': JSON.stringify({ color: {
    ink: c(0.2), paper: c(0.99), ghost: c(0.2, 0.3), scrim: c(0.2, 0.5), line: c(0.75),
  } }) }, { exists: () => true }));
  it('composites a translucent foreground over its surface before measuring', () => {
    const solid = pairContrast(set, ['color.ink', 'color.paper'])!;
    const ghost = pairContrast(set, ['color.ghost', 'color.paper'])!;
    expect(solid.ok).toBe(true);
    expect(ghost.lc).toBeLessThan(solid.lc / 2);
    expect(ghost.ok).toBe(false);
  });
  it('needs the opaque surface under a translucent background', () => {
    expect(() => pairContrast(set, ['color.paper', 'color.scrim'])).toThrow(/over/);
    expect(pairContrast(set, { fg: 'color.paper', bg: 'color.scrim', over: 'color.paper' })!.bgHex).not.toBe(pairContrast(set, ['color.paper', 'color.ink'])!.bgHex);
  });
  it('exempts a pair with a reason, and checks non-text contrast at 3:1', () => {
    expect(pairContrast(set, { fg: 'color.ghost', bg: 'color.paper', exempt: 'disabled state' })).toBeUndefined();
    const border = pairContrast(set, ['color.line', 'color.paper', 'ui'])!;
    expect(border.min).toEqual({ lc: 30, wcag: 3 });
  });
  it('lists passing pairs close to the minimum separately from errors', () => {
    expect(contrastMargins(loadDesign(FIXTURE)).map((v) => v.msg)).toContain('color.focus on color.surface.default [dark]: Lc 30.2, within 5 of the 30 minimum');
  });
});

describe('build on a repo without design/', () => {
  it('passes its own check after one run', async () => {
    const { mkdtempSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { buildDesign, checkPaths } = await import('../src/index.js');
    const dir = mkdtempSync(join(tmpdir(), 'designhub-empty-'));
    buildDesign(dir);
    expect(checkPaths(dir)).toEqual([]);
    expect(buildDesign(dir).changed).toEqual([]);
  });
});
