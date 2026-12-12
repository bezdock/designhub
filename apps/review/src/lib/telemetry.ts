// Crash reports from the browser to /api/client-error. At most a few per page, so a render loop cannot flood the logs.
// Only the error itself and the path are sent: no query string, no repo content, no tokens (the page never holds one).

const LIMIT = 5;
let sent = 0;

export function reportError(kind: string, error: unknown): void {
  if (sent >= LIMIT) return;
  sent++;
  const e = error instanceof Error ? error : new Error(typeof error === 'string' ? error : 'Non-Error thrown');
  const body = JSON.stringify({ kind, name: e.name, message: e.message.slice(0, 500), stack: e.stack?.slice(0, 2000), route: location.pathname });
  try {
    if (navigator.sendBeacon?.('/api/client-error', new Blob([body], { type: 'text/plain' }))) return;
  } catch { /* fall through to fetch */ }
  void fetch('/api/client-error', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => undefined);
}

/** Report errors that escape React: uncaught exceptions and unhandled promise rejections. */
export function watchErrors(): void {
  addEventListener('error', (e) => reportError('error', e.error ?? e.message));
  addEventListener('unhandledrejection', (e) => reportError('unhandledrejection', e.reason));
}
