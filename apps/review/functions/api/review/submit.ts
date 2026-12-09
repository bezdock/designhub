import { type ReviewEnv, submit } from '../../../server/review';

export const onRequestPost: PagesFunction<ReviewEnv> = ({ request, env }) => submit(request, env);
