import { health, type HealthEnv } from '../../server/health';

export const onRequestGet: PagesFunction<HealthEnv> = ({ env }) => health(env);
