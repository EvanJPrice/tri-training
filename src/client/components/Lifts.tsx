import { useEffect, useState, type ChangeEvent, type DragEvent } from 'react';
import { addDays, formatShortDate, todayLocal } from '../../shared/dates.ts';
import { EDIT_FROM, PLAN_START } from '../../shared/plan.ts';
import { exportedWorkouts, liftTrend, pickLift, suggestion, summarizeHevy, TREND_BAND, type LiftBaseline, type LiftTrend } from '../../shared/lifts.ts';
import { parseLifted, type LiftedExercise } from '../../shared/logging.ts';
import type { LiftPrescription } from '../../shared/types.ts';
import { api, type DayItem } from '../api.ts';
import { Named, WorkoutText } from './WorkoutText.tsx';
import { ProgressChart } from './ProgressChart.tsx';

/** Lift and weight charts start 12 weeks before the plan, so they show where you started from. */
export const liftChartFrom = () => addDays(PLAN_START, -84);

// One request per page load; an import replaces it (and every card showing it updates).
let cached: Promise<LiftBaseline | null> | null = null;
const loadLifts = () => (cached ??= api.lifts().catch(() => null));
const listeners = new Set<(b: LiftBaseline | null) => void>();
const setLifts = (b: LiftBaseline | null) => {
  cached = Promise.resolve(b);
  listeners.forEach((f) => f(b));
};
/** After a Hevy sync rebuilt the summary on the server. */
export const forgetLifts = () => {
  cached = null;
};

export function useLifts(): [LiftBaseline | null | undefined, (b: LiftBaseline | null) => void] {
  const [b, setB] = useState<LiftBaseline | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    loadLifts().then((x) => live && setB(x));
    listeners.add(setB);
    return () => {
      live = false;
      listeners.delete(setB);
    };
  }, []);
  return [b, setLifts];
}

/** Where the export is in Hevy. */
export const HEVY_EXPORT_PATH = 'In Hevy: Profile → Settings → Export & import data → Export workouts, then Save to Files.';

/**
 * One Hevy export does it all: the lifting summary is made here and saved, then the workouts since the plan began go to
 * intervals.icu (so strength sessions count as done). Returns what happened, in a sentence or two.
 */
async function importExport(file: File): Promise<string> {
  const before = await loadLifts();
  const text = await file.text();
  const summary = summarizeHevy(text);
  const saved = await api.saveLifts(summary);
  setLifts(saved);
  const sent = await api.importHevy(saved.through, exportedWorkouts(text, EDIT_FROM)).catch((e: Error) => ({ message: `Adding them to intervals.icu failed: ${e.message}` }));
  const older = before && saved.through < before.through ? ` That's an older export than last time (newest workout ${formatShortDate(saved.through)}); export again for your latest.` : '';
  return `Imported ${saved.sessions} workouts, newest ${formatShortDate(saved.through)}. ${sent.message}${older}`;
}

