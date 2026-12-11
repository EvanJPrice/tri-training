import { useCallback, useEffect, useState } from 'react';
import { addDays, formatShortDate, todayLocal, weekdayIndex, weekdayName } from '../../shared/dates.ts';
import { PLAN_LIFTS } from '../../shared/strength.ts';
import { api, type DayItem, type Strength } from '../api.ts';
import { BodyWeightCard } from './BodyWeight.tsx';
import { Drawer } from './Drawer.tsx';
import { HevyImportButton, LiftsCard, LiftTargets, nextExportDue, StrengthTrendCard, useLifts } from './Lifts.tsx';
import { WorkoutCard, WorkoutDetail } from './Workout.tsx';

const day = (iso: string) => `${weekdayName(weekdayIndex(iso)).slice(0, 3)} ${formatShortDate(iso)}`;

/** Strength tab: a calendar of sessions against your goal, your next session, whether you're getting stronger, your lifts and weight, and the Hevy import. */
export function StrengthView({ refreshKey, onChanged }: { refreshKey: string; onChanged?: () => void }) {
  const [s, setS] = useState<Strength | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<DayItem | null>(null);
  const [lifts, setLifts] = useLifts();
  const [imported, setImported] = useState<string | null>(null);
  const [liftsOpen, setLiftsOpen] = useState(false);
  const load = useCallback(() => api.strength().then(setS, (e: Error) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load, refreshKey]);
  const changed = () => {
    load();
    onChanged?.();
  };
  // After an edit, show the session's latest version.
  const all = s ? [...s.days.flatMap((d) => d.items), ...(s.next ? [s.next.item] : [])] : [];
  const shown = open && (all.find((x) => (open.planned ? x.planned?.uid === open.planned.uid : x.activity?.id === open.activity?.id)) ?? open);

  return (
    <>
      <section className="card">
        <h2>Strength</h2>
        {error && <p className="error">{error}</p>}
        {!s && !error && <p className="hint">Loading…</p>}
        {s && s.weeks.length > 0 && <StrengthCalendar s={s} onOpen={setOpen} />}
        {s?.next && (
          <>
            <h3 className="sub-h">Next · {day(s.next.date)}</h3>
            <div className={`next-strength${liftsOpen ? ' open' : ''}`}>
              <WorkoutCard it={s.next.item} onClick={() => (s.next!.item.planned?.lifts?.length ? setLiftsOpen((v) => !v) : setOpen(s.next!.item))} />
              {liftsOpen && s.next.item.planned?.lifts?.length ? (
                <div className="lift-targets">
                  <LiftTargets lifts={s.next.item.planned.lifts} description={s.next.item.planned.description} compact />
                </div>
              ) : null}
            </div>
          </>
        )}
      </section>

      <StrengthTrendCard watch={PLAN_LIFTS} />
      <LiftsCard watch={PLAN_LIFTS} />
      <BodyWeightCard />

      <section className="card" id="hevy-import">
        <h2>Hevy</h2>
        <p>{lifts ? `Last import ${formatShortDate(todayLocal(new Date(lifts.importedAt)))}${todayLocal() >= nextExportDue(lifts) ? ' · export due' : ''}` : 'No import yet.'}</p>
        <div className="row">
          <HevyImportButton label="Import Hevy data" onDone={(m) => { setImported(m); changed(); }} />
          {lifts && (
            <button className="secondary" onClick={async () => { if (window.confirm('Remove your lifting history from the dashboard?')) { await api.deleteLifts(); setLifts(null); setImported('Removed.'); changed(); } }}>
              Remove
            </button>
          )}
        </div>
        {imported && <p className="hint">{imported}</p>}
      </section>

      {shown && (
        <Drawer title={shown.planned?.name ?? shown.activity?.name ?? 'Workout'} onClose={() => setOpen(null)}>
          <WorkoutDetail key={shown.planned?.uid ?? shown.activity?.id} it={shown} onChanged={changed} />
        </Drawer>
      )}
    </>
  );
}

/** Your goal: 3–4 strength sessions a week. Weeks the plan keeps lighter (rest, test and race weeks) count against what it planned. */
export const SESSIONS_GOAL = 3;

