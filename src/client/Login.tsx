import { useEffect, useRef, useState, type FormEvent } from 'react';
import { formatShortDate } from '../shared/dates.ts';
import { api, type SessionInfo } from './api.ts';
import { createPasskey, passkeyError, passkeysSupported, signInWithPasskey } from './passkey.ts';

export function Login({ session, onDone }: { session: SessionInfo; onDone: () => void }) {
  const params = new URLSearchParams(window.location.search);
  const setupToken = params.get('setup') ?? undefined;
  const linkToken = params.get('signin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const supported = passkeysSupported();
  const race = session.race;
  // No passkey yet and no setup link: the password is the way in (a new copy), then add a passkey in Settings.
  const passwordOnly = session.setup && !setupToken && session.password;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      if (setupToken) window.history.replaceState(null, '', window.location.pathname + window.location.hash);
      onDone();
    } catch (e) {
      setError(passkeyError(e));
    } finally {
      setBusy(false);
    }
  };

  // A one-time sign-in link (made in Settings → Appearance & passkeys) signs in as soon as it opens.
  const usedLink = useRef(false);
  useEffect(() => {
    if (!linkToken || usedLink.current) return;
    usedLink.current = true;
    run(() => api.useSigninLink(linkToken).then(() => undefined)).finally(() => window.history.replaceState(null, '', window.location.pathname + window.location.hash));
  }, []);

  const submitPassword = (e: FormEvent) => {
    e.preventDefault();
    run(() => api.login(password).then(() => undefined));
  };

  return (
    <div className="login">
      <div className="card login-card">
        {race?.logo ? (
          <>
            <img className="logo" src={race.logo} width="308" height="136" alt={race.name} />
            <h1 className="sr-only">{race.name} {race.date.slice(0, 4)}</h1>
          </>
        ) : (
          <h1>{race?.name ?? 'Training dashboard'}</h1>
        )}
        {race && <p className="hint">{['Training dashboard', race.place?.split(',')[0], `${formatShortDate(race.date)}, ${race.date.slice(0, 4)}`].filter(Boolean).join(' · ')}</p>}

        {!supported && !passwordOnly && <p className="error small">This browser doesn't support passkeys.</p>}

        {session.setup ? (
          setupToken ? (
            <>
              <p className="hint">Create the passkey you'll sign in with. Saved to iCloud Keychain, it works on your Mac and iPhone.</p>
              <button disabled={busy || !supported} onClick={() => run(() => createPasskey(setupToken))}>{busy ? 'Waiting for passkey…' : 'Create passkey'}</button>
            </>
          ) : session.password ? null : (
            <p className="hint">No passkey set up yet. Open the one-time setup link to create one.</p>
          )
        ) : (
          <>
            <button disabled={busy || !supported} onClick={() => run(signInWithPasskey)}>{busy ? (linkToken ? 'Signing in…' : 'Waiting for passkey…') : 'Sign in with passkey'}</button>
            <p className="hint">No passkey in this browser? On a device that's signed in, open Settings → Appearance & passkeys → Sign in another browser, and open that link here.</p>
          </>
        )}

        {session.password && (
          <form className={passwordOnly ? 'pw-only' : 'pw-form'} onSubmit={submitPassword}>
            <label>
              {passwordOnly ? 'Password' : 'Or use your password'}
              <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </label>
            <button className={passwordOnly ? undefined : 'secondary'} type="submit" disabled={busy}>{passwordOnly ? 'Sign in' : 'Sign in with password'}</button>
          </form>
        )}
        {error && <p className="error small">{error}</p>}
      </div>
    </div>
  );
}
