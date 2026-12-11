import { useEffect, useState } from 'react';
import { DEFAULT_SCHEDULE, fmtClock } from '../../shared/schedule.ts';
import type { SchedulePrefs } from '../../shared/types.ts';
import { api, type Athlete } from '../api.ts';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Working hours: workouts are timed before and after work on work days. */
export function WorkHoursCard({ athlete, onChange }: { athlete: Athlete | null; onChange: () => Promise<unknown> }) {
  const [p, setP] = useState<SchedulePrefs>(athlete?.settings.schedule ?? DEFAULT_SCHEDULE);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (athlete?.settings.schedule) setP(athlete.settings.schedule);
  }, [athlete]);

  const set = <K extends keyof SchedulePrefs>(k: K, v: SchedulePrefs[K]) => setP({ ...p, [k]: v });
  const toggleDay = (d: number) => set('workDays', p.workDays.includes(d) ? p.workDays.filter((x) => x !== d) : [...p.workDays, d].sort());
  const morningBy = Math.max(0, toMinutes(p.workStart) - p.bufferMins);
  const eveningFrom = toMinutes(p.workEnd) + p.bufferMins;

  const save = async () => {
    setMsg(null);
    try {
      const r = await api.updateSettings({ schedule: p });
      setMsg(r.sync ? `Saved. ${r.sync}` : 'Saved.');
      await onChange();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <section className="card">
      <h2>Working hours</h2>
      <p className="hint">Swim by {fmtClock(morningBy)} · other from {fmtClock(eveningFrom)} · weekends from {fmtClock(p.weekendStart)}</p>
      <div className="days-picker" role="group" aria-label="Work days">
        {DAYS.map((d, i) => (
          <label key={d}><input type="checkbox" checked={p.workDays.includes(i)} onChange={() => toggleDay(i)} />{d}</label>
        ))}
      </div>
      <div className="hours-grid">
        <label>Work starts<input type="time" value={p.workStart} onChange={(e) => set('workStart', e.target.value)} /></label>
        <label>Work ends<input type="time" value={p.workEnd} onChange={(e) => set('workEnd', e.target.value)} /></label>
        <label>Buffer around work (min)<input type="number" min={0} max={120} value={p.bufferMins} onChange={(e) => set('bufferMins', Number(e.target.value))} /></label>
        <label>Earliest start<input type="time" value={p.earliest} onChange={(e) => set('earliest', e.target.value)} /></label>
        <label>Latest finish<input type="time" value={p.latest} onChange={(e) => set('latest', e.target.value)} /></label>
        <label>Weekend start<input type="time" value={p.weekendStart} onChange={(e) => set('weekendStart', e.target.value)} /></label>
      </div>
      <button onClick={save}>Save working hours</button>
      {msg && <p className="hint">{msg}</p>}
    </section>
  );
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}
