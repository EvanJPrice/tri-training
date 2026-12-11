// Trips and other time away (a canoe trip, a wedding weekend). A trip takes its days out of the plan everywhere
// the plan is shown or sent, so nothing lands on your watch or calendar while you're gone. The plan itself never
// changes: delete the trip and the workouts come back.

import { EDIT_FROM, HALF_REHEARSAL, PLAN_WEEKS, RACE_DATE, RACE_NAME } from './plan.ts';
import { addDays, formatShortDate } from './dates.ts';
import type { PlannedSession, Trip } from './types.ts';

export const TRIP_KINDS: Record<Trip['kind'], { label: string }> = {
  away: { label: 'Away' },
  light: { label: 'Light' },
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Checks a trip from the dashboard. Returns an error message, or null when it's fine. */
export function validateTrip(t: Partial<Trip> | undefined): string | null {
  if (!t) return 'Missing trip';
  if (typeof t.name !== 'string' || !t.name.trim()) return 'Give the trip a name';
  if (t.name.trim().length > 60) return 'Names are limited to 60 characters';
  if (typeof t.from !== 'string' || !ISO.test(t.from) || typeof t.to !== 'string' || !ISO.test(t.to)) return 'Dates must be YYYY-MM-DD';
  if (t.from > t.to) return 'The trip ends before it starts';
  if (t.to < EDIT_FROM || t.from > RACE_DATE) return `Trips need to fall between ${formatShortDate(EDIT_FROM)} and race day, ${formatShortDate(RACE_DATE)}`;
  if (t.kind !== 'away' && t.kind !== 'light') return 'Pick "away" or "light"';
  return null;
}

export const onTrip = (t: Trip, date: string) => date >= t.from && date <= t.to;

/** The trip covering a date, if any (the longest-standing one wins when two overlap). */
export function tripOn(trips: Trip[], date: string): Trip | undefined {
  return trips.find((t) => onTrip(t, date));
}

/** Marks the workouts a trip takes out: skipped, with the trip's name. Workouts you added yourself stay (you chose them knowing). */
export function applyTrips(sessions: PlannedSession[], trips: Trip[]): PlannedSession[] {
  if (!trips.length) return sessions;
  return sessions.map((s) => {
    if (s.added || s.skipped) return s;
    const t = tripOn(trips, s.date);
    if (!t || (t.kind === 'light' && s.sport === 'Run')) return s;
    return { ...s, skipped: true, away: t.name };
  });
}

/** "Jul 3 – Jul 12", or "Jul 3" for a single day. */
export function tripDates(t: { from: string; to: string }): string {
  return t.from === t.to ? formatShortDate(t.from) : `${formatShortDate(t.from)} – ${formatShortDate(t.to)}`;
}

/** The plan's key days a trip would swallow, so you can move the trip or know what you're giving up. */
export function tripClashes(t: { from: string; to: string }): string[] {
  const out: string[] = [];
  const hit = (date: string) => date >= t.from && date <= t.to;
  if (hit(RACE_DATE)) out.push(`race day (${RACE_NAME}, ${formatShortDate(RACE_DATE)})`);
  for (const w of PLAN_WEEKS) {
    const end = addDays(w.start, 6);
    if (w.bigDay && hit(w.bigDay)) out.push(`the Big Day rehearsal on ${formatShortDate(w.bigDay)}`);
    if (w.rehearsal && hit(w.rehearsal)) out.push(`the ${(HALF_REHEARSAL?.name ?? 'rehearsal').toLowerCase()} on ${formatShortDate(w.rehearsal)}`);
    if (w.tests && t.from <= end && t.to >= w.start) out.push(`field tests in week ${w.week} (${formatShortDate(w.start)})`);
  }
  return out;
}

