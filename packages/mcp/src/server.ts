import { loadDesign, PROPOSE_KINDS } from '@designhub/format';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import * as r from './render.js';

export const VERSION = '0.1.0';

/** Stateless: every call re-reads design/ from the working tree. */
export function createServer(root: string): McpServer {
  const server = new McpServer(
    { name: 'designhub', version: VERSION },
    { instructions: 'Design system for this repo. Call design_manifest first; pull only the slice you need. Style with tokens only. Change the system only via design_propose; humans approve.' },
  );
  const reply = (o: r.Out) => ({ content: [{ type: 'text' as const, text: o.text }], ...(o.isError ? { isError: true } : {}) });
  const ro = { readOnlyHint: true, openWorldHint: false };

  server.registerTool('design_manifest', {
    description: 'Index of the design system (~150 tokens): token counts, component statuses, themes, rev. Call first.',
    annotations: ro,
  }, () => reply(r.manifest(loadDesign(root))));

  server.registerTool('design_tokens', {
    description: 'Tokens as `name: value` lines. Status shown when not approved.',
    inputSchema: {
      group: z.string().describe('color|type|space|motion|radius|... or *'),
      theme: z.string().optional(),
      path: z.string().optional().describe('glob, e.g. color.text.*'),
      resolved: z.boolean().optional().describe('resolve aliases to values'),
    },
    annotations: ro,
  }, (a) => reply(r.tokens(loadDesign(root), a)));

  server.registerTool('design_component', {
    description: 'Component contract (anatomy, props, states, token bindings, rules, latest review note).',
    inputSchema: {
      name: z.string(),
      fields: z.array(z.string()).optional().describe('subset: description anatomy props states tokens a11y rules impl note'),
      resolve: z.boolean().optional().describe('append resolved token values'),
    },
    annotations: ro,
  }, (a) => reply(r.component(loadDesign(root), a)));

  server.registerTool('design_icon', {
    description: 'Icon as file ref (default, cheapest), SVG body, or React component.',
    inputSchema: { name: z.string(), format: z.enum(['ref', 'svg', 'jsx']).optional() },
    annotations: ro,
  }, (a) => reply(r.icon(loadDesign(root), a)));

  server.registerTool('design_flow', {
    description: 'Flow nodes (screens, states) and edges.',
    inputSchema: { name: z.string() },
    annotations: ro,
  }, (a) => reply(r.flow(loadDesign(root), a)));

  server.registerTool('design_find', {
    description: 'Top 5 tokens/components/icons/flows matching words. Filters: status:<s> kind:<k>.',
    inputSchema: { query: z.string() },
    annotations: ro,
  }, (a) => reply(r.findTool(loadDesign(root), a)));

  server.registerTool('design_propose', {
    description: 'Write a design change for human review (never approved). Validates; rejects and reverts on errors. tokens: partial tree merged into the file, null deletes.',
    inputSchema: {
      kind: z.enum(PROPOSE_KINDS),
      name: z.string().describe('tokens: file (color, themes/dark); manifest/brand: any; else kebab-case name'),
      content: z.union([z.string(), z.record(z.string(), z.unknown())]).describe('JSON for tokens/component/flow, {name,stack} for manifest, SVG for icon, markdown for brand'),
      reason: z.string().describe('one line for the reviewer'),
      status: z.enum(['draft', 'in_review']).optional().describe('default in_review'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, (a) => reply(r.proposeTool(root, a)));

  server.registerTool('design_check', {
    description: 'Violations as `file:line rule: msg -> fix`. No paths: whole design/. Paths: those design items or UI files (hardcoded values, unapproved tokens).',
    inputSchema: { paths: z.array(z.string()).optional() },
    annotations: ro,
  }, (a) => reply(r.check(root, loadDesign(root), a)));

  return server;
}
