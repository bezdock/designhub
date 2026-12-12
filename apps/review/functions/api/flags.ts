import { type FlagsEnv, readFlags } from '../../server/flags';

/** What the page needs to know about the kill switches: the banner text and whether writes are paused. */
export const onRequestGet: PagesFunction<FlagsEnv> = async ({ env }) => {
  const { banner, readOnly } = await readFlags(env);
  return new Response(JSON.stringify({ banner, readOnly }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=30' } });
};
