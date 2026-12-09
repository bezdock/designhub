import { recheck, type ReviewEnv } from '../../../server/review';

export const onRequestPost: PagesFunction<ReviewEnv> = ({ request, env }) => recheck(request, env);
