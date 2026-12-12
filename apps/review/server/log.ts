// One JSON line per API request (Cloudflare Observability indexes the fields).
// Only the method, the path and the outcome are logged: never headers, cookies, query strings or bodies,
// so OAuth codes, tokens and repo contents cannot reach the logs. Free text (error messages) is redacted.
import { APP_VERSION } from './version';

const SECRETS: RegExp[] = [
  /-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g,
  /\bgh[pousr]_[A-Za-z0-9]{16,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{16,}\b/g,
  /\bBearer\s+[^\s"']+/gi,
  /\b(?:code|state|token|access_token|refresh_token|client_secret)=[^&\s"']+/gi,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
];

/** Strip anything that looks like a credential, and cap the length. */
export function redact(text: unknown, max = 300): string {
  let s = String(text ?? '');
  for (const re of SECRETS) s = s.replace(re, '[redacted]');
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

export type LogFields = Record<string, string | number | boolean | null | undefined>;

export function logEvent(fields: LogFields, out: (line: string) => void = console.log): void {
  out(JSON.stringify({ timestamp: new Date().toISOString(), version: APP_VERSION, ...fields }));
}

const errorJson = (requestId: string) =>
  new Response(JSON.stringify({ error: 'Something went wrong on our side.', requestId }), {
    status: 500, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

/** Run an API request, log its outcome as one line, and tag the response with X-Request-Id. */
export async function observe(request: Request, run: () => Promise<Response>, out?: (line: string) => void): Promise<Response> {
  const started = Date.now();
  const requestId = request.headers.get('cf-ray') ?? crypto.randomUUID();
  const route = new URL(request.url).pathname;
  let res: Response;
  let errorCode: string | undefined;
  let detail: string | undefined;
  try {
    res = await run();
  } catch (e) {
    errorCode = 'unhandled_exception';
    detail = redact(e instanceof Error ? `${e.name}: ${e.message}` : e);
    res = errorJson(requestId);
  }
  if (!errorCode && res.status >= 400) errorCode = `http_${res.status}`;
  logEvent({
    level: res.status >= 500 ? 'error' : res.status >= 400 ? 'warn' : 'info',
    requestId, method: request.method, route, httpStatus: res.status, durationMs: Date.now() - started, errorCode, detail,
  }, out);
  // Redirects and some fetched responses have immutable headers, so copy before tagging.
  const tagged = new Response(res.body, res);
  tagged.headers.set('X-Request-Id', requestId);
  return tagged;
}
