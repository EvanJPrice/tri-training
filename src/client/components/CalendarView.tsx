import { useCallback, useEffect, useRef, useState } from 'react';
import { TOTAL_WEEKS } from '../../shared/plan.ts';
import { Drawer } from './Drawer.tsx';
import { addDays, daysBetween, formatShortDate, weekdayIndex, weekdayName } from '../../shared/dates.ts';
import { sportOf } from '../../shared/compliance.ts';
import type { WeekSummary } from '../../shared/compliance.ts';
import type { PlannedSession, PlanWeek } from '../../shared/types.ts';
import { api, type CalendarDay, type CalendarMonth, type CalendarWeek, type DayItem, type Status } from '../api.ts';
import { COMPLIANCE, fmtDuration, fmtHours, SPORT_COLOR, SPORT_LABEL } from './format.ts';
import { extrasText, itemKey, shortName, SkippedCard, WorkoutCard, WorkoutDetail } from './Workout.tsx';
import { LogForm } from './LogWorkout.tsx';
import { AddWorkout } from './AddWorkout.tsx';
import { WeekSummaryTable } from './WeekSummaryTable.tsx';
import { PoolWeekCard } from './PoolSchedule.tsx';
import { ShareControls } from './ShareCard.tsx';
import { monthName, nextMonth, parseView, viewHash, type CalView } from './calView.ts';
import { useNarrow } from '../media.ts';
import { useSwipe } from '../swipe.ts';

export type CalStatus = Pick<Status, 'today' | 'planStart' | 'raceDate' | 'weeks' | 'currentWeek'>;
export interface CalendarSource {
  week: (n: number) => Promise<CalendarWeek>;
  month: (ym: string) => Promise<CalendarMonth>;
}

const ownSource: CalendarSource = { week: api.calendar, month: api.calendarMonth };

/** Plan week number for a date; 0 for the week before the plan. */
const weekOf = (date: string, planStart: string) => Math.max(0, Math.min(TOTAL_WEEKS, Math.floor(daysBetween(planStart, date) / 7) + 1));

/**
 * TrainingPeaks-style calendar, by week or by month: compliance-coloured workouts, weekly summaries.
 * `readOnly` is the shared view: no editing, no pool times. `hashPrefix` keeps the view in the URL
 * ("#calendar:month-2027-03" in the dashboard, "#month-2027-03" on a shared link), so a link opens the same view.
 */
