import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { TOTAL_WEEKS } from '../../shared/plan.ts';
import { addDays, formatShortDate, weekdayIndex, weekdayName } from '../../shared/dates.ts';
import { api, type CalendarWeek, type Dashboard, type DayItem } from '../api.ts';
import { useSwipe } from '../swipe.ts';
import { Drawer } from './Drawer.tsx';
import { SPORT_LABEL } from './format.ts';
import { sportOf } from '../../shared/compliance.ts';
import { itemKey, WorkoutCard, WorkoutDetail } from './Workout.tsx';
import { SportBars } from './WeekSummaryTable.tsx';
import { AddWorkout } from './AddWorkout.tsx';
import { LiftTargets } from './Lifts.tsx';
import { WorkoutText } from './WorkoutText.tsx';

function useWorkoutDrawer(days: Dashboard['week']['days'], onChanged?: () => void) {
  const [openItem, setOpen] = useState<DayItem | null>(null);
  // After an edit, show the workout's latest version (or the last one seen, if it moved out of this week).
  const uid = openItem?.planned?.uid;
  const actId = openItem?.activity?.id;
  const all = days.flatMap((x) => x.items);
  const open = (uid ? all.find((x) => x.planned?.uid === uid) : actId ? all.find((x) => x.activity?.id === actId) : undefined) || openItem;
  const drawer = open && (
    <Drawer title={open.planned?.name ?? open.activity?.name ?? 'Workout'} onClose={() => setOpen(null)}>
      <WorkoutDetail key={open.planned?.uid} it={open} onChanged={onChanged} />
    </Drawer>
  );
  return { setOpen, drawer };
}

const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** "Wednesday, Dec 2" */
const longDate = (iso: string) => `${WEEKDAY_NAMES[weekdayIndex(iso)]}, ${formatShortDate(iso)}`;

/** Today's workouts, with any warning sign on top. */
export function TodayCard({ d, onOpenInsights, onChanged }: { d: Dashboard; onOpenInsights: () => void; onChanged?: () => void }) {
  const { setOpen, drawer } = useWorkoutDrawer(d.week.days, onChanged);
  const today = d.week.days.find((x) => x.date === d.today);
  const next = d.week.days.find((x) => x.date > d.today && x.items.length > 0);
  const warnings = d.readiness.flags.filter((f) => f.level !== 'info');
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<string | null>(null);

  return (
    <section className="card">
      <h2>Today <span className="muted">{longDate(d.today)}</span></h2>
      {warnings.map((f) => (
        <button key={f.title} className={`flag ${f.level}`} onClick={onOpenInsights}>
          <strong>{f.title}</strong>
        </button>
      ))}
      {today && today.items.length > 0 ? (
        <div className="stack">{today.items.map((it) => <WorkoutCard key={itemKey(it)} it={it} onClick={() => setOpen(it)} />)}</div>
      ) : (
        <p className="rest-day">Rest day{d.week.number == null ? '. The plan starts Nov 16.' : '.'}</p>
      )}
      {onChanged && <button className="link add-today" onClick={() => { setAdded(null); setAdding(true); }}>+ Add a workout</button>}
      {added && <p className="hint">{added}</p>}
      {next && (
        <>
          <h3 className="sub-h">{next.date === addDays(d.today, 1) ? 'Tomorrow' : `Next · ${longDate(next.date)}`}</h3>
          <div className="stack">{next.items.map((it) => <WorkoutCard key={itemKey(it)} it={it} onClick={() => setOpen(it)} />)}</div>
        </>
      )}
      {drawer}
      {adding && (
        <Drawer title="Add a workout" onClose={() => setAdding(false)}>
          <AddWorkout date={d.today} days={d.week.days} onDone={(m) => { setAdding(false); setAdded(m); onChanged?.(); }} />
        </Drawer>
      )}
    </section>
  );
}

type Slot = { date: string; it?: DayItem };
const slotKey = (s: Slot) => (s.it ? itemKey(s.it) : `rest:${s.date}`);
type CardWeek = Dashboard['week'];
/** Which workout to open in a week you've just moved to: the first or last, or the first on a weekday. */
type Jump = 'first' | 'last' | `day:${number}`;

const fromCalendar = (c: CalendarWeek): CardWeek => ({
  number: c.week.week,
  phase: c.week.phase,
  kind: c.week.kind,
  days: c.days.map((x) => ({ date: x.date, items: x.items })),
  summary: c.summary,
});

