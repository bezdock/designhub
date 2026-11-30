import { type AuthEnv, callback } from '../../../server/auth';

export const onRequestGet: PagesFunction<AuthEnv> = ({ request, env }) => callback(request, env);
