import { type AuthEnv, convert } from '../../../server/auth';

export const onRequestPost: PagesFunction<AuthEnv> = ({ request, env }) => convert(request, env);
