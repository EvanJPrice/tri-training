// Puts each day's workouts at real times around your working hours.
//
// Work days:  swims in the morning, finishing before work (pools open early); bike, run and strength
//             after work, back to back. If the evening would run past your latest time, the first
//             evening session moves to the morning when it fits. When a class or a time you set takes the
//             evening (e.g. the Tuesday swim class), the day's other sessions go before work if they fit.
// Other days: from your weekend start time, one after another. Brick runs follow the ride directly.
//             Big Days follow Friel's timing (90 min off after the swim, 60 min after the ride);
//             the half rehearsal runs like a race, with short transitions.

import { weekdayIndex } from './dates.ts';
import { weekForDate } from './plan.ts';
import type { PlanWeek, PlannedSession, SchedulePrefs } from './types.ts';

export type { SchedulePrefs };

export const DEFAULT_SCHEDULE: SchedulePrefs = {
  workDays: [0, 1, 2, 3, 4],
  workStart: '09:00',
  workEnd: '17:00',
  bufferMins: 30,
  earliest: '05:30',
  latest: '21:00',
  weekendStart: '07:00',
};

export const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h! * 60 + m!;
};
export const fromMin = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
/** Calendar block length: the workout's duration rounded up to 5 minutes, so blocks start and end on clean times. */
const dur = (s: PlannedSession) => Math.ceil(s.movingTimeSec / 60 / 5) * 5;
const isBrick = (s: PlannedSession) => s.name.startsWith('Brick');

