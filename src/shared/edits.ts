// Your changes to the plan: move a workout, give it a time, change its length, make it easy, skip it, add a note,
// or add a workout of your own.
// The plan itself never changes; edits are applied on top of it wherever workouts are shown or sent
// (dashboard, Google Calendar feed, intervals.icu → watch), so "reset to plan" is always one click.

import { EDIT_FROM, PLAN_START, PLAN_WEEKS, RACE_DATE, UID_PREFIX } from './plan.ts';
import { weekdayIndex } from './dates.ts';
import { fromMin, timeSessions, toMin } from './schedule.ts';
import type { AddedWorkout, PlanEdits, PlannedRace, PlannedSession, SchedulePrefs, SessionEdit, Thresholds, Trip } from './types.ts';
import { applyTrips } from './trips.ts';
import { ADD_KINDS, buildWeek, type AddKind } from './workouts.ts';

/** Applies the date, time, note and skip parts of an edit (duration and "easy" are applied in buildWeek). */
export function applyEdit(s: PlannedSession, e: SessionEdit | undefined): PlannedSession {
  if (!e) return s;
  const out = { ...s };
  if (e.date && e.date !== s.date) {
    out.planDate = s.date;
    out.date = e.date;
  }
  if (e.start) out.pinnedStart = e.start;
  if (e.note) {
    out.note = e.note;
    out.description = `Your note: ${e.note}\n\n${s.description}`;
  }
  if (e.skip) out.skipped = true;
  return out;
}

export interface EffectivePlan {
  /** Workouts to do, with dates and times, sorted. */
  sessions: PlannedSession[];
  /** Workouts you skipped (so they can be restored). */
  skipped: PlannedSession[];
  races: PlannedRace[];
}

/**
 * The whole season with your edits applied, trips taken out, and (given your schedule) every workout timed around
 * your working hours.
 */
export function effectivePlan(th: Thresholds, edits: PlanEdits, prefs?: SchedulePrefs, trips: Trip[] = []): EffectivePlan {
  const all: PlannedSession[] = [];
  const races: PlannedRace[] = [];
  for (const w of PLAN_WEEKS) {
    const ww = buildWeek(w.week, th, edits);
    all.push(...applyTrips(ww.sessions.map((s) => applyEdit(s, edits[s.uid])), trips));
    if (ww.race) races.push(ww.race);
  }
  const active = all.filter((s) => !s.skipped);
  return {
    sessions: prefs ? timeSessions(active, prefs) : active.sort((a, b) => a.date.localeCompare(b.date)),
    skipped: all.filter((s) => s.skipped),
    races,
  };
}

export const inRange = (s: { date: string }, from: string, to: string) => s.date >= from && s.date <= to;

/** True when an edit no longer changes anything (and has been sent), so it can be dropped. */
export function isEmptyEdit(e: SessionEdit): boolean {
  return !e.pending && !e.add && e.date == null && e.start == null && e.mins == null && !e.easy && !e.skip && !e.note;
}

/** Checks a workout to add from the dashboard. Returns an error message, or null when it's fine. */
export function validateAdd(a: { kind?: unknown; date?: unknown; mins?: unknown; start?: unknown }): string | null {
  if (typeof a.kind !== 'string' || !(a.kind in ADD_KINDS)) return 'Pick a workout';
  if (typeof a.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(a.date) || a.date < EDIT_FROM || a.date > RACE_DATE) return `Pick a date between ${EDIT_FROM} and ${RACE_DATE}`;
  if (typeof a.mins !== 'number' || !Number.isInteger(a.mins) || a.mins < 10 || a.mins > 480) return 'Duration must be 10–480 minutes';
  if (a.start != null && (typeof a.start !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(a.start))) return 'Time must be HH:MM';
  return null;
}

export interface AddTime {
  /** "HH:MM" */
  start: string;
  /** Where that is on a work day. */
  slot: 'before work' | 'after work' | null;
  /** True when it's where the schedule puts it on its own (so it can stay unpinned and move with your day). */
  auto: boolean;
}

