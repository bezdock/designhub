import { site, type SiteEnv } from '../server/site';

export { CANONICAL, INDEXABLE_PATHS, indexable } from '../server/site';

export const onRequest: PagesFunction<SiteEnv> = ({ request, next, env }) => site(request, env, () => next());
