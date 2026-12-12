import type { AppEnv } from '../../server/app';
import { me } from '../../server/me';
import type { SessionEnv } from '../../server/session';

export const onRequestGet: PagesFunction<SessionEnv & AppEnv> = ({ request, env }) => me(request, env);
