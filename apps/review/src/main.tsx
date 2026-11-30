import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';
import { Setup } from './views/Setup';

createRoot(document.getElementById('root')!).render(<StrictMode>{location.pathname === '/setup' ? <Setup /> : <App />}</StrictMode>);
