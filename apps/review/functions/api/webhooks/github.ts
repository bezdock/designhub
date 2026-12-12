import { ingest, type WebhookEnv } from '../../../server/webhook';

export const onRequestPost: PagesFunction<WebhookEnv> = ({ request, env, waitUntil }) => ingest(request, env, waitUntil);
