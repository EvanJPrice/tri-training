import { useEffect, useState, type FormEvent } from 'react';
import { formatShortDate, todayLocal } from '../../shared/dates.ts';
import { api, type WeightEntry } from '../api.ts';
import { liftChartFrom, useLifts } from './Lifts.tsx';
import { DexaLine } from './HealthTests.tsx';
import { ProgressChart } from './ProgressChart.tsx';

export type Unit = 'kg' | 'lb';
export const LB = 0.45359237;
const KEY = 'weight-unit';
export const toUnit = (kg: number, u: Unit) => Math.round((u === 'lb' ? kg / LB : kg) * 10) / 10;
const fmt = (v: number) => v.toFixed(1);

/** The unit you picked on the Body weight card, if any. */
export function savedUnit(): Unit | null {
  try {
    const u = localStorage.getItem(KEY);
    return u === 'kg' || u === 'lb' ? u : null;
  } catch {
    return null;
  }
}

/** Strength tab, under Lifting: log your body weight and see it across the season. */
export function BodyWeightCard() {
  const [entries, setEntries] = useState<WeightEntry[] | null>(null);
  const [lifts] = useLifts();
  const [picked, setPicked] = useState<Unit | null>(savedUnit);
  // Until you pick one, the unit you lift in.
  const unit: Unit = picked ?? lifts?.unit ?? 'kg';
  const [date, setDate] = useState(todayLocal());
  const [value, setValue] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => api.weights().then(setEntries, () => setEntries([]));
  useEffect(() => {
    load();
  }, []);

  const pick = (u: Unit) => {
    setPicked(u);
    try {
      localStorage.setItem(KEY, u);
    } catch {
      // remembered for this visit only
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const n = Number(value);
    if (!(n > 0)) return setMsg('Enter your weight.');
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.saveWeight(date, unit === 'lb' ? n * LB : n);
      setValue('');
      setMsg(r.sync ?? 'Saved.');
      await load();
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (d: string) => {
    const r = await api.deleteWeight(d);
    setMsg(r.sync ?? null);
    await load();
  };

  const points = (entries ?? []).map((x) => ({ date: x.date, value: toUnit(x.kg, unit) }));
  const shown = points.filter((p) => p.date >= liftChartFrom());
  const first = shown[0];
  const change = shown.length > 1 ? Math.round((shown.at(-1)!.value - first!.value) * 10) / 10 : null;
  const recent = [...(entries ?? [])].reverse().slice(0, 5);

  return (
    <section className="card">
      <div className="row space">
        <h2>Body weight</h2>
        <div className="segmented">
          <button className={unit === 'kg' ? 'on' : ''} onClick={() => pick('kg')}>kg</button>
          <button className={unit === 'lb' ? 'on' : ''} onClick={() => pick('lb')}>lb</button>
        </div>
      </div>
      {entries === null ? (
        <p className="hint">Loading…</p>
      ) : shown.length ? (
        <div className="progress-charts">
          <ProgressChart
            label="Body weight"
            unit={unit}
            fmt={fmt}
            points={points}
            from={liftChartFrom()}
            pad={unit === 'lb' ? 2 : 1}
            sub={change != null ? `${change === 0 ? 'no change' : `${change > 0 ? '+' : '−'}${fmt(Math.abs(change))} ${unit}`} since ${formatShortDate(first!.date)}` : `logged ${formatShortDate(first!.date)}`}
          />
        </div>
      ) : (
        <p className="hint">Nothing logged yet.</p>
      )}
      <DexaLine unit={unit} />
      <form className="row weight-form" onSubmit={submit}>
        <input type="date" aria-label="Date" value={date} max={todayLocal()} onChange={(e) => e.target.value && setDate(e.target.value)} required />
        <input type="number" inputMode="decimal" step="0.1" min="1" aria-label={`Weight (${unit})`} placeholder={unit === 'lb' ? '165.0' : '75.0'} value={value} onChange={(e) => setValue(e.target.value)} required />
        <button type="submit" disabled={busy}>{busy ? 'Saving…' : `Log ${unit}`}</button>
      </form>
      {msg && <p className="hint">{msg}</p>}
      {recent.length > 0 && (
        <ul className="tests">
          {recent.map((x) => (
            <li key={x.date}>
              <span className="date">{formatShortDate(x.date)} {x.date.slice(0, 4)}</span>
              <span>{x.from === 'intervals' && <span className="muted" title="From intervals.icu">icu</span>}</span>
              <span className="value">{fmt(toUnit(x.kg, unit))} {unit}</span>
              {x.from === 'dashboard' ? <button className="link" aria-label="Delete weight" onClick={() => remove(x.date)}>✕</button> : <span />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