export function CalendarView({
  status,
  refreshKey = '',
  onChanged,
  source = ownSource,
  readOnly = false,
  hashPrefix,
  outline = false,
}: {
  status: CalStatus;
  refreshKey?: string;
  onChanged?: () => void;
  source?: CalendarSource;
  readOnly?: boolean;
  hashPrefix: string;
  /** A share link showing only the plan: no done / missed, planned totals only. */
  outline?: boolean;
}) {
  const firstMonth = addDays(status.planStart, -7).slice(0, 7);
  const lastMonth = status.raceDate.slice(0, 7);
  const thisWeek = status.currentWeek?.week ?? (status.today < status.planStart ? 0 : TOTAL_WEEKS);
  const thisMonth = status.today.slice(0, 7) < firstMonth ? firstMonth : status.today.slice(0, 7) > lastMonth ? lastMonth : status.today.slice(0, 7);
  const months: string[] = [];
  for (let m = firstMonth; m <= lastMonth; m = nextMonth(m, 1)) months.push(m);

  const [view, setViewState] = useState<CalView>(() => {
    const h = window.location.hash;
    const v = h.startsWith(hashPrefix) ? parseView(h.slice(hashPrefix.length)) : null;
    if (v?.mode === 'month' && (v.month < firstMonth || v.month > lastMonth)) return { mode: 'month', month: thisMonth };
    return v ?? (localStorage.getItem('calMode') === 'month' && !readOnly ? { mode: 'month', month: thisMonth } : { mode: 'week', week: thisWeek });
  });
  const setView = useCallback(
    (v: CalView) => {
      window.history.replaceState(null, '', `${hashPrefix}${viewHash(v)}`);
      if (!readOnly) localStorage.setItem('calMode', v.mode);
      setViewState(v);
    },
    [hashPrefix, readOnly],
  );
  // Keep the URL showing the view you opened on, so copying it gives the same view, and follow links to another one.
  useEffect(() => {
    window.history.replaceState(null, '', `${hashPrefix}${viewHash(view)}`);
    const onHash = () => {
      const h = window.location.hash;
      const v = h.startsWith(hashPrefix) ? parseView(h.slice(hashPrefix.length)) : null;
      if (v && (v.mode === 'week' || (v.month >= firstMonth && v.month <= lastMonth))) setViewState(v);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [week, setWeek] = useState<CalendarWeek | null>(null);
  const [month, setMonth] = useState<CalendarMonth | null>(null);
  const [openItem, setOpen] = useState<DayItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [logging, setLogging] = useState(false);
  const [addOn, setAddOn] = useState<{ date: string; days: Array<{ date: string; items: DayItem[] }> } | null>(null);

  const key = viewHash(view);
  const [loading, setLoading] = useState(false);
  // Views already fetched (and the ones either side, fetched ahead so a swipe or arrow doesn't wait).
  const cache = useRef(new Map<string, Promise<CalendarWeek | CalendarMonth>>());
  const fetchView = useCallback(
    (k: string) => {
      let p = cache.current.get(k);
      if (!p) {
        const v = parseView(k)!;
        p = v.mode === 'week' ? source.week(v.week) : source.month(v.month);
        cache.current.set(k, p);
        p.catch(() => cache.current.delete(k));
      }
      return p;
    },
    [source],
  );
  const load = useCallback(() => {
    setError(null);
    setLoading(true);
    const v = parseView(key)!;
    return fetchView(key)
      .then((d) => {
        if (viewHash(viewRef.current) !== key) return;
        if (v.mode === 'week') { setWeek(d as CalendarWeek); setMonth(null); } else { setMonth(d as CalendarMonth); setWeek(null); }
        setLoading(false);
        for (const n of [1, -1]) {
          const next: CalView = v.mode === 'week' ? { mode: 'week', week: v.week + n } : { mode: 'month', month: nextMonth(v.month, n) };
          if (next.mode === 'week' ? next.week >= 0 && next.week <= TOTAL_WEEKS : next.month >= firstMonth && next.month <= lastMonth) fetchView(viewHash(next)).catch(() => {});
        }
      })
      .catch((e) => { setError((e as Error).message); setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, fetchView]);
  const viewRef = useRef(view);
  viewRef.current = view;
  // A refresh or an edit: fetch again rather than use what's kept. The old view stays on screen until the new one arrives.
  const reload = useCallback(() => {
    cache.current.clear();
    return load();
  }, [load]);
  const lastRefresh = useRef(refreshKey);
  useEffect(() => {
    if (lastRefresh.current !== refreshKey) {
      lastRefresh.current = refreshKey;
      cache.current.clear();
    }
    load();
  }, [load, refreshKey]);

  // On a phone the week is one long column: open it at today rather than Monday (once, when the tab opens).
  // Not on a shared link, where the season overview sits above the calendar and is what to see first.
  const narrow = useNarrow();
  const scrolled = useRef(false);
  useEffect(() => {
    if (!narrow || readOnly || scrolled.current || !week || !week.days.some((d) => d.date === status.today)) return;
    scrolled.current = true;
    if (week.days[0]?.date !== status.today) document.querySelector('.cal-day.today')?.scrollIntoView({ block: 'start' });
  }, [narrow, readOnly, week, status.today]);

  const days: CalendarDay[] = week?.days ?? month?.rows.flatMap((r) => r.days) ?? [];
  const shown = (date: string) => days.some((d) => d.date === date);

  const changed = (session?: PlannedSession) => {
    cache.current.clear();
    // A workout moved out of what's on screen: follow it there, keeping its drawer open.
    if (session && !shown(session.date)) {
      setOpen({ planned: session, compliance: 'planned' });
      setView(view.mode === 'week' ? { mode: 'week', week: weekOf(session.date, status.planStart) } : { mode: 'month', month: session.date.slice(0, 7) });
    } else {
      reload();
    }
    onChanged?.();
  };

  // Keep the open drawer showing the latest version of its workout after an edit.
  const uid = openItem?.planned?.uid;
  const actId = openItem?.activity?.id;
  const fresh: DayItem | undefined = uid
    ? days.flatMap((d): DayItem[] => [...d.items, ...d.skipped.map((s): DayItem => ({ planned: s, compliance: 'planned' }))]).find((x) => x.planned?.uid === uid)
    : actId
      ? days.flatMap((d) => d.items).find((x) => x.activity?.id === actId)
      : undefined;
  const open = fresh ?? openItem;

  const drop = async (date: string, movedUid: string) => {
    setDropOn(null);
    const item = days.flatMap((d) => d.items).find((x) => x.planned?.uid === movedUid);
    if (!item?.planned || item.planned.date === date) return;
    setNotice(`Moving ${item.planned.name} to ${formatShortDate(date)}…`);
    try {
      // A time you set stays with the workout; otherwise it's placed around your working hours on the new day.
      const r = await api.editSession(movedUid, { date });
      setNotice(`Moved ${item.planned.name} to ${formatShortDate(date)}.${r.sync ? ` ${r.sync}` : ''}`);
      changed();
    } catch (e) {
      setNotice((e as Error).message);
    }
  };
  const dropTarget = (date: string) =>
    readOnly
      ? {}
      : {
          onDragOver: (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDropOn(date); },
          onDragLeave: () => setDropOn((x) => (x === date ? null : x)),
          onDrop: (e: React.DragEvent) => { e.preventDefault(); drop(date, e.dataTransfer.getData('text/plain')); },
        };

  const atStart = view.mode === 'week' ? view.week <= 0 : view.month <= firstMonth;
  const atEnd = view.mode === 'week' ? view.week >= TOTAL_WEEKS : view.month >= lastMonth;
  const step = (n: number) => {
    if (n < 0 ? atStart : atEnd) return false;
    setView(view.mode === 'week' ? { mode: 'week', week: view.week + n } : { mode: 'month', month: nextMonth(view.month, n) });
    return true;
  };
  // Swipe for the next or previous week (or month). If you'd scrolled down past its top, go back up to it.
  const swipeRef = useRef<HTMLDivElement | null>(null);
  const swipe = useSwipe<HTMLDivElement>((n) => {
    if (!step(n)) return false;
    const top = swipeRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) swipeRef.current?.scrollIntoView({ block: 'start' });
    return true;
  });
  const swipeArea = useCallback((el: HTMLDivElement | null) => { swipeRef.current = el; swipe(el); }, [swipe]);
  const isNow = view.mode === 'week' ? view.week === thisWeek : view.month === thisMonth;
  // Switching keeps you around the same dates: a week's month, or this week if it's in the month.
  const toMonth = () => setView({ mode: 'month', month: view.mode === 'week' ? addDays(status.weeks[view.week - 1]?.start ?? addDays(status.planStart, -7), 3).slice(0, 7) : view.month });
  const toWeek = (n?: number) => {
    if (n != null) return setView({ mode: 'week', week: n });
    if (view.mode === 'week') return;
    const inMonth = status.weeks.find((w) => addDays(w.start, 3).startsWith(view.month));
    setView({ mode: 'week', week: thisMonth === view.month ? thisWeek : inMonth?.week ?? thisWeek });
  };

  const w = week?.week;

  return (
    <section className="card">
      <div className="row space">
        <div className="row">
          <h2 className="cal-title">Calendar</h2>
          <div className="segmented" role="group" aria-label="Calendar view">
            <button className={view.mode === 'week' ? 'on' : ''} onClick={() => toWeek()}>Week</button>
            <button className={view.mode === 'month' ? 'on' : ''} onClick={toMonth}>Month</button>
          </div>
        </div>
        <div className="row cal-controls">
          <div className="row cal-nav">
          <button className="secondary" disabled={atStart} onClick={() => step(-1)} aria-label="Previous">←</button>
          {view.mode === 'week' ? (
            <select value={view.week} onChange={(e) => setView({ mode: 'week', week: Number(e.target.value) })}>
              <option value={0}>Week 0 · {formatShortDate(addDays(status.planStart, -7))} · before the plan</option>
              {status.weeks.map((x) => (
                <option key={x.week} value={x.week}>
                  Week {x.week} · {formatShortDate(x.start)} · {x.phase}{x.kind === 'easy' ? ' (rest)' : ''}{x.bigDay ? ' · Big Day' : ''}{x.tests ? ' · tests' : ''}{x.rehearsal ? ' · half rehearsal' : ''}{x.race ? ' · RACE' : ''}
                </option>
              ))}
            </select>
          ) : (
            <select value={view.month} onChange={(e) => setView({ mode: 'month', month: e.target.value })}>
              {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
            </select>
          )}
          <button className="secondary" disabled={atEnd} onClick={() => step(1)} aria-label="Next">→</button>
          {!isNow && <button className="secondary" onClick={() => setView(view.mode === 'week' ? { mode: 'week', week: thisWeek } : { mode: 'month', month: thisMonth })}>{view.mode === 'week' ? 'This week' : 'This month'}</button>}
          </div>
          {!readOnly && <button className="secondary" onClick={() => setLogging(true)}>Log workout</button>}
          {!readOnly && <button className="secondary" onClick={() => setSharing(true)}>Share</button>}
        </div>
      </div>
      {error && <p className="error small">{error}</p>}
      {notice && <p className="notice">{notice} <button className="link inline" onClick={() => setNotice(null)}>✕</button></p>}

      <div ref={swipeArea} className={`cal-swipe${loading ? ' loading' : ''}`}>
      {week && w && (
        <>
          {w.week === 0 ? (
            <p className="hint">
              Before the plan starts on {formatShortDate(status.planStart)}
            </p>
          ) : (
            <p className="hint">
              {w.phase}{w.kind === 'easy' ? ' · rest week' : ''} · plan {fmtHours(week.summary.planned.total.hours)} h, {week.summary.planned.total.tss} TSS
              {w.bigDay ? ` · Big Day on ${formatShortDate(w.bigDay)}` : ''}{w.tests ? ' · field tests this week' : ''}{w.rehearsal ? ` · half-distance rehearsal on ${formatShortDate(w.rehearsal)}` : ''}
            </p>
          )}
          <div className="cal">
            {week.days.map((d) => (
              <div key={d.date} className={`cal-day ${d.date === status.today ? 'today' : ''} ${dropOn === d.date ? 'drop' : ''}`} {...dropTarget(d.date)}>
                <div className="cal-head">
                  <span>{weekdayName((new Date(`${d.date}T00:00:00Z`).getUTCDay() + 6) % 7)}</span>
                  <span>{formatShortDate(d.date)}</span>
                </div>
                {d.race && <div className="wcard race">{d.race.name}<br /><span className="w-meta">≈ {d.race.tss} TSS</span></div>}
                {d.items.length === 0 && !d.race && <div className="rest">{d.trip ? d.trip.name : 'Rest'}</div>}
                {d.items.map((it) => (
                  <WorkoutCard key={itemKey(it)} it={it} onClick={() => setOpen(it)} draggable={!readOnly && Boolean(it.planned && !it.activity)} />
                ))}
                {!readOnly && d.skipped.map((s) => <SkippedCard key={s.uid} s={s} onClick={() => setOpen({ planned: s, compliance: 'planned' })} />)}
                {!readOnly && <button className="cal-add" onClick={() => setAddOn({ date: d.date, days: week.days })} aria-label={`Add a workout on ${formatShortDate(d.date)}`} title="Add a workout">+<span className="cal-add-word"> Add</span></button>}
              </div>
            ))}
            <div className="cal-day cal-summary">
              <div className="cal-head"><span>Week</span><span>summary</span></div>
              {outline ? (
                <dl className="sumlist">
                  <div><dt>Hours</dt><dd>{fmtHours(week.summary.planned.total.hours)}</dd></div>
                  <div><dt>TSS</dt><dd>{week.summary.planned.total.tss}</dd></div>
                  <div><dt>Distance</dt><dd>{week.summary.planned.total.km} km</dd></div>
                </dl>
              ) : (
              <dl className="sumlist">
                <div><dt>Hours</dt><dd>{fmtHours(week.summary.completed.total.hours)} / {fmtHours(week.summary.planned.total.hours)}</dd></div>
                <div><dt>TSS</dt><dd>{week.summary.completed.total.tss} / {week.summary.planned.total.tss}</dd></div>
                <div><dt>Distance</dt><dd>{week.summary.completed.total.km} km</dd></div>
                <div><dt>Compliance</dt><dd>{week.summary.compliancePct == null ? '—' : `${week.summary.compliancePct}%`}</dd></div>
              </dl>
              )}
            </div>
          </div>
          {!readOnly && <PoolWeekCard weekStart={w.start} />}
          <details className="more">
            <summary>Weekly breakdown by sport</summary>
            <WeekSummaryTable summary={week.summary} outline={outline} />
          </details>
        </>
      )}

      {month && view.mode === 'month' && (
        <MonthGrid
          data={month}
          today={status.today}
          readOnly={readOnly}
          outline={outline}
          dropOn={dropOn}
          dropTarget={dropTarget}
          onOpen={setOpen}
          onWeek={(n) => toWeek(n)}
          onAdd={(date, days) => setAddOn({ date, days })}
        />
      )}

      {!week && !month && !error && <p className="hint">Loading…</p>}
      </div>

      {!outline && (
        <ul className="legend inline cal-legend">
          {(['green', 'yellow', 'orange', 'red', 'grey', 'planned'] as const).map((c) => (
            <li key={c}><i style={{ background: COMPLIANCE[c].color }} />{COMPLIANCE[c].label}</li>
          ))}
        </ul>
      )}

      {open && (
        <Drawer title={open.planned?.name ?? open.activity?.name ?? (open.activity ? `${SPORT_LABEL[sportOf(open.activity.type) as 'Swim'] ?? open.activity.type}` : 'Workout')} onClose={() => setOpen(null)}>
          <WorkoutDetail key={open.planned?.uid} it={open} onChanged={readOnly ? undefined : changed} showPool={!readOnly} showLifts={!readOnly} showRecordings={!readOnly} />
        </Drawer>
      )}
      {addOn && (
        <Drawer title={`Add a workout · ${weekdayName(weekdayIndex(addOn.date))} ${formatShortDate(addOn.date)}`} onClose={() => setAddOn(null)}>
          <AddWorkout date={addOn.date} days={addOn.days} onDone={(m) => { setAddOn(null); setNotice(m); changed(); }} />
        </Drawer>
      )}
      {logging && (
        <Drawer title="Log a workout" onClose={() => setLogging(false)}>
          <LogForm onDone={() => { setLogging(false); changed(); }} />
        </Drawer>
      )}
      {sharing && (
        <Drawer title="Share your plan" onClose={() => setSharing(false)}>
          <ShareControls view={view} />
        </Drawer>
      )}
    </section>
  );
}

/** One month: a row per week (Monday to Sunday) with compact workouts, and an overview of that week on the left. */
function MonthGrid({
  data,
  today,
  readOnly,
  outline,
  dropOn,
  dropTarget,
  onOpen,
  onWeek,
  onAdd,
}: {
  data: CalendarMonth;
  today: string;
  readOnly: boolean;
  outline: boolean;
  dropOn: string | null;
  dropTarget: (date: string) => object;
  onOpen: (it: DayItem) => void;
  onWeek: (n: number) => void;
  onAdd: (date: string, days: Array<{ date: string; items: DayItem[] }>) => void;
}) {
  return (
    <>
      <ul className="legend inline month-sports">
        {(['Swim', 'Ride', 'Run', 'WeightTraining'] as const).map((k) => <li key={k}><i style={{ background: SPORT_COLOR[k] }} />{SPORT_LABEL[k]}</li>)}
      </ul>
      {!outline && (
        <ul className="legend inline month-sports">
          <li className="m-key done"><i />Done</li>
          <li className="m-key todo"><i />To do</li>
          <li className="m-key missed"><i />Missed</li>
        </ul>
      )}
      <div className="month">
        <div className="month-row month-head">
          <div>Week</div>
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d}>{d}</div>)}
        </div>
        {data.rows.map((r) => (
          <div className="month-row" key={r.start}>
            {r.week ? (
              <WeekOverview week={r.week} summary={r.summary} outline={outline} onClick={() => onWeek(r.week!.week)} />
            ) : (
              <div className="mweek empty" />
            )}
            {r.days.map((d) => {
              const out = !d.date.startsWith(data.month);
              return (
                <div key={d.date} className={`mday${out ? ' out' : ''}${d.date === today ? ' today' : ''}${dropOn === d.date ? ' drop' : ''}`} {...dropTarget(d.date)}>
                  <div className="mday-num">{d.date.endsWith('-01') ? formatShortDate(d.date) : Number(d.date.slice(8))}</div>
                  {d.race && <div className="mchip race" title={`${d.race.name} · ≈ ${d.race.tss} TSS`}>{d.race.name}</div>}
                  {d.items.map((it) => (
                    <MonthChip key={itemKey(it)} it={it} onClick={() => onOpen(it)} draggable={!readOnly && Boolean(it.planned && !it.activity)} />
                  ))}
                  {!readOnly && <button className="cal-add" onClick={() => onAdd(d.date, r.days)} aria-label={`Add a workout on ${formatShortDate(d.date)}`} title="Add a workout">+<span className="cal-add-word"> Add</span></button>}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
}

/** The week cell of the month grid: phase, key events, hours done against planned (with a bar), hours by sport, TSS and compliance. Opens the week. */
function WeekOverview({ week, summary, outline, onClick }: { week: PlanWeek; summary: WeekSummary; outline: boolean; onClick: () => void }) {
  const plan = summary.planned.total;
  const done = summary.completed.total;
  const pct = plan.hours > 0 ? Math.min(100, Math.round((done.hours / plan.hours) * 100)) : 0;
  const flags = [
    week.race && `${week.race.priority} race`,
    week.tests && 'Field tests',
    week.rehearsal && 'Half rehearsal',
    week.bigDay && 'Big day',
  ].filter(Boolean) as string[];
  const sports = (['Swim', 'Ride', 'Run', 'WeightTraining'] as const).filter((k) => summary.planned[k].hours > 0 || summary.completed[k].hours > 0);
  return (
    <button className="mweek" onClick={onClick} title={`Open week ${week.week}`}>
      <span className="mweek-top">
        <b>Week {week.week}</b>
        {week.kind === 'easy' && week.week > 0 && <span className="mweek-rest">Rest</span>}
      </span>
      <span className="mweek-phase">{week.week === 0 ? 'Before the plan' : week.phase}</span>
      {flags.length > 0 && <span className="mweek-flags">{flags.join(' · ')}</span>}
      {(plan.hours > 0 || done.hours > 0) && (
        <>
          <span className="mweek-num">
            {plan.hours === 0 ? `${fmtHours(done.hours)} h done` : `${done.hours > 0 ? `${fmtHours(done.hours)} / ` : ''}${fmtHours(plan.hours)} h`}
          </span>
          {plan.hours > 0 && !outline && <span className="mweek-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>}
          <span className="mweek-sports">
            {sports.map((k) => (
              <span key={k}>
                <i style={{ background: SPORT_COLOR[k] }} />
                {SPORT_LABEL[k]}
                <em>{summary.planned[k].hours === 0 ? fmtHours(summary.completed[k].hours) : `${summary.completed[k].hours > 0 ? `${fmtHours(summary.completed[k].hours)} / ` : ''}${fmtHours(summary.planned[k].hours)}`}</em>
              </span>
            ))}
          </span>
          <span className="mweek-meta">
            {plan.tss === 0 ? `${done.tss} TSS` : `${done.tss > 0 ? `${done.tss} / ` : ''}${plan.tss} TSS`}{summary.compliancePct != null ? ` · ${summary.compliancePct}% done` : ''}
          </span>
        </>
      )}
    </button>
  );
}

/** A workout in the month grid: sport, length and name on one line, coloured by compliance. */
function MonthChip({ it, onClick, draggable }: { it: DayItem; onClick: () => void; draggable: boolean }) {
  const sport = it.planned?.sport ?? sportOf(it.activity?.type ?? '') ?? 'Other';
  const secs = it.activity?.moving_time ?? it.planned?.movingTimeSec ?? 0;
  const label = SPORT_LABEL[sport as 'Swim'] ?? sport;
  const name = shortName(it);
  return (
    <button
      className={`mchip c-${it.compliance}`}
      style={{ '--sport': SPORT_COLOR[sport] } as React.CSSProperties}
      onClick={onClick}
      title={[`${label} · ${name}`, fmtDuration(secs), COMPLIANCE[it.compliance].label, ...(it.extras?.length ? [extrasText(it.extras, it)] : [])].join(' · ')}
      draggable={draggable}
      onDragStart={draggable ? (e) => { e.dataTransfer.setData('text/plain', it.planned!.uid); e.dataTransfer.effectAllowed = 'move'; } : undefined}
    >
      <span className="m-sport" style={{ color: SPORT_COLOR[sport] }}>{label}</span>
      <span className="m-dur">{fmtDuration(secs)}</span>
      <span className="m-name">{name !== label ? name : ''}</span>
    </button>
  );
}
