import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blastRadius, buildManifest, loadDesign, loadWorkspace, manifestJson, previewUrl, propose, usesRef, validateDesign, migrateCode, migrateText, migrations, parseWorkspace, systemFiles, systemFor } from '../src/index.js';
import { FIXTURE as FIXTURE_DIR, fixtureCopy, readJson, writeJson } from './helpers.js';

function deprecate(root: string) {
  const color = readJson(root, 'design/tokens/color.tokens.json');
  color.color.ink['700'].$extensions = { designhub: { status: 'deprecated', by: 'akhiakl', replacedBy: 'color.ink.900' } };
  writeJson(root, 'design/tokens/color.tokens.json', color);
  const card = readJson(root, 'design/components/card.contract.json');
  card.$extensions.designhub = { status: 'deprecated', by: 'akhiakl', replacedBy: 'button' };
  writeJson(root, 'design/components/card.contract.json', card);
}

describe('design_migrate', () => {
  it('lists replacements and rewrites code, leaving ignored lines and longer names alone', () => {
    const root = fixtureCopy();
    deprecate(root);
    const ms = migrations(loadDesign(root));
    expect(ms).toEqual([
      { kind: 'token', from: '--color-ink-700', to: '--color-ink-900' },
      { kind: 'component', from: 'Card', to: 'Button' },
      { kind: 'component', from: '/Card', to: '/Button' },
    ]);
    const src = [
      "import { Card } from '../components/Card';",
      'const s = { color: "var(--color-ink-700)", x: "var(--color-ink-7000)" };',
      'export const A = () => <Card title="x" />; // CardList stays',
      '// designhub-ignore-next-line: legacy screenshot test',
      'const old = "var(--color-ink-700)";',
    ].join('\n');
    const r = migrateText('a.tsx', src, ms);
    expect(r.text.split('\n')).toEqual([
      "import { Button } from '../components/Button';",
      'const s = { color: "var(--color-ink-900)", x: "var(--color-ink-7000)" };',
      'export const A = () => <Button title="x" />; // CardList stays',
      '// designhub-ignore-next-line: legacy screenshot test',
      'const old = "var(--color-ink-700)";',
    ]);
    expect(r.edits).toHaveLength(4);
  });

  it('is a dry run unless asked to write', () => {
    const root = fixtureCopy();
    deprecate(root);
    mkdirSync(join(root, 'src/x'), { recursive: true });
    writeFileSync(join(root, 'src/x/a.css'), '.a { color: var(--color-ink-700); }\n');
    const dry = migrateCode(root);
    expect(dry.files).toContain('src/x/a.css');
    expect(readFileSync(join(root, 'src/x/a.css'), 'utf8')).toContain('ink-700');
    migrateCode(root, ['src/x/a.css'], true);
    expect(readFileSync(join(root, 'src/x/a.css'), 'utf8')).toBe('.a { color: var(--color-ink-900); }\n');
  });
});

describe('workspace', () => {
  it('parses designhub.json and maps paths to systems', () => {
    const dirs = parseWorkspace('{"systems":["apps/web","apps/web/admin","packages/ui/"]}');
    expect(dirs).toEqual(['apps/web', 'apps/web/admin', 'packages/ui']);
    expect(systemFor(dirs, 'apps/web/admin/src/a.tsx')).toBe('apps/web/admin');
    expect(systemFor(dirs, 'apps/web/src/a.tsx')).toBe('apps/web');
    expect(systemFor(dirs, 'apps/webx/a.tsx')).toBeUndefined();
    expect(() => parseWorkspace('{"systems":["../x"]}')).toThrow();
    expect(() => parseWorkspace('{"systems":["/abs"]}')).toThrow();
    expect(systemFiles({ 'a/design/m.json': '1', 'b/design/m.json': '2' }, 'a')).toEqual({ 'design/m.json': '1' });
  });
  it('finds systems on disk', () => {
    const root = fixtureCopy();
    expect(loadWorkspace(root)).toEqual(['']);
    writeFileSync(join(root, 'designhub.json'), '{"systems":[".", "missing"]}');
    expect(loadWorkspace(root)).toEqual(['']);
    writeFileSync(join(root, 'designhub.json'), '{"systems":["sub","missing"]}');
    mkdirSync(join(root, 'sub'));
    expect(loadWorkspace(root)).toEqual([]);
  });
});

describe('blast radius', () => {
  it('follows aliases across themes into component bindings and code refs', () => {
    const design = loadDesign(FIXTURE_DIR);
    const b = blastRadius(design, { kind: 'token', name: 'color.ink.950', path: 'design/tokens/color.tokens.json', token: 'color.ink.950' });
    expect(b.tokens).toEqual(['color.ink.950']);
    expect(b.dependents).toContain('color.text.default');
    expect(b.codeRefs).toContain('--color-text-default');
    expect(b.components.length).toBeGreaterThan(0);
    expect(usesRef('a { color: var(--color-text-default) }', b.codeRefs)).toBe(true);
    expect(usesRef('a { color: var(--color-text-default-x) }', ['--color-text-default'])).toBe(false);
    const c = blastRadius(design, { kind: 'component', name: 'button', path: 'design/components/button.contract.json' });
    expect(c.codeRefs).toEqual(['Button']);
  });
});

describe('preview deployments', () => {
  it('fills the template per PR or branch and refuses unsafe ones', () => {
    const t = 'https://pr-{pr}.app.pages.dev/{path}';
    expect(previewUrl(t, { pr: 12 }, '/design/button')).toBe('https://pr-12.app.pages.dev/design/button');
    expect(previewUrl(t, { branch: 'main' })).toBeUndefined();
    expect(previewUrl('https://{branch}.app.pages.dev', { branch: 'claude/Fix X' }, '/a')).toBe('https://claude-fix-x.app.pages.dev/a');
    expect(previewUrl('http://x.dev/{path}', { pr: 1 })).toBeUndefined();
    expect(previewUrl('javascript:alert(1)', { pr: 1 })).toBeUndefined();
    expect(previewUrl('https://x.dev/{token}', { pr: 1 })).toBeUndefined();
  });
  it('is proposed through the manifest and shown in it', () => {
    const root = fixtureCopy();
    expect(propose(root, { kind: 'manifest', name: 'm', content: { preview: 'ftp://x' }, reason: 'r' }).ok).toBe(false);
    expect(propose(root, { kind: 'manifest', name: 'm', content: { preview: 'https://pr-{pr}.ledger.pages.dev/{path}' }, reason: 'r' }).ok).toBe(true);
    const m = buildManifest(loadDesign(root));
    expect(m.preview).toBe('https://pr-{pr}.ledger.pages.dev/{path}');
    expect(manifestJson(m)).toContain('"stack":"react-tailwind4","preview":"https://pr-{pr}.ledger.pages.dev/{path}"');
    expect(validateDesign(loadDesign(root))).toEqual([]);
  });
});
