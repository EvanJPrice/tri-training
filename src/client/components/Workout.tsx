import { useState, type FormEvent } from 'react';
import { sportOf, type Coverage } from '../../shared/compliance.ts';
import { addDays, formatShortDate, todayLocal, weekdayIndex, weekdayName } from '../../shared/dates.ts';
import type { ActivitySummary, PlannedSession } from '../../shared/types.ts';
import { api, type DayItem } from '../api.ts';
import { fmtClock } from '../../shared/schedule.ts';
import { formatPace } from '../../shared/zones.ts';
import { COMPLIANCE, fmtDuration, SPORT_COLOR, SPORT_LABEL } from './format.ts';
import { PoolDay } from './PoolSchedule.tsx';
import { LiftedSets, LiftTargets } from './Lifts.tsx';
import { ActivityActions, LogForm, MarkDone, MarkFull } from './LogWorkout.tsx';
import { WorkoutText } from './WorkoutText.tsx';
import { TestResults } from './TestResults.tsx';
import { testKindOf } from '../../shared/detect.ts';
import { Recordings } from './Recordings.tsx';

export function itemKey(it: DayItem): string {
  return it.planned?.uid ?? it.activity?.id ?? 'x';
}

export function shortName(it: DayItem): string {
  const name = it.planned?.name ?? it.activity?.name ?? it.activity?.type.replace(/([a-z])([A-Z])/g, '$1 $2') ?? '';
  return name.replace(/^(Swim|Bike|Run|Strength) · /, '');
}

const dayLabel = (iso: string) => `${weekdayName(weekdayIndex(iso)).slice(0, 3)} ${formatShortDate(iso)}`;

/** What you changed, in words: "Moved from Tue Nov 17 · 45 min (plan 1:00) · easy version". */
export function changeSummary(p: PlannedSession): string[] {
  return [
    p.added && 'Added by you',
    p.planDate && `Moved from ${dayLabel(p.planDate)}`,
    p.pinnedStart && `Your time ${fmtClock(p.pinnedStart)}`,
    p.planMovingTimeSec && `${fmtDuration(p.movingTimeSec)} (plan ${fmtDuration(p.planMovingTimeSec)})`,
    p.easy && 'Easy version',
    p.note && 'Has a note',
  ].filter((x): x is string => Boolean(x));
}

const isEdited = (p?: PlannedSession) => Boolean(p && (p.planDate || p.pinnedStart || p.planMovingTimeSec || p.easy || p.note));

/** Compact calendar card: sport, name, one line of numbers. Background shows compliance. */
export function WorkoutCard({ it, onClick, draggable }: { it: DayItem; onClick?: () => void; draggable?: boolean }) {
  const sport = it.planned?.sport ?? sportOf(it.activity?.type ?? '') ?? 'Other';
  const done = it.activity;
  const meta = done
    ? `${done.distance ? `${fmtDistance(done.distance, sportOf(done.type))} · ` : ''}${done.pool_length ? `${done.pool_length} m pool · ` : ''}${fmtDuration(done.moving_time ?? 0)}${done.icu_training_load ? ` · ${done.icu_training_load} TSS` : ''}`
    : it.planned
      ? `${fmtDuration(it.planned.movingTimeSec)}${it.planned.tss ? ` · ${it.planned.tss} TSS` : ''}`
      : '';
  return (
    <button
      className={`wcard c-${it.compliance}${isEdited(it.planned) ? ' edited' : ''}`}
      onClick={onClick}
      title={[it.markedDone ? 'Done' : COMPLIANCE[it.compliance].label, ...(it.planned ? changeSummary(it.planned) : [])].join(' · ')}
      draggable={draggable}
      onDragStart={draggable ? (e) => { e.dataTransfer.setData('text/plain', it.planned!.uid); e.dataTransfer.effectAllowed = 'move'; } : undefined}
    >
      <span className="w-sport" style={{ color: SPORT_COLOR[sport] }}>{SPORT_LABEL[sport as 'Swim'] ?? sport}{isEdited(it.planned) && <span className="w-edited" aria-label="changed"> ✎</span>}</span>
      <span className="w-name">{shortName(it)}</span>
      <span className="w-meta">
        {(done || it.markedDone) && <span className="check" style={{ color: COMPLIANCE[it.compliance].color }}>{it.markedDone ? '✓' : '●'}</span>}
        {!done && it.planned?.start ? <span className="w-time">{fmtClock(it.planned.start)} · </span> : null}
        {meta}
      </span>
      {it.extras?.length ? <span className="w-extra">{extrasText(it.extras, it)}</span> : null}
    </button>
  );
}

