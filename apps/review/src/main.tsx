import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { ErrorBoundary } from './ErrorBoundary';
import { showMaintenanceBanner } from './lib/banner';
import { isLandingRoute } from './lib/route';
import { watchErrors } from './lib/telemetry';

watchErrors();

// Each route loads only its own code. The landing's HTML is also prerendered into index.html at build time.
const root = createRoot(document.getElementById('root')!);
const show = (node: React.ReactNode) => root.render(<StrictMode><ErrorBoundary>{node}</ErrorBoundary></StrictMode>);

if (isLandingRoute()) {
  void import('./views/Landing').then(({ Landing }) => show(<Landing onSignIn={() => location.assign('/?signin')} />));
  // Once the landing is idle, fetch the app's code so Sign in and the demo open instantly.
  const later = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 2000));
  addEventListener('load', () => later(() => void import('./App')), { once: true });
}
else if (location.pathname === '/setup') void import('./views/Setup').then(({ Setup }) => show(<Setup />));
else void import('./App').then(({ App }) => show(<App />));

// The MAINTENANCE_BANNER kill switch, if set. Runs after first paint so it never delays the page.
addEventListener('load', () => void showMaintenanceBanner(), { once: true });
