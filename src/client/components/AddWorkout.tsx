import { useEffect, useState, type CSSProperties } from 'react';
import { formatShortDate, todayLocal, weekdayIndex, weekdayName } from '../../shared/dates.ts';
import { fmtClock } from '../../shared/schedule.ts';
import type { Sport } from '../../shared/types.ts';
import type { AddTime } from '../../shared/edits.ts';
import type { AddOption } from '../../shared/workouts.ts';
import { api, type DayItem } from '../api.ts';
import { fmtDuration, SPORT_COLOR, SPORT_LABEL } from './format.ts';

const SPORTS: Sport[] = ['Swim', 'Ride', 'Run', 'WeightTraining'];

const dayName = (iso: string) => (iso === todayLocal() ? 'today' : `${weekdayName(weekdayIndex(iso))} ${formatShortDate(iso)}`);
const clampMins = (m: number) => Math.min(480, Math.max(10, m));

type Option = AddOption & { time: AddTime | null };

const timeNote = (t: AddTime) => {
  const slot = t.slot ? t.slot[0]!.toUpperCase() + t.slot.slice(1) : null;
  return t.auto ? slot ?? '' : slot ?? 'Next free time';
};

/**
 * Add a planned workout to a day: pick a sport, then tap one of this week's workouts to move it here, or one of the
 * plan's workouts for this phase to add it. Either way it goes to intervals.icu and your watch like the rest of the plan.
 */
export function AddWorkout({ date, days, onDone }: { date: string; days: Array<{ date: string; items: DayItem[] }>; onDone: (message: string) => void }) {
  const [sport, setSport] = useState<Sport | null>(null);
  const [options, setOptions] = useState<Option[] | null>(null);
  const [pick, setPick] = useState<Option | null>(null);
  const [mins, setMins] = useState(0);
  const [time, setTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!sport) return;
    let live = true;
    setOptions(null);
    setPick(null);
    setMsg(null);
    api.addOptions(date, sport).then((o) => live && setOptions(o)).catch((e: Error) => live && setMsg(e.message));
    return () => { live = false; };
  }, [date, sport]);

  // This week's workouts of the sport, on other days and not done yet: moving one here keeps the week as planned.
  const movable = days
    .flatMap((d) => d.items)
    .filter((it) => it.planned && !it.activity && !it.markedDone && it.planned.sport === sport && it.planned.date !== date);

  const run = async (fn: () => Promise<{ sync?: string }>, done: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fn();
      onDone(`${done}${r.sync ? ` ${r.sync}` : ''}`);
    } catch (e) {
      setMsg((e as Error).message);
      setBusy(false);
    }
  };

  const choose = (o: Option) => {
    setPick(pick?.kind === o.kind ? null : o);
    setMins(o.mins);
    setTime(o.time?.start ?? '');
  };
  // A time you change is kept as yours; the schedule's own suggestion stays free to move with your day.
  const startFor = (o: Option) => (time && (time !== o.time?.start || !o.time.auto) ? time : undefined);
  const where = dayName(date);

  return (
    <div className="add-workout">
      <div className="add-sports" role="group" aria-label="Sport">
        {SPORTS.map((s) => (
          <button key={s} type="button" className={`add-sport${sport === s ? ' on' : ''}`} aria-pressed={sport === s} onClick={() => setSport(s)} style={{ '--sport': SPORT_COLOR[s] } as CSSProperties}>
            {SPORT_LABEL[s]}
          </button>
        ))}
      </div>

      {sport && movable.length > 0 && (
        <section>
          <h3>Move one from this week</h3>
          <div className="add-list">
            {movable.map((it) => (
              <button key={it.planned!.uid} type="button" className="add-option" disabled={busy} onClick={() => run(() => api.editSession(it.planned!.uid, { date }), `Moved ${it.planned!.name} to ${where}.`)}>
                <span className="add-option-top">
                  <b>{it.planned!.name}</b>
                  <span className="add-go">Move here</span>
                </span>
                <span className="hint">
                  Planned {weekdayName(weekdayIndex(it.planned!.date))}{it.compliance === 'red' ? ' (missed)' : ''} · {fmtDuration(it.planned!.movingTimeSec)}{it.planned!.tss ? ` · ${it.planned!.tss} TSS` : ''}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {sport && (
        <section>
          <h3>{movable.length ? 'Or add a new one' : 'Add one'}</h3>
          {!options && !msg && <p className="hint">Loading…</p>}
          {options?.length === 0 && <p className="hint">Outside the plan.</p>}
          <div className="add-list">
            {options?.map((o) => {
              const on = pick?.kind === o.kind;
              const tss = o.tss ? Math.round((o.tss * mins) / o.mins) : null;
              return (
                <div key={o.kind} className={`add-option${on ? ' on' : ''}`}>
                  <button type="button" className="add-option-main" aria-expanded={on} disabled={busy} onClick={() => choose(o)}>
                    <span className="add-option-top">
                      <b>{o.name}</b>
                      <span className={`add-effort ${o.effort.toLowerCase()}`}>{o.effort}</span>
                    </span>
                    <span className="hint">{fmtDuration(o.mins * 60)}{o.tss ? ` · ${o.tss} TSS` : ''}</span>
                  </button>
                  {on && (
                    <div className="add-confirm">
                      {o.sport !== 'WeightTraining' && (
                        <div className="add-stepper" role="group" aria-label="Duration">
                          <button type="button" className="secondary" onClick={() => setMins((m) => clampMins(m - 5))} aria-label="5 minutes shorter" disabled={busy || mins <= 10}>−</button>
                          <span><b>{fmtDuration(mins * 60)}</b>{tss ? <span className="muted"> · ≈ {tss} TSS</span> : null}</span>
                          <button type="button" className="secondary" onClick={() => setMins((m) => clampMins(m + 5))} aria-label="5 minutes longer" disabled={busy || mins >= 480}>+</button>
                        </div>
                      )}
                      <label className="add-time">
                        <span>Time</span>
                        <input type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} />
                        <span className="muted">
                          {time === o.time?.start ? timeNote(o.time) : time ? 'Your time' : ''}
                        </span>
                      </label>
                      <button type="button" className="add-go-button" disabled={busy} onClick={() => run(() => api.addSession({ kind: o.kind, date, mins, start: startFor(o) }), `Added ${o.name} ${where === 'today' ? 'today' : `on ${where}`}${time ? ` at ${fmtClock(time)}` : ''}.`)}>
                        {busy ? 'Adding…' : `Add to ${where}${time ? ` at ${fmtClock(time)}` : ''}`}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
      {msg && <p className="error">{msg}</p>}
    </div>
  );
}