/** Pick (or, on a computer, drop) a Hevy export. */
export function HevyImportButton({ label = 'Import Hevy export', onDone }: { label?: string; onDone?: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const run = async (file: File | undefined) => {
    if (!file || busy) return;
    setBusy(true);
    try {
      onDone?.(await importExport(file));
    } catch (err) {
      onDone?.((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const drag = (e: DragEvent, on: boolean) => {
    e.preventDefault();
    setOver(on);
  };
  return (
    <label
      className={`button secondary file-button${over ? ' over' : ''}`}
      onDragOver={(e) => drag(e, true)}
      onDragLeave={(e) => drag(e, false)}
      onDrop={(e) => {
        drag(e, false);
        // Not the page-wide drop as well.
        e.stopPropagation();
        run(e.dataTransfer.files[0]);
      }}
    >
      {busy ? 'Importing…' : label}
      <input type="file" accept=".csv,text/csv" disabled={busy} hidden onChange={(e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; run(f); }} />
    </label>
  );
}

/**
 * On a computer, drop a Hevy export anywhere on the dashboard to import it. Only file drags light it up, so moving a
 * workout in the calendar is left alone; the result shows at the bottom of the screen.
 */
export function HevyDropZone({ onImported }: { onImported?: () => void }) {
  const [over, setOver] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let depth = 0;
    let busy = false;
    const files = (e: globalThis.DragEvent) => Boolean(e.dataTransfer?.types.includes('Files'));
    const enter = (e: globalThis.DragEvent) => {
      if (!files(e)) return;
      depth++;
      setOver(true);
    };
    const leave = (e: globalThis.DragEvent) => {
      if (!files(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(false);
    };
    const dragover = (e: globalThis.DragEvent) => {
      if (files(e)) e.preventDefault();
    };
    const drop = async (e: globalThis.DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      const file = e.dataTransfer?.files[0];
      if (!file || busy) return;
      if (!/\.csv$/i.test(file.name) && file.type !== 'text/csv') {
        setMsg(`${file.name} isn't a Hevy export: that's a .csv file. ${HEVY_EXPORT_PATH}`);
        return;
      }
      busy = true;
      setMsg('Importing your Hevy export…');
      try {
        setMsg(await importExport(file));
        onImported?.();
      } catch (err) {
        setMsg((err as Error).message);
      } finally {
        busy = false;
      }
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', dragover);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', dragover);
      window.removeEventListener('drop', drop);
    };
  }, [onImported]);
  return (
    <>
      {over && <div className="drop-overlay" aria-hidden="true"><span>Drop your Hevy export to import it</span></div>}
      {msg && (
        <div className="drop-result notice" role="status">
          {msg}
          <button className="link" onClick={() => setMsg(null)}>Dismiss</button>
        </div>
      )}
    </>
  );
}

let hevyConnected: Promise<boolean> | null = null;
/** Whether Hevy is connected with an API key (then it syncs by itself and there's nothing to import). Null while checking. */
export function useHevyConnected(): boolean | null {
  const [connected, setConnected] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    (hevyConnected ??= api.hevy().then((s) => s.connected, () => false)).then((c) => live && setConnected(c));
    return () => {
      live = false;
    };
  }, []);
  return connected;
}

const isStrength = (it: DayItem) => it.planned?.sport === 'WeightTraining' || it.activity?.type === 'WeightTraining';

/** Exports are a fortnightly chore: no reminder until this many days after the last one. */
const EXPORT_EVERY_DAYS = 14;
export const nextExportDue = (base: Pick<LiftBaseline, 'importedAt'>) => addDays(todayLocal(new Date(base.importedAt)), EXPORT_EVERY_DAYS);

/**
 * Top of the dashboard: two weeks after the last import, once there's been a strength session since (so a week off
 * lifting doesn't nag), a reminder that opens the Strength tab, where the export goes. Today's session counts once done.
 */
export function HevyReminder({ days, today, onGo }: { days: Array<{ date: string; items: DayItem[] }>; today: string; onGo: () => void }) {
  const [base] = useLifts();
  // Connected with an API key, Hevy syncs by itself.
  const synced = useHevyConnected();
  if (base === undefined || synced !== false) return null;
  if (base && today < nextExportDue(base)) return null;
  const lifted = days.some(
    (x) => x.date > (base?.through ?? '') && x.items.some((it) => isStrength(it) && (x.date < today || (x.date === today && (it.activity || it.markedDone)))),
  );
  if (!lifted) return null;
  return (
    <button className="notice hevy-reminder" onClick={onGo}>
      <span>{base ? 'Hevy export due' : 'No Hevy export yet'}</span>
      <strong>Go to Strength →</strong>
    </button>
  );
}

const setsText = (sets: LiftedExercise['sets'], unit: string) =>
  sets.map((x) => (x.text ? `${x.n > 1 ? `${x.n} × ` : ''}${x.text}` : `${x.n > 1 ? `${x.n} × ` : ''}${x.reps}${x.weight ? ` @ ${x.weight} ${unit}` : ''}`)).join(', ');

/** What you lifted in a session, from Hevy: each exercise and its sets ("3 × 5 @ 185 lb"). Falls back to the text. */
export function LiftedSets({ text }: { text: string }) {
  const [base] = useLifts();
  const lifted = parseLifted(text);
  if (!lifted) return <WorkoutText text={text} />;
  const unit = base?.unit ?? 'lb';
  return (
    <>
      <h3>What you lifted</h3>
      {lifted.note && <p>{lifted.note}</p>}
      <table className="mini lifted">
        <tbody>
          {lifted.exercises.map((e, i) => (
            <tr key={i}>
              <td>{e.name}</td>
              <td>{setsText(e.sets, unit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

const date = (d: string) => `${formatShortDate(d)} ${d.slice(0, 4)}`;
const range = ([a, b]: [number, number]) => (a === b ? `${a}` : `${a}–${b}`);

/**
 * In a strength workout: each exercise with a suggested weight from your Hevy log, in place of the plan's text.
 * Without a Hevy import there are no weights, so the text shows instead. `compact` drops the note under the table.
 */
export function LiftTargets({ lifts, description, compact = false }: { lifts: LiftPrescription[]; description: string; compact?: boolean }) {
  const [base] = useLifts();
  if (base === undefined) return null;
  if (!base)
    return <div className={compact ? 'ws-desc' : undefined}><WorkoutText text={description} compact={compact} /></div>;
  return (
    <>
      <table className="mini lifts">
        <thead>
          <tr><th>Exercise</th><th>Sets × reps</th><th>Weight</th></tr>
        </thead>
        <tbody>
          {lifts.map((l) => {
            const s = suggestion(base, l);
            return (
              <tr key={l.name}>
                <td>
                  <Named name={l.name} />
                  {s && <div className="hint">{s.exercise} · {s.record.weight ? `${s.record.weight} × ${s.record.reps}` : `${s.record.reps} reps`}</div>}
                </td>
                <td>{l.sets} × {l.secs ? `${range(l.secs)} s` : range(l.reps!)}</td>
                <td>{s?.weight ? <b>{s.weight} {base.unit}</b> : l.secs ? '—' : s ? 'Bodyweight' : 'Find a weight'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

/** Strength tab: import a Hevy export and see where your main lifts stand, and how each main lift's estimated max has moved. */
export function LiftsCard({ watch }: { watch: Array<{ name: string; hevy?: string[]; main?: boolean }> }) {
  const [base] = useLifts();

  const rows = base ? watch.map((w) => ({ w, pick: pickLift(base, w.hevy) })) : [];
  const charts = rows
        .filter(({ w, pick }) => w.main && pick?.record.weeks?.some(([d]) => d >= liftChartFrom()))
    .map(({ w, pick }) => ({ w, pick: pick!, points: pick!.record.weeks!.map(([date, value]) => ({ date, value })).filter((p) => p.date >= liftChartFrom()) }));
  const hasWeeks = base && Object.values(base.exercises).some((r) => r.weeks);
  return (
    <section className="card">
      <h2>Lifts</h2>
      {!base && <p className="hint">No Hevy import yet.</p>}
      {base && (
        <table className="mini lifts">
          <thead>
            <tr><th>Lift</th><th>Best recent set</th><th>Est. max</th><th>Last done</th></tr>
          </thead>
          <tbody>
            {rows.map(({ w, pick }) => (
              <tr key={w.name}>
                <td>{w.name}{pick && pick.exercise !== w.name && <div className="hint">{pick.exercise}</div>}</td>
                <td>{pick ? (pick.record.weight ? `${pick.record.weight} × ${pick.record.reps}` : `${pick.record.reps} reps`) : '—'}</td>
                <td>{pick?.record.e1rm ? `${pick.record.e1rm} ${base.unit}` : '—'}</td>
                <td>{pick ? date(pick.record.lastDate) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {charts.length > 0 && (
        <>
          <h3 className="sub-h">Estimated max, week by week</h3>
          <div className="progress-charts">
            {charts.map(({ w, pick, points }) => {
              const change = points.length > 1 ? points.at(-1)!.value - points[0]!.value : null;
              const name = pick.exercise !== w.name ? pick.exercise : w.name;
              return (
                <ProgressChart
                  key={w.name}
                  label={name}
                  unit={base!.unit}
                  fmt={(v) => String(Math.round(v))}
                  points={points}
                  from={liftChartFrom()}
                  pad={Math.max(5, Math.round(points.at(-1)!.value * 0.04))}
                  sub={change != null ? `${change === 0 ? 'no change' : `${change > 0 ? '+' : '−'}${Math.abs(change)} ${base!.unit}`} since ${formatShortDate(points[0]!.date)}` : `week of ${formatShortDate(points[0]!.date)}`}
                />
              );
            })}
          </div>
        </>
      )}
      {base && !hasWeeks && <p className="hint">No weekly history yet.</p>}
    </section>
  );
}

const TREND_LABEL: Record<LiftTrend['status'], string> = { gaining: 'Gaining', holding: 'Holding', losing: 'Losing', 'not lately': 'Not done lately', 'too new': 'Too new to tell' };

const median = (xs: number[]) => {
  const v = [...xs].sort((a, b) => a - b);
  return v.length % 2 ? v[(v.length - 1) / 2]! : (v[v.length / 2 - 1]! + v[v.length / 2]!) / 2;
};

/**
 * Are you getting stronger, and where: each lift's best estimated max in the last 4 weeks of your log against the 4
 * weeks before, grouped into upper body and legs.
 */
export function StrengthTrendCard({ watch }: { watch: Array<{ name: string; hevy?: string[]; main?: boolean; area: string }> }) {
  const [base] = useLifts();
  if (!base) return null;
  const rows = watch
    .map((w) => {
      const pick = pickLift(base, w.hevy);
      const trend = pick && liftTrend(pick.record, base.through);
      return trend && { w, name: pick.exercise, trend };
    })
    .filter((r) => r != null);
  if (!rows.length) return null;
  const count = (st: LiftTrend['status']) => rows.filter((r) => r.trend.status === st).length;
  const areas = [...new Set(rows.map((r) => r.w.area))].map((area) => {
    const list = rows.filter((r) => r.w.area === area).sort((a, b) => Number(b.w.main) - Number(a.w.main));
    const pcts = list.map((r) => r.trend.pct).filter((p) => p != null);
    const m = pcts.length ? median(pcts) : null;
    return { area, list, status: m == null ? null : m > TREND_BAND ? 'gaining' : m < -TREND_BAND ? 'losing' : 'holding' };
  });
  const headline = [count('gaining') && `gaining on ${count('gaining')}`, count('holding') && `holding ${count('holding')}`, count('losing') && `losing on ${count('losing')}`].filter(Boolean).join(', ');
  return (
    <section className="card">
      <h2>Getting stronger?</h2>
      <p>{headline ? <b>{headline[0]!.toUpperCase() + headline.slice(1)}</b> : <b>Not enough recent lifting</b>}</p>
      <div className="trend-areas">
        {areas.map(({ area, list, status }) => (
          <div key={area} className="trend-area">
            <h3 className="sub-h">{area}{status && <span className={`trend-chip ${status}`}>{TREND_LABEL[status as LiftTrend['status']]}</span>}</h3>
            <ul className="trend-list">
              {list.map(({ w, name, trend }) => (
                <li key={w.name}>
                  <span>{name}{!w.main && <span className="muted"> · accessory</span>}</span>
                  <span className={`trend-chip ${trend.status.replace(' ', '-')}`}>
                    {trend.pct != null ? `${trend.pct > 0 ? '↑' : trend.pct < 0 ? '↓' : '→'} ${Math.abs(trend.pct)}%` : TREND_LABEL[trend.status]}
                  </span>
                  <span className="muted trend-val">{trend.now != null ? (trend.before != null ? `${trend.before} → ${trend.now} ${base.unit}` : `${trend.now} ${base.unit}`) : 'not in 4 weeks'}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
