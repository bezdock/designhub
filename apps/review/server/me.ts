// GET /api/session: who is signed in, and where to install the GitHub App. The token itself never leaves the server.
import { type AppEnv, appInstallUrl } from './app';
import { currentSession, json, type SessionEnv } from './session';

export async function me(request: Request, env: SessionEnv & AppEnv): Promise<Response> {
  const { session, cookies = [] } = await currentSession(request, env);
  if (!session) return json({ error: 'signed out' }, 401, cookies);
  return json({ login: session.l, installUrl: await appInstallUrl(env) }, 200, cookies);
}