export function validSchedule(p: SchedulePrefs): string | null {
  const t = /^([01]\d|2[0-3]):[0-5]\d$/;
  for (const k of ['workStart', 'workEnd', 'earliest', 'latest', 'weekendStart'] as const) if (!t.test(p[k])) return `${k} must be HH:MM`;
  if (!Array.isArray(p.workDays) || p.workDays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return 'workDays must be 0–6 (Monday–Sunday)';
  if (toMin(p.workEnd) <= toMin(p.workStart)) return 'Work must end after it starts';
  if (toMin(p.latest) <= toMin(p.earliest)) return 'Latest must be after earliest';
  if (!Number.isInteger(p.bufferMins) || p.bufferMins < 0 || p.bufferMins > 120) return 'bufferMins must be 0–120';
  return null;
}

type Placed = { start: number; end: number; note?: string };

function stack(list: PlannedSession[], start: number, gapAfter: (s: PlannedSession, next: PlannedSession | undefined) => number, out: Map<string, Placed>): number {
  let t = start;
  list.forEach((s, i) => {
    out.set(s.uid, { start: t, end: t + dur(s) });
    t += dur(s) + gapAfter(s, list[i + 1]);
  });
  return t;
}

/** Start and end times (minutes after midnight) for one day's sessions. */
export function scheduleDay(sessions: PlannedSession[], week: PlanWeek, prefs: SchedulePrefs, opts: { morningTaken?: boolean; eveningTaken?: boolean } = {}): Map<string, Placed> {
  const out = new Map<string, Placed>();
  if (sessions.length === 0) return out;
  const date = sessions[0]!.date;
  const dow = weekdayIndex(date);
  const r5 = (m: number) => Math.floor(m / 5) * 5;

  // Non-work days: stack from the weekend start.
  if (!prefs.workDays.includes(dow)) {
    const bigDay = week.bigDay === date;
    const rehearsal = week.rehearsal === date;
    const ordered = [...sessions.filter((s) => s.sport !== 'WeightTraining'), ...sessions.filter((s) => s.sport === 'WeightTraining')];
    stack(ordered, toMin(prefs.weekendStart), (s, next) => {
      if (!next) return 0;
      if (bigDay) return s.sport === 'Swim' ? 90 : 60; // Friel: off your legs between legs
      if (rehearsal) return s.sport === 'Swim' ? 10 : 5; // transitions
      if (isBrick(next)) return 0; // straight off the bike
      return 15;
    }, out);
    return out;
  }

  // Work days: morning before work, evening after.
  const morningEnd = toMin(prefs.workStart) - prefs.bufferMins;
  const eveningStart = toMin(prefs.workEnd) + prefs.bufferMins;
  const earliest = toMin(prefs.earliest);
  const latest = toMin(prefs.latest);
  // A class or a time you set before work already uses the morning.
  const morningRoom = opts.morningTaken ? 0 : morningEnd - earliest;

  const orderEvening = (list: PlannedSession[]) => [...list.filter((s) => s.sport !== 'WeightTraining'), ...list.filter((s) => s.sport === 'WeightTraining')];

  // A class or a time you set after work already uses the evening: fit what you can before work, 10 min apart.
  if (opts.eveningTaken && !opts.morningTaken) {
    const early: PlannedSession[] = [];
    let used = 0;
    for (const s of orderEvening(sessions)) {
      const need = dur(s) + (early.length ? 10 : 0);
      if (used + need <= morningRoom) {
        early.push(s);
        used += need;
      }
    }
    stack(early, morningEnd - used, () => 10, out);
    stack(orderEvening(sessions.filter((s) => !early.includes(s))), eveningStart, () => 10, out);
    return out;
  }

  let morning = sessions.filter((s) => s.sport === 'Swim').slice(0, 1).filter((s) => dur(s) <= morningRoom);
  let evening = sessions.filter((s) => !morning.includes(s));
  evening = orderEvening(evening);
  const eveningMins = (list: PlannedSession[]) => list.reduce((a, s) => a + dur(s), 0) + Math.max(0, list.length - 1) * 10;

  if (morning.length === 0 && eveningStart + eveningMins(evening) > latest) {
    const first = evening.find((s) => s.sport !== 'WeightTraining' && dur(s) <= morningRoom);
    if (first) {
      morning = [first];
      evening = evening.filter((s) => s !== first);
    }
  }

  for (const s of morning) out.set(s.uid, { start: r5(morningEnd - dur(s)), end: r5(morningEnd - dur(s)) + dur(s) });
  const end = stack(evening, eveningStart, (s, next) => (next && isBrick(next) ? 0 : 10), out);
  if (end - 10 > latest) {
    const last = evening.at(-1);
    if (last) out.set(last.uid, { ...out.get(last.uid)!, note: `Runs past ${fmtClock(latest)}.` });
  }
  return out;
}

/**
 * Adds start/end times to sessions on any dates. A session with a start time you picked keeps it;
 * the rest of that day is placed around your working hours as usual.
 */
export function timeSessions(sessions: PlannedSession[], prefs: SchedulePrefs): PlannedSession[] {
  const byDate = new Map<string, PlannedSession[]>();
  for (const s of sessions) byDate.set(s.date, [...(byDate.get(s.date) ?? []), s]);
  const timed = new Map<string, Placed>();
  for (const [date, list] of byDate) {
    const week = weekForDate(date) ?? ({} as PlanWeek);
    // Set times: yours first, then a class's own time (e.g. the Tuesday swim class, 6:40–8:00 pm).
    const pinOf = (s: PlannedSession) => s.pinnedStart ?? s.fixedStart;
    const pinned = list.filter((x) => pinOf(x));
    const auto = list.filter((s) => !pinOf(s));
    // A workout you added is extra: its time doesn't push the plan's into the other end of the day.
    const taking = pinned.filter((s) => !s.added);
    const morningTaken = taking.some((s) => toMin(pinOf(s)!) < toMin(prefs.workStart));
    const eveningTaken = taking.some((s) => toMin(pinOf(s)!) >= toMin(prefs.workEnd));
    for (const [uid, p] of scheduleDay(auto, week, prefs, { morningTaken, eveningTaken })) timed.set(uid, p);
    for (const s of pinned) {
      const start = toMin(pinOf(s)!);
      const end = !s.pinnedStart && s.fixedEnd ? toMin(s.fixedEnd) : start + dur(s);
      timed.set(s.uid, { start, end });
    }
    // Flag clashes your own times can create.
    const working = prefs.workDays.includes(weekdayIndex(date));
    for (const s of pinned) {
      const me = timed.get(s.uid)!;
      const clash = list.find((o) => o !== s && timed.get(o.uid) && timed.get(o.uid)!.start < me.end && me.start < timed.get(o.uid)!.end);
      const notes = [
        clash && `Overlaps ${clash.name} (${fmtClock(timed.get(clash.uid)!.start)}).`,
        working && me.start < toMin(prefs.workEnd) && me.end > toMin(prefs.workStart) && 'During work hours.',
      ].filter(Boolean);
      if (notes.length) timed.set(s.uid, { ...me, note: notes.join(' ') });
    }
  }
  return sessions
    .map((s) => {
      const p = timed.get(s.uid);
      const { timeNote: _old, ...rest } = s;
      return p ? { ...rest, start: fromMin(p.start), end: fromMin(p.end), ...(p.note ? { timeNote: p.note } : {}) } : s;
    })
    .sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? '').localeCompare(b.start ?? ''));
}

/** Adds start/end times to every session in a week. */
export function withTimes<T extends { week: PlanWeek; sessions: PlannedSession[] }>(ww: T, prefs: SchedulePrefs): T {
  return { ...ww, sessions: timeSessions(ww.sessions, prefs) };
}

/** "17:30" → "5:30 pm" */
export function fmtClock(minOrHhmm: number | string): string {
  const m = typeof minOrHhmm === 'number' ? minOrHhmm : toMin(minOrHhmm);
  const h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, '0');
  return `${((h + 11) % 12) + 1}:${mm} ${h < 12 ? 'am' : 'pm'}`;
}
