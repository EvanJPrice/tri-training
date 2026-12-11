import { useState, type FormEvent, type ReactNode } from 'react';
import { sportOf } from '../../shared/compliance.ts';
import { todayLocal } from '../../shared/dates.ts';
import { asPlannedTss, estimateLoad, LOG_SPORTS, RPE, type ManualLog } from '../../shared/logging.ts';
import type { ActivitySummary, PlannedSession, Sport } from '../../shared/types.ts';
import { api, type DayItem } from '../api.ts';
import { fmtDuration, SPORT_LABEL } from './format.ts';

const planName = (p: PlannedSession) => p.name.replace(/^(Swim|Bike|Run|Strength) · /, '');

/** The planned workout, done as written: its date, start, length, distance and TSS. */
function asWritten(p: PlannedSession): ManualLog {
  return {
    date: p.date,
    sport: p.sport,
    mins: Math.round(p.movingTimeSec / 60),
    name: planName(p),
    ...(p.start ? { start: p.start } : {}),
    ...(p.distanceM ? { distanceM: p.distanceM } : {}),
    ...(p.tss ? { tss: p.tss } : {}),
  };
}

type Hidden = { logId: string; watchName?: string; watchSecs?: number | null };

/** Your watch already recorded this sport that day: same workout (the watch's counts) or a separate one? */
function SameOrSeparate({ h, onDone }: { h: Hidden; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const keep = async () => {
    setBusy(true);
    try {
      await api.keepLog(h.logId, true);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="notice">
      <p>Your watch already recorded {h.watchName ? `"${h.watchName}"` : 'this sport'}{h.watchSecs ? ` (${fmtDuration(h.watchSecs)})` : ''} that day. Separate workout?</p>
      <div className="row">
        <button className="secondary" disabled={busy} onClick={onDone}>Same workout</button>
        <button disabled={busy} onClick={keep}>Separate: keep both</button>
        {err && <span className="hint">{err}</span>}
      </div>
    </div>
  );
}

/** One tap: log a planned workout as done, exactly as planned. */
export function MarkDone({ p, onDone }: { p: PlannedSession; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Hidden | null>(null);
  const mark = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.logWorkout(asWritten(p));
      if (r.hiddenBy) setHidden({ logId: r.id, watchName: r.hiddenBy.name, watchSecs: r.hiddenBy.moving_time });
      else onDone();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (hidden) return <SameOrSeparate h={hidden} onDone={onDone} />;
  return (
    <div className="row">
      <button disabled={busy} onClick={mark}>{busy ? 'Saving…' : '✓ Mark done'}</button>
      {msg && <span className="hint">{msg}</span>}
    </div>
  );
}

/**
 * Mark a planned workout done without touching what was recorded: for when the watch caught only part of it
 * (stopped early, wrong activity). It counts as the full planned workout; the recording stays as it is.
 */
export function MarkFull({ it, onDone }: { it: DayItem; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const p = it.planned!;
  const set = async (done: boolean) => {
    setBusy(true);
    setMsg(null);
    try {
      await api.markDone(p.uid, done);
      onDone();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (!it.markedDone && (!it.activity || it.compliance === 'green')) return null;
  return (
    <>
      <button className={it.markedDone ? 'secondary' : undefined} disabled={busy} onClick={() => set(!it.markedDone)}>
        {busy ? 'Saving…' : it.markedDone ? 'Undo mark done' : '✓ Mark done'}
      </button>
      {msg && <span className="hint">{msg}</span>}
    </>
  );
}

/**
 * Log a workout you did without the watch, or edit one you logged. With `planned`, it's filled in from the plan
 * and counts as that workout; with `existing`, from that workout. Saved to intervals.icu, so it counts everywhere.
 */
export function LogForm({ planned, existing, onDone }: { planned?: PlannedSession; existing?: ActivitySummary; onDone: () => void }) {
  const today = todayLocal();
  const exSport = existing ? sportOf(existing.type) : null;
  const [sport, setSport] = useState<Sport>(exSport ?? planned?.sport ?? 'Run');
  const [date, setDate] = useState(existing?.start_date_local.slice(0, 10) ?? (planned && planned.date <= today ? planned.date : today));
  const exStart = existing?.start_date_local.slice(11, 16);
  const [start, setStart] = useState(exStart && exStart !== '12:00' ? exStart : (planned?.start ?? ''));
  const [mins, setMins] = useState(String(existing ? Math.round((existing.moving_time ?? 0) / 60) : planned ? Math.round(planned.movingTimeSec / 60) : 45));
  const swim = sport === 'Swim';
  const distM = existing ? existing.distance : planned?.distanceM;
  const [dist, setDist] = useState(distM ? String(swim ? Math.round(distM) : Math.round(distM / 100) / 10) : '');
  // Default effort: what you said last time; "as planned" for a planned workout; otherwise keep the current TSS.
  const canAsPlanned = !existing && Boolean(planned?.tss);
  const canKeep = Boolean(existing && existing.icu_rpe == null && existing.icu_training_load != null);
  const [rpe, setRpe] = useState(existing?.icu_rpe ? String(existing.icu_rpe) : canKeep ? 'keep' : canAsPlanned ? 'plan' : '4');
  const [name, setName] = useState(existing?.name ?? '');
  const [notes, setNotes] = useState(existing?.description ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Hidden | null>(null);

  const secs = Number(mins) * 60;
  const fixed = rpe === 'plan' && planned?.tss ? asPlannedTss(planned.tss, planned.movingTimeSec, secs) : rpe === 'keep' ? (existing?.icu_training_load ?? null) : null;
  const load = fixed ?? estimateLoad(sport, secs, Number(rpe));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const d = Number(dist);
      const log: ManualLog = {
        date,
        sport,
        mins: Number(mins),
        ...(fixed != null ? { tss: fixed } : { rpe: Number(rpe) }),
        ...(start ? { start } : {}),
        ...(dist && d > 0 && sport !== 'WeightTraining' ? { distanceM: swim ? d : d * 1000 } : {}),
        ...(existing ? (name.trim() ? { name: name.trim() } : {}) : planned ? { name: planName(planned) } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      };
      if (existing) {
        await api.editLog(existing.id, log);
        setMsg('Saved.');
        onDone();
      } else {
        const r = await api.logWorkout(log);
        if (r.hiddenBy) setHidden({ logId: r.id, watchName: r.hiddenBy.name, watchSecs: r.hiddenBy.moving_time });
        else {
          setMsg('Logged.');
          onDone();
        }
      }
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (hidden) return <SameOrSeparate h={hidden} onDone={onDone} />;
  return (
    <form className="log-form" onSubmit={submit}>
      <div className="edit-grid">
        {(!planned || existing) && (
          <label>Sport
            <select value={sport} onChange={(e) => setSport(e.target.value as Sport)}>
              {LOG_SPORTS.map((s) => <option key={s} value={s}>{SPORT_LABEL[s] ?? s}</option>)}
            </select>
          </label>
        )}
        {existing && <label>Name<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>}
        <label>Date<input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required /></label>
        <label>Start<input type="time" value={start} onChange={(e) => setStart(e.target.value)} /></label>
        <label>Duration (min)<input type="number" min={1} max={960} value={mins} onChange={(e) => setMins(e.target.value)} required /></label>
        {sport !== 'WeightTraining' && (
          <label>Distance ({swim ? 'm' : 'km'})<input type="number" min={0} step={swim ? 25 : 0.1} value={dist} onChange={(e) => setDist(e.target.value)} /></label>
        )}
        <label>How hard
          <select value={rpe} onChange={(e) => setRpe(e.target.value)}>
            {canAsPlanned && <option value="plan">As planned</option>}
            {canKeep && <option value="keep">Keep current TSS</option>}
            {RPE.map((r) => <option key={r.rpe} value={r.rpe}>{r.rpe} · {r.label}</option>)}
          </select>
        </label>
      </div>
      <label className="note">Notes<textarea rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      {load != null && <p className="hint">{fixed != null ? '' : '≈ '}{load} TSS</p>}
      <div className="row">
        <button type="submit" disabled={busy}>{busy ? 'Saving…' : existing ? 'Save changes' : 'Log workout'}</button>
        {msg && <span className="hint">{msg}</span>}
      </div>
    </form>
  );
}

/** Fix a workout your watch recorded: sport (so it counts as the right planned workout), name, notes, effort. */
function WatchEditForm({ a, onDone }: { a: ActivitySummary; onDone: () => void }) {
  const [sport, setSport] = useState<Sport | ''>(sportOf(a.type) ?? '');
  const [name, setName] = useState(a.name ?? '');
  const [rpe, setRpe] = useState(a.icu_rpe ? String(a.icu_rpe) : '');
  const [notes, setNotes] = useState(a.description ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      // Only when changed: "Bike" also covers indoor rides, which shouldn't become outdoor ones.
      await api.editActivity(a.id, { ...(sport && sport !== sportOf(a.type) ? { sport } : {}), ...(name.trim() ? { name: name.trim() } : {}), notes: notes.trim(), rpe: rpe ? Number(rpe) : null });
      setMsg('Saved.');
      onDone();
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="log-form" onSubmit={submit}>
      <div className="edit-grid">
        <label>Sport
          <select value={sport} onChange={(e) => setSport(e.target.value as Sport)}>
            {!sport && <option value="">{a.type.replace(/([a-z])([A-Z])/g, '$1 $2')}</option>}
            {LOG_SPORTS.map((s) => <option key={s} value={s}>{SPORT_LABEL[s] ?? s}</option>)}
          </select>
        </label>
        <label>Name<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
        <label>How hard
          <select value={rpe} onChange={(e) => setRpe(e.target.value)}>
            <option value="">Not set</option>
            {RPE.map((r) => <option key={r.rpe} value={r.rpe}>{r.rpe} · {r.label}</option>)}
          </select>
        </label>
      </div>
      <label className="note">Notes<textarea rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      <div className="row">
        <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        {msg && <span className="hint">{msg}</span>}
      </div>
    </form>
  );
}

/** For a completed activity: where it came from, and edit/delete for what can be changed here. */
export function ActivityActions({ a, onChanged, lead }: { a: ActivitySummary; onChanged?: () => void; lead?: ReactNode }) {
  const [state, setState] = useState<'idle' | 'busy' | 'deleted' | 'replaced' | 'removed'>('idle');
  const [err, setErr] = useState<string | null>(null);
  const hevy = a.external_id?.startsWith('hevy-');
  const manual = a.source === 'MANUAL';
  if (state === 'deleted') return <p className="hint">Deleted.</p>;
  // Edits to a hand-logged workout save a new copy, so this panel's version is gone.
  if (state === 'replaced') return <p className="hint">Saved.</p>;
  const setRemoved = async (remove: boolean) => {
    if (remove && !window.confirm("Remove this recording?")) return;
    setState('busy');
    setErr(null);
    try {
      await api.removeRecording(a.id, remove);
      setState(remove ? 'removed' : 'idle');
      onChanged?.();
    } catch (e) {
      setErr((e as Error).message);
      setState(remove ? 'idle' : 'removed');
    }
  };
  if (state === 'removed')
    return (
      <div className="row">
        <button className="secondary" onClick={() => setRemoved(false)}>Restore</button>
        {err && <span className="hint">{err}</span>}
      </div>
    );
  const remove = async () => {
    if (!window.confirm('Delete this logged workout?')) return;
    setState('busy');
    setErr(null);
    try {
      await api.deleteLog(a.id);
      setState('deleted');
      onChanged?.();
    } catch (e) {
      setErr((e as Error).message);
      setState('idle');
    }
  };
  const setKeep = async (id: string, keep: boolean) => {
    setState('busy');
    setErr(null);
    try {
      await api.keepLog(id, keep);
      setState('idle');
      onChanged?.();
    } catch (e) {
      setErr((e as Error).message);
      setState('idle');
    }
  };
  const replacedLog = a.hiddenLog && (
    <div className="row">
      <span className="hint">
        Replaced your hand-logged workout{a.hiddenLog.name ? ` "${a.hiddenLog.name}"${a.hiddenLog.moving_time ? `, ${fmtDuration(a.hiddenLog.moving_time)}` : ''}` : ''}
      </span>
      {onChanged && <button className="link" disabled={state === 'busy'} onClick={() => setKeep(a.hiddenLog!.id, true)}>They were separate: keep both</button>}
    </div>
  );
  if (hevy)
    return (
      <>
        {replacedLog}
        <p className="hint">Hevy</p>
        {err && <p className="hint">{err}</p>}
      </>
    );
  return (
    <>
      {replacedLog}
      {a.keptSeparate && (
        <div className="row">
          <span className="hint">Counted separately</span>
          {onChanged && <button className="link" disabled={state === 'busy'} onClick={() => setKeep(a.id, false)}>It was the same workout</button>}
        </div>
      )}
      {!manual && onChanged && (
        <div className="row">
          {lead}
          <button className="secondary danger" disabled={state === 'busy'} onClick={() => setRemoved(true)}>Remove</button>
        </div>
      )}
      {err && !manual && <p className="hint">{err}</p>}
      {manual && (
        <div className="row">
          <span className="hint">Logged by hand{a.icu_rpe ? ` · RPE ${a.icu_rpe}` : ''}</span>
          {lead}
          {onChanged && <button className="link" disabled={state === 'busy'} onClick={remove}>Delete</button>}
          {err && <span className="hint">{err}</span>}
        </div>
      )}
      {onChanged && (
        <details className="editor">
          <summary>Edit this workout</summary>
          {manual ? <LogForm existing={a} onDone={() => { setState('replaced'); onChanged(); }} /> : <WatchEditForm a={a} onDone={onChanged} />}
        </details>
      )}
    </>
  );
}