const sessionLetter = (it: DayItem) => {
  const name = it.planned?.name ?? it.activity?.name ?? '';
  return /upper|push|pull|bench/i.test(name) ? 'U' : /leg|squat|deadlift|lower/i.test(name) ? 'L' : 'S';
};

/**
 * A small calendar of strength sessions: the last 12 weeks and the next, one row a week. Each session is a dot (U upper
 * body, L legs) you can open; the right column is the week's count against your goal.
 */
function StrengthCalendar({ s, onOpen }: { s: Strength; onOpen: (it: DayItem) => void }) {
  const thisWeek = addDays(s.today, -weekdayIndex(s.today));
  const byDate = new Map(s.days.map((d) => [d.date, d.items]));
  const rows = [...s.weeks.map((w) => ({ start: w.start, w })), { start: addDays(thisWeek, 7), w: null }];
  const goalOf = (w: Strength['weeks'][number]) => (w.week && w.planned < SESSIONS_GOAL ? w.planned : SESSIONS_GOAL);
  const past = s.weeks.filter((w) => w.start < thisWeek && goalOf(w) > 0);
  const hit = past.filter((w) => w.done + w.extra >= goalOf(w)).length;
  const last4 = s.weeks.filter((w) => w.start < thisWeek).slice(-4);
  const avg = last4.length ? last4.reduce((n, w) => n + w.done + w.extra, 0) / last4.length : null;
  return (
    <>
      {past.length > 0 && (
        <p className="scal-summary">
          <b>{hit} of {past.length} weeks</b> on goal{avg != null && <span className="muted"> · {avg.toFixed(1)} a week</span>}
        </p>
      )}
      <div className="scal" role="table" aria-label="Strength sessions by week">
        <div className="scal-row scal-head" role="row">
          <span />
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i}>{d}</span>)}
          <span>Done</span>
        </div>
        {rows.map(({ start, w }) => {
          const n = w ? w.done + w.extra : 0;
          const goal = w ? goalOf(w) : 0;
          const state = !w || start > thisWeek ? 'ahead' : goal === 0 ? 'none' : n >= goal ? 'hit' : start === thisWeek ? 'open' : n === goal - 1 ? 'near' : 'miss';
          const note = state === 'ahead' ? 'next week' : state === 'none' ? 'none planned' : state === 'open' ? `${n} so far, goal ${goal}` : `${n} of ${goal}${goal < SESSIONS_GOAL ? ' (lighter week)' : ''}`;
          return (
            <div key={start} className={`scal-row${start === thisWeek ? ' now' : ''}`} role="row">
              <span className="scal-week">{formatShortDate(start)}</span>
              {Array.from({ length: 7 }, (_, i) => {
                const date = addDays(start, i);
                const items = byDate.get(date) ?? [];
                return (
                  <span key={date} className={`scal-day${date === s.today ? ' today' : ''}${date > s.today ? ' future' : ''}`} role="cell">
                    <span className="scal-num">{Number(date.slice(8))}</span>
                    {items.map((it, k) => {
                      const done = Boolean(it.activity || it.markedDone);
                      const cls = done ? (it.planned ? 'done' : 'extra') : date < s.today ? 'missed' : 'todo';
                      const what = done ? (it.planned ? 'done' : 'done, not on the plan') : date < s.today ? 'missed' : 'planned';
                      return (
                        <button key={k} type="button" className={`scal-dot ${cls}`} onClick={() => onOpen(it)} title={`${day(date)}: ${it.planned?.name ?? it.activity?.name ?? 'Strength'} (${what})`} aria-label={`${day(date)}: ${it.planned?.name ?? it.activity?.name ?? 'Strength'}, ${what}`}>
                          {sessionLetter(it)}
                        </button>
                      );
                    })}
                  </span>
                );
              })}
              <span className={`scal-n ${state}`} role="cell" title={note}>{state === 'ahead' ? '' : state === 'none' ? '–' : n}</span>
            </div>
          );
        })}
      </div>
    </>
  );
}
