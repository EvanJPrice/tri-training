import { useEffect, useState, type FormEvent } from 'react';
import { api, type HevyStatus } from '../api.ts';
import { forgetLifts } from './Lifts.tsx';

/** A value to paste into Hevy, with a copy button. */
function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="share-link">
      <span className="share-label">{label}</span>
      <div className="row feed-row">
        <input className="feed-url" readOnly value={value} onFocus={(e) => e.target.select()} aria-label={label} />
        <button onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
    </div>
  );
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Settings: connect Hevy so strength workouts count as done and suggested weights stay current. */
export function HevyCard({ onSynced }: { onSynced: () => void }) {
  const [s, setS] = useState<HevyStatus | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    api.hevy().then(setS).catch((e) => setMsg((e as Error).message));
  }, []);

  const run = async (fn: () => Promise<string | undefined>) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg((await fn()) ?? null);
      forgetLifts();
      onSynced();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
      api.hevy().then(setS).catch(() => undefined);
    }
  };
  const connect = (e: FormEvent) => {
    e.preventDefault();
    return run(async () => {
      const r = await api.connectHevy(key.trim());
      setKey('');
      return `Connected. ${r.result?.message ?? ''}`;
    });
  };

  return (
    <section className="card">
      <h2>Hevy</h2>
      {s?.connected ? (
        <>
          <p title={s.lastRun ? `Last checked ${when(s.lastRun)}` : undefined}>
            Connected · {s.imported} workout{s.imported === 1 ? '' : 's'}
          </p>
          {s.message && s.ok === false && <p className="error small">{s.message}</p>}
          <div className="row">
            <button className="secondary" disabled={busy} onClick={() => run(async () => (await api.hevySync(true))?.message)}>{busy ? 'Checking…' : 'Check Hevy now'}</button>
            {s.keyFrom === 'saved' && (
              <button className="link" disabled={busy} onClick={() => window.confirm('Disconnect Hevy? Workouts already imported stay.') && run(async () => { await api.disconnectHevy(); return 'Disconnected.'; })}>
                Disconnect
              </button>
            )}
          </div>
          {s.webhook && (
            <details className="more" open={!s.lastWebhook}>
              <summary>Instant sync{s.lastWebhook ? ` · on, last workout ${when(s.lastWebhook)}` : ''}</summary>
              <p className="hint">
                <a href="https://developers.hevy.com" target="_blank" rel="noreferrer">developers.hevy.com</a> → <b>API key &amp; webhooks</b>
              </p>
              <CopyField label="Webhook URL" value={s.webhook.url} />
              <CopyField label="Authorization header" value={s.webhook.token} />
            </details>
          )}
        </>
      ) : s ? (
        <form onSubmit={connect}>
          <div className="row">
            <input type="password" autoComplete="off" placeholder="Hevy API key" value={key} onChange={(e) => setKey(e.target.value)} required />
            <button type="submit" disabled={busy || !key.trim()}>{busy ? 'Connecting…' : 'Connect'}</button>
          </div>
          <p className="hint">Needs Hevy Pro. Key: hevy.com → Settings → Developer.</p>
        </form>
      ) : null}
      {msg && <p className="hint">{msg}</p>}
    </section>
  );
}
