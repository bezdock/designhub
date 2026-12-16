import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';

const repo = resolve(import.meta.dirname, '../../..');
const file = resolve(import.meta.dirname, '../src/views/generate.json');
const cli = (...args: string[]) => execFileSync(resolve(repo, 'target/debug/designhub-native'), args, { cwd: resolve(repo, 'fixtures/sample'), encoding: 'utf8' });

/** One generated file: its path, size, and the first lines the landing shows. */
const files = (out: string) => out.split(/^== /m).filter(Boolean).map((chunk) => {
  const [path = '', ...code] = chunk.replace(/\n$/, '').split('\n');
  return { path, lines: code.length, head: code.slice(0, 22) };
});

/** The landing's Generate section: real `designhub` output for the sample's welcome screen, the one the drift card edits. Regenerate with UPDATE=1. */
test('landing generate.json matches the CLI output', () => {
  const gen = {
    screens: cli('screens').split('\n').filter((l) => / welcome /.test(l)),
    react: files(cli('gen', 'welcome', '--target', 'react', '--dry', '--unapproved'))[0],
    html: files(cli('gen', 'welcome', '--target', 'html', '--dry', '--unapproved')).find((f) => f.path.endsWith('.html')),
    expo: files(cli('gen', 'welcome', '--target', 'expo', '--dry', '--unapproved'))[0],
  };
  if (process.env.UPDATE) writeFileSync(file, `${JSON.stringify(gen, null, 2)}\n`);
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(gen);
});