const weekTitle = (n: number, now: number) => (n === now ? 'This week' : n === now + 1 ? 'Next week' : n === now - 1 ? 'Last week' : `Week ${n}`);

/** The week at a glance: a 7-day strip, the selected workout inline, and per-sport progress. Swipe or use the arrows for other weeks. */
export function WeekCard({ d, onOpenCalendar, onChanged }: { d: Dashboard; onOpenCalendar: () => void; onChanged?: () => void }) {
  const now = d.week.number ?? 0;
  const first = Math.min(1, now);
  const [shownNo, setShownNo] = useState(now);
  // Other weeks, fetched as you go (and the ones either side, so a swipe doesn't wait).
  const [other, setOther] = useState<Record<number, CardWeek>>({});
  const fetched = useRef(new Set<number>());
  const fetchWeek = useCallback((n: number, force = false) => {
    if (n === now || n < first || n > TOTAL_WEEKS || (!force && fetched.current.has(n))) return;
    fetched.current.add(n);
    api.calendar(n).then((c) => setOther((o) => ({ ...o, [n]: fromCalendar(c) }))).catch(() => fetched.current.delete(n));
  }, [now, first]);
  // After an edit (or a refresh) the dashboard reloads: refetch the week on screen, and forget the rest.
  useEffect(() => {
    fetched.current.clear();
    if (shownNo !== now) fetchWeek(shownNo, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);
  const shown: CardWeek | undefined = shownNo === now ? d.week : other[shownNo];
  const week = shown ?? d.week;
  const loading = !shown;

  const { setOpen, drawer } = useWorkoutDrawer(week.days, onChanged);
  // Every workout in the week in order, with a rest slot for empty days, so the arrows step through all of it.
  const slots: Slot[] = week.days.flatMap((day) => (day.items.length ? day.items.map((it) => ({ date: day.date, it })) : [{ date: day.date }]));
  // Closed until you click a day; closing it puts the card back to its compact size.
  const [sel, setSel] = useState<string | null>(null);
  const found = sel == null ? -1 : slots.findIndex((s) => slotKey(s) === sel);
  const jumpTo = (j: string): number => {
    if (j === 'first') return 0;
    if (j === 'last') return slots.length - 1;
    const day = /^day:(\d)$/.exec(j);
    return day ? slots.findIndex((s) => weekdayIndex(s.date) === Number(day[1])) : -1;
  };
  // If the open workout disappears (moved out of the week), fall back to the first slot from today.
  const jumped = sel == null || found >= 0 ? -1 : jumpTo(sel);
  const i = sel == null ? -1 : found >= 0 ? found : jumped >= 0 ? jumped : Math.max(0, slots.findIndex((s) => s.date >= d.today));
  const cur = loading ? undefined : i >= 0 ? slots[i] : undefined;

  const canWeek = (n: number) => n >= first && n <= TOTAL_WEEKS;
  const toWeek = (n: number, jump?: Jump | null) => {
    if (!canWeek(n)) return false;
    fetchWeek(n);
    fetchWeek(n + (n > shownNo ? 1 : -1));
    setShownNo(n);
    setSel(jump ?? null);
    return true;
  };
  const stepWeek = (dir: 1 | -1) => toWeek(shownNo + dir, cur ? (`day:${weekdayIndex(cur.date)}` as Jump) : null);
  // The workout arrows run on into the next or previous week.
  const go = (j: number): boolean => {
    if (j < 0) return toWeek(shownNo - 1, 'last');
    if (j >= slots.length) return toWeek(shownNo + 1, 'first');
    setSel(slotKey(slots[j]!));
    return true;
  };
  // Tapping the open day again steps to its next workout, looping back to the first after the last.
  const pickDay = (date: string) => {
    const first = slots.findIndex((s) => s.date === date);
    if (cur?.date !== date) return go(first);
    return go(slots[i + 1]?.date === date ? i + 1 : first);
  };
  const sameDay = cur ? slots.filter((s) => s.date === cur.date && s.it) : [];
  const onKey = (e: KeyboardEvent) => {
    if (!cur || (e.target as HTMLElement).closest('input, select, textarea')) return;
    if (e.key === 'Escape') { e.preventDefault(); setSel(null); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); go(i + 1); }
  };
  const weekSwipe = useSwipe<HTMLDivElement>(stepWeek);
  const workoutSwipe = useSwipe<HTMLDivElement>((dir) => go(i + dir));
  const days = week.days;
  const title = weekTitle(shownNo, now);

  return (
    <section className="card" onKeyDown={onKey} onTouchStart={() => { fetchWeek(shownNo + 1); fetchWeek(shownNo - 1); }}>
      <div className="row space">
        <h2>{title}</h2>
        <button className="link" onClick={onOpenCalendar}>Calendar →</button>
      </div>
      <div className="ws-weeknav">
        <button className="ws-btn" onClick={() => stepWeek(-1)} disabled={!canWeek(shownNo - 1)} aria-label="Previous week">‹</button>
        <span className="ws-weeklabel">
          <span>
            {shownNo > 0 && week.number ? `Week ${week.number} · ${week.phase}${week.kind === 'easy' ? ' (rest)' : ''} · ` : ''}
            {days.length ? `${formatShortDate(days[0]!.date)} – ${formatShortDate(days.at(-1)!.date)}` : ''}
          </span>
          {shownNo !== now && <button className="link inline" onClick={() => toWeek(now)}>Back to this week</button>}
        </span>
        <button className="ws-btn" onClick={() => stepWeek(1)} disabled={!canWeek(shownNo + 1)} aria-label="Next week">›</button>
      </div>
      <div ref={weekSwipe} className={`ws-swipe${loading ? ' loading' : ''}`}>
        <div className="week-strip">
          {days.map((day) => (
            <button
              key={day.date}
              className={`ws-day ${day.date === d.today ? 'today' : ''} ${cur?.date === day.date ? 'sel' : ''}`}
              onClick={() => pickDay(day.date)}
              aria-pressed={cur?.date === day.date}
              title={day.items.length > 1 ? 'Tap again for the next workout' : undefined}
              aria-label={`${weekdayName(weekdayIndex(day.date))} ${formatShortDate(day.date)}`}
            >
              <span className="ws-name">{weekdayName(weekdayIndex(day.date)).slice(0, 1)}</span>
              <span className="ws-date">{Number(day.date.slice(8))}</span>
              <span className="ws-dots">
                {day.items.length === 0 ? <i className="ws-rest" /> : day.items.map((it) => (
                  <span key={itemKey(it)} className={`ws-dot c-${it.compliance}${cur?.it === it ? ' on' : ''}`} title={`${it.planned?.name ?? it.activity?.name}`} />
                ))}
              </span>
            </button>
          ))}
        </div>
        {cur && (
          <div ref={workoutSwipe} className="ws-preview">
            <div className="ws-nav">
              <button className="ws-btn" onClick={() => go(i - 1)} disabled={i === 0 && !canWeek(shownNo - 1)} aria-label="Previous workout">‹</button>
              <span className="ws-title">{weekdayName(weekdayIndex(cur.date))} {formatShortDate(cur.date)}</span>
              <button className="ws-btn" onClick={() => go(i + 1)} disabled={i === slots.length - 1 && !canWeek(shownNo + 1)} aria-label="Next workout">›</button>
              <button className="ws-btn" onClick={() => setSel(null)} aria-label="Close" title="Close (Esc)">✕</button>
            </div>
            {sameDay.length > 1 && (
              <div className="segmented ws-pick">
                {sameDay.map((s) => (
                  <button key={slotKey(s)} className={s === cur ? 'on' : ''} onClick={() => setSel(slotKey(s))}>
                    {SPORT_LABEL[s.it!.planned?.sport ?? sportOf(s.it!.activity?.type ?? '') ?? 'total'] ?? 'Other'}
                  </button>
                ))}
              </div>
            )}
            {cur.it ? (
              <>
                <WorkoutCard it={cur.it} onClick={() => setOpen(cur.it!)} />
                {cur.it.planned?.lifts?.length ? (
                  <LiftTargets lifts={cur.it.planned.lifts} description={cur.it.planned.description} compact />
                ) : (
                  cur.it.planned?.description && <div className="ws-desc"><WorkoutText text={cur.it.planned.description} compact /></div>
                )}
                <button className="secondary ws-more" onClick={() => setOpen(cur.it!)}>Full details and edits</button>
              </>
            ) : (
              <p className="rest-day">Rest day</p>
            )}
          </div>
        )}
        <SportBars summary={week.summary} />
      </div>
      {drawer}
    </section>
  );
}
