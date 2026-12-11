import { useEffect, useState } from 'react';
import { applyProfile } from '../shared/plan.ts';
import type { Profile } from '../shared/profile.ts';
import { App } from './App.tsx';
import { api, type SessionInfo } from './api.ts';
import { Login } from './Login.tsx';
import { Setup } from './Setup.tsx';

const SAVED = 'profile';

/** Makes `p` the plan the app draws, and keeps it for opening without a connection. */
function showPlan(p: Profile) {
  applyProfile(p);
  document.title = `${p.race.name} ${p.race.date.slice(0, 4)} · Training`;
  try {
    localStorage.setItem(SAVED, JSON.stringify(p));
  } catch {
    // Private browsing: it's loaded again next time.
  }
}

function savedPlan(): Profile | null {
  try {
    return JSON.parse(localStorage.getItem(SAVED) ?? 'null') as Profile | null;
  } catch {
    return null;
  }
}

/**
 * Shows the sign-in page when the server requires one (the hosted dashboard), then the setup screen on a new copy,
 * otherwise the app, drawn from the copy's profile.
 */
export function Gate() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [state, setState] = useState<'checking' | 'login' | 'setup' | 'in'>('checking');
  const enter = () =>
    api
      .profile()
      .then((i) => {
        if (!i.profile) return setState('setup');
        showPlan(i.profile);
        setState('in');
      })
      .catch(() => {
        const p = savedPlan();
        if (p) applyProfile(p);
        setState('in');
      });
  const check = () =>
    api
      .session()
      .then((s) => {
        setSession(s);
        if (s.required && !s.loggedIn) setState('login');
        else enter();
      })
      .catch(enter);
  useEffect(() => {
    check();
    const onExpired = () => check();
    window.addEventListener('login-required', onExpired);
    return () => window.removeEventListener('login-required', onExpired);
  }, []);
  if (state === 'checking') return null;
  if (state === 'login' && session) return <Login session={session} onDone={enter} />;
  if (state === 'setup') return <Setup onDone={enter} />;
  return <App />;
}
