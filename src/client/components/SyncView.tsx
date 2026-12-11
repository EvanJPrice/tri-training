import { useEffect, useState } from 'react';
import { api, type SyncStatus } from '../api.ts';
import { TOTAL_WEEKS } from '../../shared/plan.ts';

/** Compact sync pill for the header. */
export function SyncPill({ status, onClick }: { status: SyncStatus | null; onClick: () => void }) {
  if (!status) return null;
  const label = status.mode === 'demo' ? 'Demo data' : !status.autosyncInstalled ? 'Auto-sync off' : status.ok === false ? 'Sync failed' : 'Synced';
  const tone = status.mode === 'demo' || !status.autosyncInstalled || status.ok === false ? 'demo' : 'live';
  return (
    <button className={`badge ${tone}`} onClick={onClick} title={status.lastRun ? `Last sync ${new Date(status.lastRun).toLocaleString()}` : 'Never synced'}>
      {label}
    </button>
  );
}

export function useSyncStatus() {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const load = () => api.syncStatus().then(setStatus).catch(() => undefined);
  useEffect(() => {
    load();
  }, []);
  return { status, reload: load };
}

export function SyncView({ status, reload, currentWeek, onSynced }: { status: SyncStatus | null; reload: () => Promise<unknown>; currentWeek: number; onSynced: () => void }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [from, setFrom] = useState(Math.max(1, currentWeek));
  const [to, setTo] = useState(Math.min(TOTAL_WEEKS, Math.max(1, currentWeek) + 2));

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    try {
      setMsg(await fn());
      await reload();
      onSynced();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const live = status?.mode === 'live';
  const failed = status?.ok === false;
  return (
    <section className="card">
      <div className="row space">
        <h2>Garmin sync</h2>
        <button disabled={busy} onClick={() => run(async () => (await api.syncNow()).message)}>{busy ? 'Syncing…' : 'Sync now'}</button>
      </div>
      {!live ? (
        <p className="hint">Demo data. Connect intervals.icu below to use your own.</p>
      ) : (
        <>
          <p className={`sync-line${failed ? ' bad' : ''}`}>
            {failed ? '✕ Last sync failed' : status?.lastRun ? '✓ Synced' : 'Not synced yet'}
            {status?.lastRun && <span> · {whenShort(status.lastRun)}</span>}
            {failed && status?.message && <span className="hint"> · {prettyDates(status.message)}</span>}
          </p>
          {!status?.autosyncInstalled && <p className="hint">Daily sync is off on this computer: run <code>npm run autosync:install</code>.</p>}
        </>
      )}
      {msg && msg !== status?.message && <p className="hint">{prettyDates(msg)}</p>}
      <details className="more">
        <summary>Push or remove specific weeks</summary>
        <div className="row">
          <label>From week <input type="number" min={1} max={TOTAL_WEEKS} value={from} onChange={(e) => setFrom(Number(e.target.value))} /></label>
          <label>to <input type="number" min={1} max={TOTAL_WEEKS} value={to} onChange={(e) => setTo(Number(e.target.value))} /></label>
          <button disabled={busy} onClick={() => run(async () => { const r = await api.push(from, to); return r.dryRun ? `Demo mode: ${r.count} workouts would be sent for weeks ${from}–${to}.` : `Sent ${r.count} workouts for weeks ${from}–${to}.`; })}>
            {live ? 'Push' : 'Preview push'}
          </button>
          <button className="secondary" disabled={busy} onClick={() => { if (confirm(`Remove the workouts this tool added for weeks ${from}–${to}? Workouts you added yourself are kept.`)) run(async () => { const r = await api.remove(from, to); return r.dryRun ? 'Demo mode: nothing to remove.' : `Removed ${r.removed} workouts.`; }); }}>
            Remove
          </button>
        </div>
      </details>
    </section>
  );
}

/** "Today, 6:55 am", "Yesterday, 6:55 am" or "Nov 17, 6:55 am". */
function whenShort(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  const day = days === 0 ? 'today' : days === 1 ? 'yesterday' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `${day}, ${time}`;
}

/** "Synced 2026-11-19 to 2026-12-10: …" → "Synced Nov 19 to Dec 10: …" */
const prettyDates = (s: string) => s.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y, m, d) => new Date(Number(y), Number(m) - 1, Number(d)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
