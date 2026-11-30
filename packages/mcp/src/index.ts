#!/usr/bin/env node
import { resolve } from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './server.js';

const flag = process.argv.indexOf('--root');
const root = resolve(flag > 0 ? process.argv[flag + 1]! : (process.env.DESIGNHUB_ROOT ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd()));
await createServer(root).connect(new StdioServerTransport());
