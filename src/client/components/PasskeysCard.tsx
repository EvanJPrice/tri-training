import { useEffect, useState } from 'react';
import { formatShortDate } from '../../shared/dates.ts';
import { api } from '../api.ts';
import { createPasskey, passkeyError } from '../passkey.ts';

type Key = Awaited<ReturnType<typeof api.passkeys>>[number];

/** Passkeys that can sign in to the hosted dashboard. */
export function PasskeysCard() {
  const [keys, setKeys] = useState<Key[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [required, setRequired] = useState(false);
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const load = () => api.passkeys().then(setKeys).catch(() => setKeys([]));
  useEffect(() => {
    api.session().then((s) => setRequired(s.required)).catch(() => undefined);
    load();
  }, []);
  if (!required) return null; // local dashboard: no sign-in

  const add = async () => {
    setMsg(null);
    try {
      await createPasskey();
      setMsg('Passkey added.');
      await load();
    } catch (e) {
      setMsg(passkeyError(e));
    }
  };
  const makeLink = async () => {
    setMsg(null);
    try {
      const l = await api.signinLink();
      setLink(l);
      await navigator.clipboard?.writeText(l.url).catch(() => undefined);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const remove = async (id: string) => {
    if (!confirm('Remove this passkey? It will no longer sign in.')) return;
    try {
      await api.removePasskey(id);
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <section className="card">
      <div className="row space">
        <h2>Passkeys</h2>
        <button className="secondary" onClick={add}>Add a passkey</button>
      </div>
      <ul className="tests">
        {(keys ?? []).map((k) => (
          <li key={k.id}>
            <span className="date">{formatShortDate(k.createdAt.slice(0, 10))}</span>
            <span>{k.name}</span>
            <span className="value">{k.lastUsedAt ? `last used ${formatShortDate(k.lastUsedAt.slice(0, 10))}` : 'not used yet'}</span>
            <button className="link" aria-label="Remove passkey" onClick={() => remove(k.id)}>✕</button>
          </li>
        ))}
      </ul>
      <div className="row">
        <button className="secondary" onClick={makeLink}>Sign in another browser</button>
      </div>
      {link && (
        <div className="signin-link">
          <input readOnly value={link.url} onFocus={(e) => e.target.select()} aria-label="Sign-in link" />
          <button className="secondary" onClick={() => navigator.clipboard?.writeText(link.url)}>Copy</button>
          <p className="hint">Expires {new Date(link.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · single use</p>
        </div>
      )}
      {msg && <p className="hint">{msg}</p>}
      <button className="link" onClick={async () => { await api.logout(); window.location.reload(); }}>Sign out</button>
    </section>
  );
}
