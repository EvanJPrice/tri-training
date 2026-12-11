import { useEffect, useState, type FormEvent } from 'react';
import { api, type KeyFrom, type ProfileInfo } from '../api.ts';

const KEYS = {
  intervals: { title: 'intervals.icu', url: 'https://intervals.icu/settings', field: 'intervalsApiKey' },
  anthropic: { title: 'Claude', url: 'https://console.anthropic.com/settings/keys', field: 'anthropicKey' },
} as const;
type Which = keyof typeof KEYS;

/** One key: set on the server (fixed), saved here (replace or remove), or not set. */
function KeyRow({ which, from, onSaved }: { which: Which; from: KeyFrom; onSaved: (msg: string) => void }) {
  const k = KEYS[which];
  const [value, setValue] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (v: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.saveConnections({ [k.field]: v });
      setValue('');
      setEditing(false);
      onSaved([v ? `${k.title} connected${r.athlete && r.athlete !== 'connected' ? ` as ${r.athlete}` : ''}.` : `${k.title} key removed.`, r.sync].filter(Boolean).join(' '));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save(value.trim());
  };

  return (
    <div className="key-row">
      <div className="row space">
        <b>{k.title}</b>
        {from === 'env' ? (
          <span className="muted">Server setting</span>
        ) : from && !editing ? (
          <span className="row">
            <span className="muted">✓ Connected</span>
            <button className="link" disabled={busy} onClick={() => setEditing(true)}>Replace</button>
            {which !== 'intervals' && <button className="link" disabled={busy} onClick={() => window.confirm(`Remove the ${k.title} key?`) && save('')}>Remove</button>}
          </span>
        ) : null}
      </div>
      {from !== 'env' && (!from || editing) && (
        <form className="row" onSubmit={submit}>
          <input type="password" autoComplete="off" placeholder="API key" aria-label={`${k.title} API key`} value={value} onChange={(e) => setValue(e.target.value)} required />
          <button type="submit" disabled={busy || !value.trim()}>{busy ? 'Checking…' : 'Save'}</button>
          <a href={k.url} target="_blank" rel="noreferrer" title={`Get a ${k.title} key`} aria-label={`Get a ${k.title} key`}>↗</a>
        </form>
      )}
      {error && <p className="error small">{error}</p>}
    </div>
  );
}

/** Settings → Connections: the intervals.icu key (workouts and activities) and the Claude key (lab reports, meal photos). */
export function KeysCard({ onChanged }: { onChanged: () => void }) {
  const [info, setInfo] = useState<ProfileInfo | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => api.profile().then(setInfo).catch((e) => setMsg((e as Error).message));
  useEffect(() => {
    load();
  }, []);
  if (!info) return msg ? <section className="card"><p className="error small">{msg}</p></section> : null;
  const saved = (m: string) => {
    setMsg(m);
    load();
    onChanged();
  };
  return (
    <section className="card">
      <h2>Keys</h2>
      <KeyRow which="intervals" from={info.connections.intervals} onSaved={saved} />
      <KeyRow which="anthropic" from={info.connections.anthropic} onSaved={saved} />
      {msg && <p className="hint">{msg}</p>}
    </section>
  );
}
