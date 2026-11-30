import { type AuthEnv, login } from '../../../server/auth';

export const onRequestGet: PagesFunction<AuthEnv> = ({ request, env }) => login(request, env);