/**
 * When a workout you add would go: where the schedule puts it, around your working hours. Today, if that time has
 * already gone (`nowMin`, minutes after midnight), the next free time after work instead (on a day off, from now).
 */
export function addTime(th: Thresholds, edits: PlanEdits, prefs: SchedulePrefs, add: AddedWorkout, nowMin: number | null): AddTime | null {
  const uid = `${UID_PREFIX}preview`;
  const day = effectivePlan(th, { ...edits, [uid]: { add } }, prefs).sessions.filter((s) => s.date === add.date && s.start && s.end);
  const me = day.find((s) => s.uid === uid);
  if (!me) return null;
  const working = prefs.workDays.includes(weekdayIndex(add.date));
  const slotOf = (m: number) => (!working ? null : m < toMin(prefs.workStart) ? 'before work' : m >= toMin(prefs.workEnd) ? 'after work' : null);
  if (nowMin == null || toMin(me.start!) >= nowMin) return { start: me.start!, slot: slotOf(toMin(me.start!)), auto: true };
  const len = toMin(me.end!) - toMin(me.start!);
  let t = Math.ceil(Math.max(nowMin, working ? toMin(prefs.workEnd) + prefs.bufferMins : 0) / 5) * 5;
  for (const o of day.filter((s) => s !== me).sort((a, b) => a.start!.localeCompare(b.start!))) {
    if (toMin(o.start!) < t + len && toMin(o.end!) > t) t = Math.ceil((toMin(o.end!) + 10) / 5) * 5;
  }
  if (t + len > 24 * 60) return { start: me.start!, slot: slotOf(toMin(me.start!)), auto: true };
  return { start: fromMin(t), slot: slotOf(t), auto: false };
}

/** An id for a workout you add: by day and sport, the first one not already taken. */
export function addedUid(date: string, kind: AddKind, edits: PlanEdits): string {
  const base = `${UID_PREFIX}add-${date}-${ADD_KINDS[kind].sport.toLowerCase()}`;
  let n = 1;
  while (edits[n > 1 ? `${base}-${n}` : base]) n++;
  return n > 1 ? `${base}-${n}` : base;
}

export type EditPatch = { [K in 'date' | 'start' | 'mins' | 'easy' | 'skip' | 'note']?: SessionEdit[K] | null };

/** Checks a change from the dashboard. Returns an error message, or null when it's fine. */
export function validatePatch(p: EditPatch): string | null {
  if (p.date != null && (!/^\d{4}-\d{2}-\d{2}$/.test(p.date) || p.date < EDIT_FROM || p.date > RACE_DATE)) return `Pick a date between ${EDIT_FROM} and ${RACE_DATE}`;
  if (p.start != null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.start)) return 'Time must be HH:MM';
  if (p.mins != null && (!Number.isInteger(p.mins) || p.mins < 10 || p.mins > 480)) return 'Duration must be 10–480 minutes';
  if (p.easy != null && typeof p.easy !== 'boolean') return 'easy must be true or false';
  if (p.skip != null && typeof p.skip !== 'boolean') return 'skip must be true or false';
  if (p.note != null && (typeof p.note !== 'string' || p.note.length > 500)) return 'Notes are limited to 500 characters';
  return null;
}

/** Merges a patch into an edit. `null` clears a field; values equal to the plan clear it too. */
export function mergeEdit(prev: SessionEdit | undefined, p: EditPatch, plan: { date: string; mins: number }): SessionEdit {
  const next: SessionEdit = { ...prev };
  for (const k of ['date', 'start', 'mins', 'easy', 'skip', 'note'] as const) {
    if (!(k in p)) continue;
    const v = p[k];
    if (v == null || v === false || v === '') delete next[k];
    else (next as Record<string, unknown>)[k] = typeof v === 'string' ? v.trim() : v;
  }
  if (next.date === plan.date) delete next.date;
  if (next.mins === plan.mins) delete next.mins;
  return next;
}
