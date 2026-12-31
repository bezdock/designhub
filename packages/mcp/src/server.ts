import { join } from 'node:path';
import { loadDesign, loadWorkspace, PROPOSE_KINDS, runNativeIn, systemFor } from '@designhub/format';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import * as r from './render.js';

declare const DESIGNHUB_VERSION: string | undefined;
/** The release, set by the plugin and CLI bundles at build time. */
export const VERSION = typeof DESIGNHUB_VERSION === 'string' ? DESIGNHUB_VERSION : '0.0.0-dev';

const Content = z.union([z.string(), z.record(z.string(), z.unknown())]);
const Change = z.object({ kind: z.enum(PROPOSE_KINDS), name: z.string(), content: Content });

/** Stateless: every call re-reads design/ from the working tree. */
export function createServer(repoRoot: string): McpServer {
  let dirs: string[] = [];
  try { dirs = loadWorkspace(repoRoot); } catch { /* invalid designhub.json: tools report the missing design/ */ }
  // Monorepo (designhub.json lists several systems): every tool takes an optional `system` folder.
  const multi = dirs.length > 1;
  // typed as always present so handlers see `system`; at runtime the key exists only in a monorepo
  const sys = (multi ? { system: z.enum(dirs as [string, ...string[]]).optional().describe(`design system folder, default ${dirs[0]}`) } : {}) as unknown as { system: z.ZodOptional<z.ZodString> };
  const at = (a: { system?: string }) => join(repoRoot, a.system ?? dirs[0] ?? '');
  const rel = (abs: string, dir: string) => (dir ? abs.slice(dir.length + 1) : abs);
  const server = new McpServer(
    { name: 'designhub', version: VERSION },
    { instructions: 'Design system for this repo. Call design_manifest first; pull only the slice you need. Style with tokens only. Change the system only via design_propose; humans approve.' },
  );
  const reply = (o: r.Out) => ({ content: [{ type: 'text' as const, text: o.text }], ...(o.isError ? { isError: true } : {}) });
  const ro = { readOnlyHint: true, openWorldHint: false };

  server.registerTool('design_manifest', {
    description: 'Index of the design system (~150 tokens): token counts, component statuses, themes, rev. Call first.',
    ...(multi ? { inputSchema: sys } : {}),
    annotations: ro,
  }, (a: { system?: string }) => reply(multi && !a.system ? { text: dirs.map((d) => `[${d}] ${r.manifest(loadDesign(join(repoRoot, d))).text}`).join('\n') } : r.manifest(loadDesign(at(a)))));

  server.registerTool('design_tokens', {
    description: 'Tokens as `name: value` lines. Status shown when not approved.',
    inputSchema: {
      ...sys,
      group: z.string().describe('color|type|space|motion|radius|... or *'),
      theme: z.string().optional(),
      path: z.string().optional().describe('glob, e.g. color.text.*'),
      resolved: z.boolean().optional().describe('resolve aliases to values'),
    },
    annotations: ro,
  }, (a) => reply(r.tokens(loadDesign(at(a)), a)));

  server.registerTool('design_component', {
    description: 'Component contract (anatomy, props, states, token bindings, rules, latest review note).',
    inputSchema: {
      ...sys,
      name: z.string(),
      fields: z.array(z.string()).optional().describe('subset: description anatomy props states tokens a11y rules impl note'),
      resolve: z.boolean().optional().describe('append resolved token values'),
    },
    annotations: ro,
  }, (a) => reply(r.component(loadDesign(at(a)), a)));

  server.registerTool('design_icon', {
    description: 'Icon as file ref (default, cheapest), SVG body, or React component.',
    inputSchema: { ...sys, name: z.string(), format: z.enum(['ref', 'svg', 'jsx']).optional() },
    annotations: ro,
  }, (a) => reply(r.icon(loadDesign(at(a)), a)));

  server.registerTool('design_flow', {
    description: 'Flow nodes (screens, states) and edges.',
    inputSchema: { ...sys, name: z.string() },
    annotations: ro,
  }, (a) => reply(r.flow(loadDesign(at(a)), a)));

  server.registerTool('design_find', {
    description: 'Top 5 tokens/components/icons/flows matching words. Filters: status:<s> kind:<k>.',
    inputSchema: { ...sys, query: z.string() },
    annotations: ro,
  }, (a) => reply(r.findTool(loadDesign(at(a)), a)));

  server.registerTool('design_propose', {
    description: 'Write a design change for human review (never approved). Validates; rejects on errors, nothing written. tokens: partial tree merged into the file, null deletes.',
    inputSchema: {
      ...sys,
      kind: z.enum(PROPOSE_KINDS),
      name: z.string().describe('tokens: file (color, themes/dark); manifest/brand: any; else kebab-case name'),
<<<<<<< HEAD
      content: z.union([z.string(), z.record(z.string(), z.unknown())]).describe('JSON for tokens/component/flow, {name,stack,target,preview} for manifest, SVG for icon, markdown for brand'),
      also: z.array(z.object({ kind: z.enum(PROPOSE_KINDS), name: z.string(), content: z.union([z.string(), z.record(z.string(), z.unknown())]) })).optional().describe('more changes, checked and written as one set'),
=======
      content: Content.describe('JSON for tokens/component/flow, {name,stack,preview} for manifest, SVG for icon, markdown for brand'),
      also: z.array(z.record(z.string(), z.unknown())).optional().describe('more {kind, name, content}, checked and written as one set'),
>>>>>>> rn/checks-together
      reason: z.string().describe('one line for the reviewer'),
      status: z.enum(['draft', 'in_review']).optional().describe('default in_review'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, (a) => {
    // checked here, not in the schema, which every session pays for
    const also = z.array(Change).optional().safeParse(a.also);
    if (!also.success) return reply({ text: `also: ${z.prettifyError(also.error)}`, isError: true });
    return reply(r.proposeTool(at(a), { ...a, also: also.data }));
  });

  server.registerTool('design_check', {
    description: 'Violations as `file:line rule: msg -> fix`. No paths: whole design/. Paths: those design items or UI files (hardcoded values, unapproved tokens).',
    inputSchema: { ...sys, paths: z.array(z.string()).optional() },
    annotations: ro,
  }, (a) => {
    if (!multi || a.system || !a.paths?.length) return reply(r.check(at(a), loadDesign(at(a)), a));
    // monorepo: send each path to the system that contains it
    const groups = new Map<string, string[]>();
    for (const p of a.paths) {
      const d = systemFor(dirs, p.replace(/^\.\//, '')) ?? dirs[0]!;
      groups.set(d, [...(groups.get(d) ?? []), rel(p.replace(/^\.\//, ''), d)]);
    }
    return reply({ text: [...groups].map(([d, paths]) => `[${d}] ${r.check(join(repoRoot, d), loadDesign(join(repoRoot, d)), { paths }).text}`).join('\n') });
  });

  server.registerTool('design_migrate', {
    description: 'Rewrite uses of deprecated tokens/components to replacedBy. Dry run unless write.',
    inputSchema: { ...sys, paths: z.array(z.string()).optional(), write: z.boolean().optional() },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, (a) => reply(r.migrateTool(at(a), a)));

  server.registerTool('design_screen', {
    description: 'Screens, interactions and comments (designhub CLI). args e.g. ["screen","home","--outline"]; ["help"] lists commands.',
    inputSchema: { ...sys, args: z.array(z.string()).min(1), input: z.string().optional() },
  }, (a) => {
    const r = runNativeIn(at(a), a.args, a.input);
    return reply({ text: r.out || 'ok', ...(r.status === 2 ? { isError: true } : {}) });
  });

  return server;
}
