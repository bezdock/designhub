import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseRenderArgs, screenInfo } from '../src/render';

const REPO = resolve(__dirname, '../../..');
const BIN = join(REPO, 'target/debug/designhub-native');
let root = '';

const dh = (...args: string[]) => spawnSync(BIN, ['--root', root, ...args], { encoding: 'utf8' });
const ok = (...args: string[]) => {
  const r = dh(...args);
  if (r.status !== 0) throw new Error(`${args.join(' ')}: ${r.status}\n${r.stdout}${r.stderr}`);
  return r.stdout;
};

beforeAll(() => {
  if (!existsSync(BIN)) execFileSync('cargo', ['build', '-q', '-p', 'designhub-cli'], { cwd: REPO, stdio: 'inherit' });
  root = mkdtempSync(join(tmpdir(), 'dh-screens-'));
  cpSync(join(REPO, 'fixtures/sample/design'), join(root, 'design'), { recursive: true });
  cpSync(join(REPO, 'fixtures/sample/src'), join(root, 'src'), { recursive: true });
}, 120_000);
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('designhub-native on the sample', () => {
  it('lists screens and validates them with no errors', () => {
    expect(ok('screens')).toContain('screen ledger [in_review] states=default,empty platform=web,ios,android comments=1');
    expect(ok('check')).toMatch(/9 screens, 1 patterns: 0 errors/);
  });

  it('answers small reads in few tokens', () => {
    expect(ok('screen', 'ledger', '--node', '#balance')).toContain('#balance stack gap=space.1 pad=space.6');
    const outline = ok('screen', 'ledger', '--outline');
    expect(outline.split('\n').length).toBeLessThan(20);
    expect(ok('tokens', 'motion.transition')).toContain('motion.transition.push:');
    expect(ok('q', 'balance')).toContain('comment c-0001');
  });

  it('plays a flow through overlays and async states', () => {
    const out = ok('play', 'ledgers', 'click #page/list/list-row', 'click #add', 'click #save', 'error #save', 'click #save', 'done #save', 'key esc');
    expect(out).toContain('add-entry(saving) -error #save-> ledger(default) + add-entry(error)');
    expect(out).toContain('add-entry(saving) -done #save-> ledger(default) (motion.transition.sheet)');
    expect(out.trim().split('\n').pop()).toBe('ledger(default) -key esc-> ledgers(default) (motion.transition.pop)');
  });

  it('edits through ops, refuses invalid edits, and moves approved screens back to review', () => {
    expect(dh('op', 'ledger', 'set #balance pad=space.99').status).toBe(2);
    expect(ok('op', 'ledger', 'set #balance pad=space.8')).toContain('~ 10 #balance stack gap=space.1 pad=space.8');
    expect(readFileSync(join(root, 'design/screens/ledger.screen'), 'utf8')).toContain('#balance stack gap=space.1 pad=space.8');
    expect(ok('diff', 'ledger')).toContain('new screen ledger');
  });

  it('generates code that drift accepts, and catches edits that break it', () => {
    expect(dh('gen', 'ledger').status).toBe(2); // in_review: code comes from approved screens
    ok('gen', 'ledger', 'add-entry', '--unapproved');
    expect(ok('drift', 'ledger', 'add-entry')).toContain('drift: 0 errors');
    const file = join(root, 'src/screens/Ledger.tsx');
    writeFileSync(file, readFileSync(file, 'utf8').replace('>Add expense<', '>Add<'));
    const r = dh('drift', 'ledger');
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('copy: #page/actions/add copy "Add expense" not found');
  });

  it('records comments and questions for agents', () => {
    expect(ok('comments')).toContain('c-0001 [open] ledger#balance by reviewer');
    ok('comments', 'done', 'c-0001', '--fix', 'abc1234', 'Named who owes you');
    const c = readFileSync(join(root, 'design/comments/c-0001.md'), 'utf8');
    expect(c).toMatch(/status: addressed\n/);
    expect(c).toContain('fix: abc1234');
    expect(c).toContain('> agent: Named who owes you');
    expect(ok('comments')).toBe('');
    expect(ok('ask', 'visual', 'How dense should lists be?', '--option', 'Compact', '--option', 'Comfortable', '--recommended', '2')).toBe('q-003 open (visual)\n');
    expect(ok('questions')).toContain('2. Comfortable (recommended)');
  });

  it('renders a prototype with every reachable screen and the player', () => {
    const html = ok('render', 'ledgers', '--proto', '--platform', 'ios');
    for (const s of ['ledgers', 'ledger', 'add-entry', 'settings']) expect(html).toContain(`data-screen="${s}"`);
    expect(html).toContain('id="dh-proto"');
    expect(html.indexOf('DesignHub prototype player')).toBeGreaterThan(html.indexOf('id="dh-stage"'));
  });
});

describe('render options', () => {
  it('parses check and screenshot options', () => {
    expect(parseRenderArgs(['ledger', '--check', '--state', 'empty', '--root', 'x'])).toMatchObject({ id: 'ledger', check: true, state: 'empty', pass: ['--root', 'x'] });
    expect(() => parseRenderArgs([])).toThrow(/screen id/);
    expect(screenInfo('screen ledger [in_review] states=default,empty platform=web,ios\n', 'ledger')).toEqual({ states: ['default', 'empty'], platforms: ['web', 'ios'] });
  });
});

describe('native npm packages', () => {
  it('builds one package per platform and points the CLI at them', async () => {
    // @ts-expect-error plain .mjs script
    const { nativePackages, TARGETS } = await import('../../../scripts/native-packages.mjs');
    const tmp = mkdtempSync(join(tmpdir(), 'dh-native-'));
    for (const t of TARGETS as { os: string; cpu: string }[]) {
      const d = join(tmp, 'art', `${t.os}-${t.cpu}`);
      cpSync(BIN, join(d, t.os === 'win32' ? 'designhub-native.exe' : 'designhub-native'));
    }
    const cli = join(tmp, 'cli.json');
    writeFileSync(cli, JSON.stringify({ name: '@bezdock/designhub', version: '2.0.0' }));
    const dirs = nativePackages('2.0.0', join(tmp, 'art'), join(tmp, 'out'), cli) as string[];
    expect(dirs).toHaveLength(6);
    const mac = JSON.parse(readFileSync(join(tmp, 'out/darwin-arm64/package.json'), 'utf8'));
    expect(mac).toMatchObject({ name: '@bezdock/designhub-darwin-arm64', version: '2.0.0', os: ['darwin'], cpu: ['arm64'], files: ['bin'] });
    const pkg = JSON.parse(readFileSync(cli, 'utf8'));
    expect(Object.keys(pkg.optionalDependencies)).toContain('@bezdock/designhub-win32-x64');
    // npm publish refuses a CLI without them, or with those of another version
    // @ts-expect-error plain .mjs script
    const { missingNative } = await import('../../../scripts/check-publish.mjs');
    expect(missingNative(pkg)).toEqual([]);
    expect(missingNative({ ...pkg, version: '2.0.1' })).toHaveLength(6);
    expect(missingNative({ name: '@bezdock/designhub', version: '2.0.0' })).toHaveLength(6);
    rmSync(tmp, { recursive: true, force: true });
  });
});
