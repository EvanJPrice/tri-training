// The season, modeled on Joe Friel's iron-distance periodization (The Triathlete's Training Bible):
//   Prep → Base 1–3 → Build 1–2 → Peak → Race, with a rest week every third week (Friel's advice for
//   first-timers; every fourth after a 70.3 or a full), weekly hours climbing from where you are now to the plan's biggest week.
//
// The plan comes from the athlete's profile (profile.ts): a hand-written week table if it has one, otherwise
// one generated from the race date, the distance and the hours. applyProfile() swaps it in; the exports below
// are live bindings, so every module sees the current plan. The server applies the stored profile before each
// request; the browser applies the one it loads at sign-in.

import { addDays, daysBetween } from './dates.ts';
import { blockWeeks, weeksToRace, type Distance, type Profile, type WeekRow } from './profile.ts';
import { SAMPLE } from './profiles/preset.ts';
import type { Phase, PlanWeek } from './types.ts';

// ---------- generated plans ----------

/** Training blocks (load weeks, then a rest week), most important first: a short plan keeps the first ones. */
const BLOCK_PRIORITY: Phase[] = ['Build 2', 'Build 1', 'Base 2', 'Base 3', 'Build 2', 'Build 1', 'Base 3', 'Base 1', 'Base 2', 'Base 1'];
const PHASE_ORDER: Phase[] = ['Prep', 'Base 1', 'Base 2', 'Base 3', 'Build 1', 'Build 2', 'Peak', 'Race'];
const half = (h: number) => Math.round(h * 2) / 2;

export interface GeneratedPlan {
  rows: WeekRow[];
  testWeeks: number[];
  bigDayWeeks: number[];
}

/**
 * A plan from the race date and hours: Peak, Peak, Race at the end; before that, three- or four-week blocks back
 * to the start (Build first, then Base, then Prep for anything longer than a full season); a week or two of Prep left
 * over goes first. Load weeks climb evenly from the starting hours to the peak, never more than about 10% a week.
 * Field tests in week 1 and then in a rest week about every two months; a Big Day race rehearsal in the rest
 * week before Peak.
 */
export function generatePlan(
  start: string,
  raceDate: string,
  hours: { start: number; peak: number },
  distance: Distance,
  block: 3 | 4 = 3,
): GeneratedPlan {
  const n = weeksToRace(start, raceDate);
  const body = Math.max(0, n - 3);
  const blocks = Array.from({ length: Math.floor(body / block) }, (_, i) => BLOCK_PRIORITY[i] ?? 'Prep');
  blocks.sort((a, b) => PHASE_ORDER.indexOf(a) - PHASE_ORDER.indexOf(b));
  const phases: Array<{ phase: Phase; rest?: boolean }> = [
    ...Array.from({ length: body % block }, () => ({ phase: 'Prep' as Phase })),
    ...blocks.flatMap((phase) => [...Array.from({ length: block - 1 }, () => ({ phase })), { phase, rest: true }]),
  ];

  const loads = phases.filter((p) => !p.rest).length;
  const rows: WeekRow[] = [];
  let load = hours.start;
  let top = hours.start;
  let i = 0;
  for (const p of phases) {
    if (p.rest) {
      rows.push([p.phase, Math.max(3, half(load * 0.6)), 'rest']);
      continue;
    }
    const target = loads > 1 ? hours.start + ((hours.peak - hours.start) * i) / (loads - 1) : hours.peak;
    load = i === 0 ? hours.start : Math.min(target, load + Math.max(0.5, load * 0.1));
    top = Math.max(top, load);
    rows.push([p.phase, half(load)]);
    i++;
  }
  rows.push(['Peak', half(top * 0.8)], ['Peak', half(top * 0.72)], ['Race', half(top * 0.4)]);

  const testWeeks = [1];
  rows.forEach(([, , kind], idx) => {
    const week = idx + 1;
    if (kind === 'rest' && week - testWeeks.at(-1)! >= 8 && week <= n - 7) testWeeks.push(week);
  });
  // The Big Day takes most of its week: the week gets at least the rehearsal plus a little around it.
  const bigDay = n - 3;
  const bigDayWeeks = rows[bigDay - 1]?.[2] === 'rest' && !testWeeks.includes(bigDay) ? [bigDay] : [];
  for (const w of bigDayWeeks) rows[w - 1] = [rows[w - 1]![0], Math.max(rows[w - 1]![1], distance === 'full' ? 9 : 6), 'rest'];
  return { rows, testWeeks, bigDayWeeks };
}

