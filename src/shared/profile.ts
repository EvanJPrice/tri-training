// Who the plan is for: the race, when training starts, how many hours a week, and the athlete's own extras.
// A new copy of the dashboard asks for this on its setup screen; the plan (plan.ts) is built from it.
// The race can be changed later in Settings → Plan, which is how the next race gets its own plan.

import { addDays, daysBetween, weekdayIndex } from './dates.ts';
import type { Phase } from './types.ts';

export type Distance = 'full' | 'half';

export const DISTANCES: Record<Distance, { label: string; legs: string }> = {
  full: { label: 'Full (140.6)', legs: '2.4 mi swim · 112 mi bike · 26.2 mi run' },
  half: { label: '70.3', legs: '1.2 mi swim · 56 mi bike · 13.1 mi run' },
};

/** Triathlons done before: none, sprint or Olympic, a 70.3, a full. */
export type Experience = 'new' | 'short' | 'half' | 'full';
export const EXPERIENCE: Record<Experience, string> = { new: 'None yet', short: 'Sprint or Olympic', half: 'A 70.3', full: 'A full' };

export type Goal = 'finish' | 'strong' | 'time';
export const GOALS: Record<Goal, string> = { finish: 'Finish', strong: 'Finish strong', time: 'A time' };

/** The setup questions: what you've done and what you're after. */
export interface About {
  experience: Experience;
  goal: Goal;
  /** With a time goal: "12:30" (hours:minutes). */
  targetTime?: string;
}

/** One week of a hand-written plan: phase, endurance hours, and 'rest' for a rest week. */
export type WeekRow = [phase: Phase, hours: number, kind?: 'rest'];

export interface Profile {
  /** First name: the passkey's name and the shared plan's heading. */
  name?: string;
  race: {
    name: string;
    /** "Tempe, Arizona" */
    place?: string;
    /** Race day, YYYY-MM-DD. */
    date: string;
    distance: Distance;
    /** Goal for the race event's notes, e.g. "Goal: finish feeling good." */
    goal?: string;
  };
  /** Monday of week 1. */
  start: string;
  /** Weekly endurance hours now (week 1) and at the plan's biggest week. */
  hours: { start: number; peak: number };
  /** Where you train: dates and workout times use it. */
  timeZone: string;
  /** Experience and goal, from the setup questions: they suggest the hours, set the rest rhythm and the race-day goal. */
  about?: About;

  // Everything below is optional: the generated plan works without it.

  /** A hand-written week table instead of the generated one. */
  weeks?: WeekRow[];
  /** Field-test weeks and Big Day weeks, with a hand-written table. */
  testWeeks?: number[];
  bigDayWeeks?: number[];
  /** A solo half-distance rehearsal before a full (a Sunday), with its own light week. */
  halfRehearsal?: { date: string; name: string };
  /** Prefix of the plan's workout ids on intervals.icu. Each race gets its own, so the next race's workouts don't overwrite this one's. */
  uidPrefix?: string;
  /** Notes about the course and conditions, added to the long rides, open-water swims and the last weeks' key sessions. */
  course?: { bike?: string; swim?: string; heat?: string };
  /** Domain in the calendar feed's event ids. Kept as it was so a subscribed calendar updates its events instead of duplicating them. */
  feedDomain?: string;
  /** The race in the header image, if there's one in public/ (e.g. "/race.png"). */
  logo?: string;
  extras?: {
    /** A weekly social run that stands in for an easy run. */
    runClub?: { name: string; dow: number; mins: number; km?: number };
    /** A swim class that takes the place of the plan's swim on its day while it runs. */
    swimClass?: { dow: number; start: string; end: string; from: string; until: string };
    /** A knee to look after (patellar tendon): pre-run loading, pain rules, hops, and single-leg work starting on that side. */
    knee?: { side: 'left' | 'right'; why: string };
    /** Usual cadence now, for the cadence notes. */
    cadence?: { run: number; bike: number };
    /** Glossary text of your own (your max HR, your bikes), by entry id. */
    glossary?: Record<string, { short?: string; body?: string }>;
  };
}

/** The Monday on or after a date. */
export function nextMonday(iso: string): string {
  const dow = weekdayIndex(iso);
  return dow === 0 ? iso : addDays(iso, 7 - dow);
}

/** Weeks from the start through race week. */
export function weeksToRace(start: string, raceDate: string): number {
  return Math.floor(daysBetween(start, raceDate) / 7) + 1;
}

export const MIN_WEEKS = 10;
export const MAX_WEEKS = 52;

