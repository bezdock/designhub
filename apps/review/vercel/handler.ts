// The review app as one Vercel Function: the same handler as the Node server, with dist/ bundled beside it.
// scripts/build-vercel.mjs builds the function and the Build Output that routes every request to it.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHandler, envFrom } from '../node/handler';
import { nodeListener } from '../node/server';

/** Like the Docker image, a Vercel deploy serves only the review app unless DESIGNHUB_MODE says otherwise. */
export const vercelSource = (source: Record<string, string | undefined>) => ({ DESIGNHUB_MODE: 'app', ...source });

export function vercelHandler(dist: string, source: Record<string, string | undefined>) {
  const env = envFrom(vercelSource(source), dist);
  const ready = createHandler({ dist, env });
  return async (req: IncomingMessage, res: ServerResponse) => nodeListener(await ready, env.DESIGNHUB_URL)(req, res);
}
