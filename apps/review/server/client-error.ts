// POST /api/client-error: the browser reports a crash (React error boundary, uncaught error or rejection).
// The report is redacted and logged as one JSON line; nothing is stored.
import { logEvent, redact } from './log';

const MAX_BYTES = 8 * 1024;

export async function clientError(request: Request, out?: (line: string) => void): Promise<Response> {
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return new Response(null, { status: 403 });
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BYTES) return new Response(null, { status: 413 });
  const text = await request.text();
  if (text.length > MAX_BYTES) return new Response(null, { status: 413 });
  let r: Record<string, unknown>;
  try { r = JSON.parse(text) as Record<string, unknown>; } catch { return new Response(null, { status: 400 }); }
  logEvent({
    level: 'error', errorCode: 'client_error',
    kind: redact(r.kind, 40), name: redact(r.name, 80), message: redact(r.message, 500), stack: redact(r.stack, 2000),
    route: redact(r.route, 200), userAgent: redact(request.headers.get('User-Agent'), 200),
  }, out);
  return new Response(null, { status: 204 });
}