/** What's wrong with a profile, or null. Used on the setup screen and when it's saved. */
export function profileProblem(p: Profile): string | null {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!p.race?.name?.trim()) return 'Name the race.';
  if (!iso.test(p.race.date ?? '')) return 'Pick the race date.';
  if (!(p.race.distance in DISTANCES)) return 'Pick the distance.';
  if (!iso.test(p.start ?? '') || weekdayIndex(p.start) !== 0) return 'The plan starts on a Monday.';
  const n = weeksToRace(p.start, p.race.date);
  if (n < MIN_WEEKS) return `The race is ${Math.max(0, n)} weeks away; the plan needs at least ${MIN_WEEKS}.`;
  if (n > MAX_WEEKS && !p.weeks) return `The race is ${n} weeks away; start the plan within a year of it.`;
  if (p.weeks && p.weeks.length !== n) return `The week table has ${p.weeks.length} weeks; the race is in week ${n}.`;
  if (p.about) {
    if (!(p.about.experience in EXPERIENCE)) return 'Pick your experience.';
    if (!(p.about.goal in GOALS)) return 'Pick a goal.';
    if (p.about.goal === 'time' && !/^\d{1,2}:[0-5]\d$/.test(p.about.targetTime ?? '')) return 'Write the time goal as hours:minutes, e.g. 12:30.';
  }
  const { start, peak } = p.hours ?? {};
  if (!(start >= 1 && start <= 30) || !(peak >= 3 && peak <= 30)) return 'Weekly hours are between 1 and 30.';
  if (peak < start) return 'Peak hours are at least where you start.';
  try {
    new Intl.DateTimeFormat('en', { timeZone: p.timeZone });
  } catch {
    return 'Unknown time zone.';
  }
  return null;
}

/**
 * Weekly hours to start from and to peak at, for the distance, experience and goal: a starting point to change.
 * Full: 13–16 h at the peak, an hour more for a time goal; 70.3: 8–10, likewise.
 */
export function suggestedHours(distance: Distance, about: Pick<About, 'experience' | 'goal'>): { start: number; peak: number } {
  const level = (['new', 'short', 'half', 'full'] as const).indexOf(about.experience);
  const push = about.goal === 'time' ? 1 : 0;
  const peak = distance === 'full' ? 13 + level + push : 8 + Math.min(level, 2) + push;
  return { start: 4 + level, peak };
}

/**
 * Weeks per training block, rest week included. Friel: three (two hard, one easy) for a first long-course season;
 * after a 70.3 or a full, four (three hard, one easy).
 */
export const blockWeeks = (about?: About): 3 | 4 => (about && (about.experience === 'half' || about.experience === 'full') ? 4 : 3);

/** The race-day goal for the race's notes: written by hand, or from the setup answers. */
export function goalNote(p: Profile): string | undefined {
  if (p.race.goal) return p.race.goal;
  switch (p.about?.goal) {
    case 'finish':
      return 'Goal: finish feeling good. Hold back on the bike; walk the aid stations if you need to.';
    case 'strong':
      return 'Goal: finish strong. Steady and patient on the bike, so the run is your best leg.';
    case 'time':
      return `Goal: ${p.about.targetTime}. Pace by effort and heart rate, not the clock, until the last third of the run.`;
    default:
      return undefined;
  }
}

/** A short, stable id for a race, for its workouts on intervals.icu: "ironmanarizona27-". */
export function racePrefix(race: Profile['race']): string {
  const slug = race.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) || 'race';
  return `${slug}${race.date.slice(2, 4)}-`;
}

/** The pieces of a profile that a person sets up; the rest is carried over from what was there. */
export function withSetup(prev: Profile | null, next: Pick<Profile, 'name' | 'race' | 'start' | 'hours' | 'timeZone' | 'about'>): Profile {
  const sameRace = prev && prev.race.date === next.race.date && prev.race.distance === next.race.distance && prev.start === next.start;
  const samePlan = sameRace && prev.hours.start === next.hours.start && prev.hours.peak === next.hours.peak;
  if (prev && samePlan) return { ...prev, ...next, race: { ...prev.race, ...next.race } };
  // A new race or new hours: a generated plan, with this race's own workout ids. Personal extras stay.
  return {
    name: next.name,
    race: { name: next.race.name.trim(), place: next.race.place?.trim() || undefined, date: next.race.date, distance: next.race.distance },
    start: next.start,
    hours: next.hours,
    timeZone: next.timeZone,
    ...(next.about ? { about: next.about } : {}),
    uidPrefix: sameRace ? prev.uidPrefix : racePrefix(next.race),
    ...(prev?.extras ? { extras: prev.extras } : {}),
  };
}
