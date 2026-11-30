import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { isLandingRoute } from './lib/route';

// Each route loads only its own code. The landing's HTML is also prerendered into index.html at build time.
const root = createRoot(document.getElementById('root')!);
const show = (node: React.ReactNode) => root.render(<StrictMode>{node}</StrictMode>);

if (isLandingRoute()) void import('./views/Landing').then(({ Landing }) => show(<Landing onSignIn={() => location.assign('/?signin')} />));
else if (location.pathname === '/setup') void import('./views/Setup').then(({ Setup }) => show(<Setup />));
else void import('./App').then(({ App }) => show(<App />));
