#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { buildDesign, checkPaths } from './build.js';
import { SCHEMAS } from './schema.js';
import { formatViolation, hasErrors } from './violation.js';

const [cmd, ...args] = process.argv.slice(2);
const USAGE = `designhub-format <command>
  build [root]             regenerate design/manifest.json and design/generated/
  check [root] [paths...]  validate design/ (and UI files when paths are given)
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
