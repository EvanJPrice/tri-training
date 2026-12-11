import { useEffect, useState, type FormEvent } from 'react';
import type { NewTestResult, TestResult } from '../../shared/types.ts';
import { formatPace, parseDuration } from '../../shared/zones.ts';
import { api } from '../api.ts';

type Kind = 'css' | 'run-30' | 'bike-30';
type Field = { key: string; label: string; time?: boolean };

const FIELDS: Record<Kind, Field[]> = {
  css: [{ key: 't400', label: '400 m (m:ss)', time: true }, { key: 't200', label: '200 m (m:ss)', time: true }],
  'run-30': [{ key: 'avgHrLast20', label: 'Avg HR, last 20 min' }, { key: 'distanceKm', label: 'Distance in 30 min (km)' }],
  'bike-30': [{ key: 'avgHrLast20', label: 'Avg HR, last 20 min' }, { key: 'avgPower30', label: 'Avg power, 30 min (W)' }],
};

const show = (f: Field, v: unknown) => (v == null ? '' : f.time ? formatPace(Number(v)) : String(v));

/** What the numbers make: "CSS 1:58 /100 m", "LTHR 170 · threshold pace 5:00 /km". */
function derived(kind: Kind, v: Record<string, number | undefined>): string {
  if (kind === 'css') return v.t400 && v.t200 && v.t400 > v.t200 ? `CSS ${formatPace((v.t400 - v.t200) / 2)} /100 m` : '';
  const parts = [v.avgHrLast20 && `LTHR ${v.avgHrLast20}`];
  if (kind === 'run-30') parts.push(v.distanceKm && `threshold pace ${formatPace(1800 / v.distanceKm)} /km`);
  else parts.push(v.avgPower30 && `FTP ${Math.round(v.avgPower30)} W`);
  return parts.filter(Boolean).join(' · ');
}

/**
 * A field test's results on its workout. The server reads them from the recording and saves them as your new
 * benchmarks (zones, paces and the watch's targets follow); here you can correct them (saving replaces that day's
 * result) or delete them. Without a recording, you type them in.
 */
export function TestResults({ kind, date, activityId, onSaved }: { kind: Kind; date: string; activityId?: string; onSaved: () => void }) {
  const fields = FIELDS[kind];
  const [saved, setSaved] = useState<TestResult | null>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [initial, setInitial] = useState<Record<string, string>>({});
  const [fromRecording, setFromRecording] = useState(false);
  const [doubt, setDoubt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.testResult(kind, date, activityId).then(
      (r) => {
        if (!live) return;
        const src = (r.saved ?? r.found ?? {}) as Record<string, unknown>;
        const v = Object.fromEntries(fields.map((f) => [f.key, show(f, src[f.key])]));
        setSaved(r.saved);
        setVals(v);
        setInitial(v);
        setFromRecording(!r.saved && Boolean(r.found));
        setDoubt(r.doubt ?? null);
        if (r.justSaved) onSaved(); // your benchmarks just changed: refresh what shows them
      },
      () => {},
    );
    return () => { live = false; };
  }, [kind, date, activityId]);

  const nums = Object.fromEntries(fields.map((f) => [f.key, vals[f.key]?.trim() ? (f.time ? parseDuration(vals[f.key]!) : Number(vals[f.key])) : undefined])) as Record<string, number | undefined>;
  const unchanged = fields.every((f) => (vals[f.key] ?? '') === (initial[f.key] ?? ''));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (kind === 'css' && !(nums.t400! > nums.t200! && nums.t200! > 0)) return setMsg('Enter both times as m:ss, the 400 m slower than the 200 m.');
    if (kind !== 'css' && fields.every((f) => nums[f.key] == null)) return setMsg('Enter at least one number.');
    const clean = Object.fromEntries(Object.entries(nums).filter(([, v]) => v != null && Number.isFinite(v)));
    setBusy(true);
    try {
      const r = await api.addTest({ kind, date, ...clean } as NewTestResult, saved?.id);
      setSaved(r);
      setInitial(vals);
      setFromRecording(false);
      setMsg(r.sync ?? null);
      onSaved();
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!saved) return;
    setBusy(true);
    try {
      await api.deleteTest(saved.id);
      const blank = Object.fromEntries(fields.map((f) => [f.key, '']));
      setSaved(null);
      setVals(blank);
      setInitial(blank);
      setFromRecording(false);
      setMsg('Deleted.');
      onSaved();
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="test-results" onSubmit={save}>
      <h3>Results</h3>
      {fromRecording && doubt && (
        <p className="notice">Not saved: doesn't look like a test effort ({doubt}).</p>
      )}
      {saved?.hrLeftOut && unchanged && (
        <p className="notice">Saved without threshold HR: {saved.hrLeftOut}.</p>
      )}
      <div className="row">
        {fields.map((f) => (
          <label key={f.key}>
            {f.label}
            <input
              value={vals[f.key] ?? ''}
              onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}
              inputMode={f.time ? 'text' : 'decimal'}
              placeholder={f.time ? 'm:ss' : ''}
            />
          </label>
        ))}
        <button type="submit" disabled={busy || (Boolean(saved) && unchanged)}>
          {saved && unchanged ? '✓ Saved' : saved ? 'Save changes' : 'Save as new benchmark'}
        </button>
      </div>
      {derived(kind, nums) && <p className="derived">{derived(kind, nums)}</p>}
      {saved && (
        <div className="row">
          <button type="button" className="link" disabled={busy} onClick={remove}>Delete result</button>
        </div>
      )}
      {msg && <p className="hint">{msg}</p>}
    </form>
  );
}