/** A workout you removed, shown faded in the calendar so it can be restored. */
export function SkippedCard({ s, onClick }: { s: PlannedSession; onClick: () => void }) {
  return (
    <button className="wcard skipped" onClick={onClick} title="Removed">
      <span className="w-sport">Removed</span>
      <span className="w-name">{s.name.replace(/^(Swim|Bike|Run|Strength) · /, '')}</span>
    </button>
  );
}

const fmtDistance = (m: number, sport: string | null) => (sport === 'Swim' ? `${Math.round(m).toLocaleString()} m` : `${(m / 1000).toFixed(1)} km`);

/** Where a short run or ride that went with a workout was going: the gym, run club, or just there. */
const extraWhere = (it: DayItem) =>
  it.planned?.sport === 'WeightTraining' || sportOf(it.activity?.type ?? '') === 'WeightTraining' ? 'to the gym' : /run club/i.test(it.planned?.name ?? it.activity?.name ?? '') ? 'to run club' : 'getting there';

const tripMeta = (x: ActivitySummary) => `${fmtDuration(x.moving_time ?? 0)}${x.distance ? `, ${(x.distance / 1000).toFixed(1)} km` : ''}`;

/** The trips that got you to a workout, in a few words: "+ 7 min to the gym, 1.2 km" or "+ 2 trips to run club, 17 min, 2.6 km". */
export function extrasText(extras: ActivitySummary[], it: DayItem): string {
  const secs = extras.reduce((n, x) => n + (x.moving_time ?? 0), 0);
  const m = extras.reduce((n, x) => n + (x.distance ?? 0), 0);
  const km = m ? `, ${(m / 1000).toFixed(1)} km` : '';
  return extras.length === 1 ? `+ ${fmtDuration(secs)} ${extraWhere(it)}${km}` : `+ ${extras.length} trips ${extraWhere(it)}, ${fmtDuration(secs)}${km}`;
}

/** The trips that got you to a workout, each opening its own recording (to edit or remove it). */
function Extras({ extras, onChanged }: { extras: ActivitySummary[]; onChanged?: (session?: PlannedSession) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <h3>Getting there</h3>
      <div className="stack">
        {extras.map((x) => (
          <div key={x.id}>
            <button className="wcard" onClick={() => setOpen(open === x.id ? null : x.id)} aria-expanded={open === x.id}>
              <span className="w-name">{x.name ?? x.type}</span>
              <span className="w-meta">{fmtClock(x.start_date_local.slice(11, 16))} · {tripMeta(x)}{x.icu_training_load ? ` · ${x.icu_training_load} TSS` : ''}</span>
            </button>
            {open === x.id && <WorkoutDetail it={{ activity: x, compliance: 'grey' }} onChanged={onChanged} />}
          </div>
        ))}
      </div>
    </>
  );
}

const MEASURE_LABEL = { time: 'Time', distance: 'Distance', load: 'Load' } as const;