// ---------- the current plan ----------

/** The profile the plan was built from. */
export let PROFILE: Profile = SAMPLE;
export let PLAN_START = '';
export let RACE_DATE = '';
export let RACE_NAME = '';
/** Where the race is, for headings and the calendar feed. */
export let RACE_PLACE: string | undefined;
export let RACE_DISTANCE: Distance = 'full';
/** Solo half-distance rehearsal before a full, if the plan has one. */
export let HALF_REHEARSAL: { date: string; name: string } | null = null;
/** Workout ids on intervals.icu start with this. */
export let UID_PREFIX = '';
/** Friel's "Big Day" race rehearsal weeks: swim, ride and run at race effort on the Saturday. */
export let BIG_DAY_WEEKS = new Set<number>();
/** Field-test weeks: baseline in week 1, then in rest weeks so the tests are done fresh. */
export let TEST_WEEKS = new Set<number>();
export let PLAN_WEEKS: PlanWeek[] = [];
/** How many weeks the plan has (race week is the last). */
export let TOTAL_WEEKS = 0;
/** The week before week 1. Nothing is planned in it, but you can move a workout there to do it early. */
export let WEEK_ZERO: PlanWeek = { week: 0, start: '', phase: 'Prep', hours: 0, kind: 'easy' };
/** The earliest date a workout can be moved to. */
export let EDIT_FROM = '';

let applied = '';

/** Makes `p` the current plan. */
export function applyProfile(p: Profile): void {
  const key = JSON.stringify(p);
  if (key === applied) return;
  const generated = p.weeks ? null : generatePlan(p.start, p.race.date, p.hours, p.race.distance, blockWeeks(p.about));
  const rows = p.weeks ?? generated!.rows;
  PROFILE = p;
  PLAN_START = p.start;
  RACE_DATE = p.race.date;
  RACE_NAME = p.race.name;
  RACE_PLACE = p.race.place;
  RACE_DISTANCE = p.race.distance;
  HALF_REHEARSAL = p.race.distance === 'full' ? (p.halfRehearsal ?? null) : null;
  UID_PREFIX = p.uidPrefix ?? 'plan-';
  BIG_DAY_WEEKS = new Set(generated?.bigDayWeeks ?? p.bigDayWeeks ?? []);
  TEST_WEEKS = new Set(generated?.testWeeks ?? p.testWeeks ?? [1]);
  PLAN_WEEKS = rows.map(([phase, hours, kind], i) => {
    const week = i + 1;
    const start = addDays(PLAN_START, i * 7);
    const end = addDays(start, 6);
    const pw: PlanWeek = { week, start, phase, hours, kind: kind === 'rest' ? 'easy' : 'load' };
    if (HALF_REHEARSAL && HALF_REHEARSAL.date >= start && HALF_REHEARSAL.date <= end) pw.rehearsal = HALF_REHEARSAL.date;
    if (RACE_DATE >= start && RACE_DATE <= end) pw.race = { date: RACE_DATE, name: RACE_NAME, priority: 'A' };
    if (BIG_DAY_WEEKS.has(week)) pw.bigDay = addDays(start, 5);
    if (TEST_WEEKS.has(week)) pw.tests = true;
    return pw;
  });
  if (PLAN_WEEKS.at(-1)?.race?.date !== RACE_DATE) throw new Error('Plan must end in race week');
  TOTAL_WEEKS = PLAN_WEEKS.length;
  WEEK_ZERO = { week: 0, start: addDays(PLAN_START, -7), phase: 'Prep', hours: 0, kind: 'easy' };
  EDIT_FROM = WEEK_ZERO.start;
  applied = key;
}

applyProfile(SAMPLE);

/** The plan week containing a date, or null before the start / after race day. */
export function weekForDate(iso: string): PlanWeek | null {
  const offset = daysBetween(PLAN_START, iso);
  if (offset < 0) return null;
  return PLAN_WEEKS[Math.floor(offset / 7)] ?? null;
}

export function getWeek(week: number): PlanWeek {
  const w = PLAN_WEEKS[week - 1];
  if (!w) throw new Error(`No week ${week}; the plan has ${PLAN_WEEKS.length} weeks`);
  return w;
}
