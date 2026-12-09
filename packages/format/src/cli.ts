#!/usr/bin/env node
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { buildDesign, checkPaths, migrateCode } from './build.js';
import { extractValues, UI_FILE_RE } from './code-check.js';
import { SCHEMAS } from './schema.js';
import { formatViolation, hasErrors } from './violation.js';

const [cmd, ...args] = process.argv.slice(2);
const USAGE = `designhub-format <command>
  build [root]             regenerate design/manifest.json and design/generated/
  check [root] [paths...]  validate design/ (and UI files when paths are given)
  migrate [root] [--write] [paths...]
                           rewrite deprecated tokens/components to their replacedBy (dry run without --write)
  extract [dirs...]        count hardcoded colors/sizes in UI code (bootstrap input)
  schemas <dir>            write JSON Schemas for editors`;

switch (cmd) {
  case 'build': {
    const { manifest, changed } = buildDesign(resolve(args[0] ?? '.'));
    console.log(changed.length ? `updated ${changed.join(', ')}` : 'up to date');
    console.log(`rev ${manifest.rev}`);
    break;
  }
  case 'check': {
    const root = resolve(args[0] ?? '.');
    const vs = checkPaths(root, args.slice(1));
    for (const v of vs) console.log(formatViolation(v));
    console.log(vs.length ? `${vs.filter((v) => v.severity === 'error').length} errors, ${vs.filter((v) => v.severity === 'warn').length} warnings` : 'ok');
    process.exitCode = hasErrors(vs) ? 1 : 0;
    break;
  }
  case 'migrate': {
    const write = args.includes('--write');
    const rest = args.filter((a) => a !== '--write');
    const r = migrateCode(resolve(rest[0] ?? '.'), rest.slice(1), write);
    if (!r.migrations.length) { console.log('nothing deprecated with a replacement'); break; }
    for (const e of r.edits) console.log(`${e.path}:${e.line} ${e.from} -> ${e.to}`);
    console.log(`${r.edits.length} edits in ${r.files.length} files${write ? '' : ' (dry run, add --write)'}`);
    break;
  }
  case 'extract': {
    const texts: string[] = [];
    const walk = (p: string) => {
      const st = statSync(p);
      if (st.isDirectory()) { if (!/node_modules|\.git|dist|design$/.test(p)) for (const f of readdirSync(p)) walk(join(p, f)); }
      else if (UI_FILE_RE.test(p)) texts.push(readFileSync(p, 'utf8'));
    };
    for (const d of args.length ? args : ['.']) walk(resolve(d));
    const ex = extractValues(texts);
    console.log(`${texts.length} UI files`);
    for (const [k, v] of Object.entries(ex)) console.log(`${k}: ${(v as [string, number][]).map(([x, n]) => `${x}×${n}`).join(' ') || '-'}`);
    break;
  }
  case 'schemas': {
    const dir = resolve(args[0] ?? 'schemas');
    mkdirSync(dir, { recursive: true });
    for (const [name, schema] of Object.entries(SCHEMAS)) {
      writeFileSync(join(dir, `${name}.schema.json`), `${JSON.stringify(z.toJSONSchema(schema, { unrepresentable: 'any' }), null, 2)}\n`);
    }
    break;
  }
  default:
    console.log(USAGE);
    process.exitCode = cmd ? 1 : 0;
}