/** Planned vs done for time, distance and load, as bars. The colour comes from time or distance, whichever is further off. */
function CoverageBars({ c, sport, planIf }: { c: Coverage; sport: string; planIf?: number }) {
  const est = c.measures.find((m) => m.key === 'distance' && m.estimated);
  const fmt = (key: string, v: number) => (key === 'time' ? fmtDuration(v) : key === 'distance' ? fmtDistance(v, sport) : `${Math.round(v)} TSS`);
  const planSecs = c.measures[0]!.planned;
  const usual = est && (sport === 'Run' ? `${formatPace(planSecs / (est.planned / 1000))} /km` : `${((est.planned / planSecs) * 3.6).toFixed(1)} km/h`);
  return (
    <div className="coverage">
      {c.measures.map((m) => {
        const pct = Math.round(m.ratio * 100);
        return (
          <div key={m.key} className={`cov-row${m.key === c.basis ? ' basis' : ''}`}>
            <span className="cov-label">{MEASURE_LABEL[m.key]}</span>
            <span className="cov-bar"><i style={{ width: `${Math.min(100, pct)}%` }} className={pct < 80 ? 'short' : pct > 120 ? 'over' : ''} /></span>
            <span className="cov-text">
              {fmt(m.key, m.done)} of {m.estimated ? '≈ ' : ''}{fmt(m.key, m.planned)} · <b>{pct}%</b>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** "Recorded: Pool Swim · 2:11 pm", so you can see which recording a planned workout was matched with. */
function Recorded({ a }: { a: ActivitySummary }) {
  const at = a.start_date_local.slice(11, 16);
  return (
    <p className="recorded">
      Recorded: {a.name ?? a.type}{at && at !== '00:00' ? ` · ${fmtClock(at)}` : ''}
      {a.pool_length ? ` · ${a.pool_length} m pool${a.lengths ? `, ${a.lengths} lengths` : ''}` : ''}
      {a.parts && (
        <span className="hint">
          {' '}· {a.parts.length} parts ({a.parts.map((x) => `${fmtClock(x.start_date_local.slice(11, 16))}, ${fmtDuration(x.moving_time ?? 0)}`).join(' + ')})
        </span>
      )}
    </p>
  );
}

/** Full breakdown of one workout, shown in the drawer. `onChanged` enables editing. */
/** `showPool`, `showLifts` and `showRecordings` are off on a share link: pool times, lifting weights and recording details are yours alone. */
export function WorkoutDetail({ it, onChanged, showPool = true, showLifts = true, showRecordings = true }: { it: DayItem; onChanged?: (session?: PlannedSession) => void; showPool?: boolean; showLifts?: boolean; showRecordings?: boolean }) {
  const p = it.planned;
  const a = it.activity;
  const cov = it.coverage;
  const testKind = (p && testKindOf(p.name)) ?? (a && testKindOf(a.name ?? '')) ?? null;
  const markFull = p && onChanged && p.date <= todayLocal() ? <MarkFull it={it} onDone={() => onChanged()} /> : null;
  if (p?.skipped) {
    return (
      <div className="wdetail">
        <p className="when">Removed · planned for {dayLabel(p.planDate ?? p.date)}</p>
        {onChanged && <WorkoutEditor p={p} onChanged={onChanged} />}
      </div>
    );
  }
  return (
    <div className="wdetail">
      {p?.start && p.end && <p className="when">{fmtClock(p.start)} – {fmtClock(p.end)}{p.timeNote ? <span className="hint"> · {p.timeNote}</span> : null}</p>}
      {p && isEdited(p) && <p className="changed">✎ {changeSummary(p).join(' · ')}</p>}
      <span className="pill" style={{ background: COMPLIANCE[it.compliance].color }}>
        {it.markedDone ? 'Done' : `${COMPLIANCE[it.compliance].label}${cov ? ` · ${Math.round(cov.ratio * 100)}% of the planned ${cov.basis}` : ''}`}
      </span>
      {a && p && <Recorded a={a} />}
      {cov && p ? (
        <CoverageBars c={cov} sport={p.sport} planIf={p.if} />
      ) : (
        <table className="mini">
          <thead>
            <tr><th /><th>Duration</th><th>Distance</th><th>TSS</th><th>IF</th></tr>
          </thead>
          <tbody>
            {p && (
              <tr>
                <td>Planned</td>
                <td>{fmtDuration(p.movingTimeSec)}</td>
                <td>{p.distanceM ? fmtDistance(p.distanceM, p.sport) : '—'}</td>
                <td>{p.tss ?? '—'}</td>
                <td>{p.if ?? '—'}</td>
              </tr>
            )}
            {a && (
              <tr>
                <td>Completed</td>
                <td>{fmtDuration(a.moving_time ?? 0)}</td>
                <td>{a.distance ? fmtDistance(a.distance, sportOf(a.type)) : '—'}</td>
                <td>{a.icu_training_load ?? '—'}</td>
                <td>—</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      {!a && it.markedDone && markFull && <div className="row">{markFull}</div>}
      {a?.description && (sportOf(a.type) === 'WeightTraining' ? <LiftedSets text={a.description} /> : <WorkoutText text={a.description} />)}
      {a && showRecordings && <Recordings key={a.id} a={a} />}
      {a && <ActivityActions key={a.id} a={a} lead={markFull} onChanged={onChanged ? () => onChanged() : undefined} />}
      {it.extras?.length ? <Extras extras={it.extras} onChanged={onChanged} /> : null}
      {p && onChanged && !a && !it.markedDone && p.date <= todayLocal() && <MarkDone p={p} onDone={() => onChanged()} />}
      {p && onChanged && !a && <WorkoutEditor p={p} canLog={!it.markedDone && p.date <= todayLocal()} onChanged={onChanged} />}
      {testKind && onChanged && (a || (p && p.date <= todayLocal())) && (
        <TestResults kind={testKind} date={a ? a.start_date_local.slice(0, 10) : p!.date} activityId={a ? String(a.id) : undefined} onSaved={() => onChanged()} />
      )}
      {showPool && p?.sport === 'Swim' && !a && <PoolDay date={p.date} start={p.start} end={p.end} />}
      {p && (
        <>
          <h3>Workout</h3>
          {showLifts && p.lifts?.length ? <LiftTargets lifts={p.lifts} description={p.description} /> : <WorkoutText text={p.description} />}
        </>
      )}
    </div>
  );
}

type Panel = 'log' | 'move' | 'change' | null;

/** Days to offer as one-click moves: the coming week, or the workout's own week if that's later. */
function moveDays(p: PlannedSession, today: string): string[] {
  const from = p.date > addDays(today, 6) ? addDays(p.date, -weekdayIndex(p.date)) : today;
  return Array.from({ length: 7 }, (_, i) => addDays(from, i));
}

/**
 * What you can do with one planned workout: reschedule it, change it, or remove it, as buttons that open
 * their own panel. Changes go to the app, Google Calendar and (through intervals.icu) your watch.
 * "Reset to plan" undoes them all; a removed workout can be restored.
 */
export function WorkoutEditor({ p, canLog = false, onChanged }: { p: PlannedSession; canLog?: boolean; onChanged: (session?: PlannedSession) => void }) {
  const today = todayLocal();
  const planMins = Math.round((p.planMovingTimeSec ?? p.movingTimeSec) / 60);
  const nowMins = Math.round(p.movingTimeSec / 60);
  const [panel, setPanel] = useState<Panel>(null);
  const [date, setDate] = useState(p.date);
  const [pinTime, setPinTime] = useState(Boolean(p.pinnedStart));
  const [time, setTime] = useState(p.pinnedStart ?? p.start ?? '17:30');
  const [mins, setMins] = useState(String(nowMins));
  const [easy, setEasy] = useState(Boolean(p.easy));
  const [note, setNote] = useState(p.note ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const edited = isEdited(p) || p.skipped;

  const run = async (fn: () => Promise<{ session?: PlannedSession; sync?: string } | undefined>, done: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fn();
      const got = r?.session && !r.session.skipped ? Math.round(r.session.movingTimeSec / 60) : null;
      const asked = Number(mins);
      const short = got != null && asked !== nowMins && Math.abs(got - asked) > 5
        ? ` Needs ${got} min${!easy && p.canEasy ? '; try the easy version' : ''}.`
        : '';
      setMsg(`${done}${short}${r?.sync ? ` ${r.sync}` : ''}`);
      setPanel(null);
      onChanged(r?.session);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const move = (e: FormEvent) => {
    e.preventDefault();
    return run(() => api.editSession(p.uid, { date, start: pinTime ? time : null }), `Moved to ${dayLabel(date)}.`);
  };
  const change = (e: FormEvent) => {
    e.preventDefault();
    const m = Number(mins);
    const patch = {
      ...(m !== nowMins ? { mins: m } : {}),
      ...(p.canEasy || p.easy ? { easy } : {}),
      note: note.trim() || null,
    };
    return run(() => api.editSession(p.uid, patch), 'Saved.');
  };
  const reset = () => run(() => api.resetSession(p.uid), 'Back to the plan.');

  if (p.skipped) {
    return (
      <div className="wactions">
        <div className="row">
          <button disabled={busy} onClick={() => run(() => api.editSession(p.uid, { skip: false }), 'Restored.')}>Restore workout</button>
          {(p.planDate || isEdited(p)) && <button className="secondary" disabled={busy} onClick={reset}>Reset to plan</button>}
        </div>
        {msg && <p className="hint">{msg}</p>}
      </div>
    );
  }

  const tab = (key: Exclude<Panel, null>, label: string) => (
    <button type="button" className={`secondary${panel === key ? ' on' : ''}`} aria-pressed={panel === key} disabled={busy} onClick={() => { setMsg(null); setPanel(panel === key ? null : key); }}>
      {label}
    </button>
  );

  return (
    <div className="wactions">
      <div className="row">
        {canLog && tab('log', 'Log with changes')}
        {tab('move', 'Reschedule')}
        {tab('change', 'Change')}
        {p.added ? (
          <button type="button" className="secondary danger" disabled={busy} onClick={() => window.confirm('Delete this workout you added?') && run(() => api.resetSession(p.uid), 'Deleted.')}>
            Delete
          </button>
        ) : (
          <button type="button" className="secondary danger" disabled={busy} onClick={() => run(() => api.editSession(p.uid, { skip: true }), 'Removed.')}>
            Remove
          </button>
        )}
        {edited && !p.added && <button type="button" className="link" disabled={busy} onClick={reset}>Reset to plan</button>}
      </div>

      {panel === 'log' && (
        <div className="wpanel">
          <LogForm planned={p} onDone={() => { setPanel(null); onChanged(); }} />
        </div>
      )}

      {panel === 'move' && (
        <form className="wpanel" onSubmit={move}>
          <div className="day-chips" role="group" aria-label="Move to">
            {moveDays(p, today).map((d) => (
              <button type="button" key={d} className={`chip${d === date ? ' on' : ''}`} aria-pressed={d === date} onClick={() => setDate(d)}>
                <b>{weekdayName(weekdayIndex(d)).slice(0, 3)}</b>
                <span>{formatShortDate(d)}</span>
              </button>
            ))}
          </div>
          <div className="edit-grid">
            <label>Or pick a date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
            <label>
              <span><input type="checkbox" checked={pinTime} onChange={(e) => setPinTime(e.target.checked)} /> Set a time</span>
              <input type="time" step={300} value={time} disabled={!pinTime} onChange={(e) => setTime(e.target.value)} />
            </label>
          </div>
          <div className="row">
            <button type="submit" disabled={busy || (date === p.date && (pinTime ? time === p.pinnedStart : !p.pinnedStart))}>{busy ? 'Saving…' : `Move to ${dayLabel(date)}`}</button>
            <button type="button" className="link" onClick={() => setPanel(null)}>Cancel</button>
          </div>
        </form>
      )}

      {panel === 'change' && (
        <form className="wpanel" onSubmit={change}>
          <div className="edit-grid">
            <label>Duration (min)<input type="number" min={10} max={480} step={5} value={mins} onChange={(e) => setMins(e.target.value)} required /></label>
            {(p.canEasy || p.easy) && (
              <label className="check"><input type="checkbox" checked={easy} onChange={(e) => setEasy(e.target.checked)} /> Easy version</label>
            )}
          </div>
          <p className="hint">Plan: {fmtDuration(planMins * 60)}</p>
          <label className="note">Note<textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="row">
            <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" className="link" onClick={() => setPanel(null)}>Cancel</button>
          </div>
        </form>
      )}

      {msg && <p className="hint">{msg}</p>}
    </div>
  );
}
