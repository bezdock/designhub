import { currentSession, json, type SessionEnv } from '../../server/session';

/** Who is signed in. The token itself never leaves the server. */
export const onRequestGet: PagesFunction<SessionEnv> = async ({ request, env }) => {
  const { session, cookies = [] } = await currentSession(request, env);
  return session ? json({ login: session.l }, 200, cookies) : json({ error: 'signed out' }, 401, cookies);
};
