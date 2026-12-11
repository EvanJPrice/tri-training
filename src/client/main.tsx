import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Gate } from './Gate.tsx';
import { SharedPlan } from './SharedPlan.tsx';
import { watchForUpdates } from './update.ts';
import './styles.css';

// /share/<token> is the read-only page for people you share your plan with; everything else is the dashboard.
const shareToken = /^\/share\/([\w-]+)\/?$/.exec(window.location.pathname)?.[1];

// Lets the dashboard install to the home screen and open without signal (public/sw.js). Not in dev: it would cache Vite's files.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => undefined));
  watchForUpdates();
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {shareToken ? <SharedPlan token={shareToken} /> : <Gate />}
  </StrictMode>,
);
