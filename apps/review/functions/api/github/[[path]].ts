import { proxy } from '../../../server/proxy';
import type { SessionEnv } from '../../../server/session';

export const onRequest: PagesFunction<SessionEnv, 'path'> = ({ request, env, params }) =>
  proxy(request, env, (Array.isArray(params.path) ? params.path : [params.path ?? '']).join('/'));
