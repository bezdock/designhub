import { Component, type ReactNode } from 'react';
import { reportError } from './lib/telemetry';

/** The app's last line of defence: report the crash and offer a reload instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    reportError('render', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="flex min-h-dvh items-center justify-center px-4 py-10">
        <div role="alert" className="w-full max-w-sm">
          <h1 className="text-title text-ink">Something went wrong</h1>
          <p className="mt-2 text-body text-ink-muted">DesignHub hit an error and stopped this page. We have logged it. Reloading usually fixes it.</p>
          <button type="button" onClick={() => location.reload()} className="mt-6 flex h-11 w-full items-center justify-center rounded-control bg-ink text-body font-medium text-canvas hover:opacity-90">Reload</button>
        </div>
      </main>
    );
  }
}
