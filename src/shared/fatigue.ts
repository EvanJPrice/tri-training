// Readiness checks and season totals.
// Warning signs come from the plan's "Strength, recovery, and injury prevention" section;
// form uses TrainingPeaks' TSB (see pmc.ts).

import { sportOf } from './compliance.ts';
import { PLAN_WEEKS, weekForDate } from './plan.ts';
import { formZone, type FormZone, type PmcDay } from './pmc.ts';
import type { ActivitySummary, WellnessDay } from './types.ts';

export type FlagLevel = 'danger' | 'warn' | 'info';
export interface Flag {
  level: FlagLevel;
  title: string;
}

export interface Readiness {
  date: string | null;
  ctl: number | null;
  atl: number | null;
  tsb: number | null;
  zone: FormZone | null;
  ramp: number | null;
  flags: Flag[];
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const r1 = (x: number) => Math.round(x * 10) / 10;

/** `today` is the PMC row for today; `wellness` supplies resting HR, HRV and sleep; `load` is the load-spike checks (load.ts). */
export function assessReadiness(today: PmcDay | null, wellness: WellnessDay[], load: Flag[] = []): Readiness {
  const flags: Flag[] = [];
  const days = [...wellness].sort((a, b) => a.id.localeCompare(b.id));

  if (today) {
    if (today.tsb < -30) {
      flags.push({ level: 'danger', title: `Form (TSB) ${today.tsb}: deep fatigue` });
    }
    if (today.ramp != null && today.ramp > 8) {
      flags.push({ level: 'warn', title: `Ramp rate ${today.ramp} CTL/week` });
    }
  }

  // Resting HR 5+ bpm above your normal for 2 or more days (normal = median of the 14 days before).
  const recent = days.slice(-2);
  const baseRhr = days.slice(-16, -2).map((d) => d.restingHR).filter((x): x is number => x != null);
  if (baseRhr.length >= 5 && recent.length === 2 && recent.every((d) => d.restingHR != null)) {
    const base = median(baseRhr);
    if (recent.every((d) => d.restingHR! >= base + 5)) {
      flags.push({ level: 'danger', title: `Resting HR up ${Math.round(recent.at(-1)!.restingHR! - base)} bpm` });
    }
  }

  // HRV: 3-day average more than 10% under the 2 weeks before.
  const hrvRecent = days.slice(-3).map((d) => d.hrv).filter((x): x is number => x != null);
  const hrvBase = days.slice(-17, -3).map((d) => d.hrv).filter((x): x is number => x != null);
  if (hrvRecent.length === 3 && hrvBase.length >= 7) {
    const drop = 1 - mean(hrvRecent) / mean(hrvBase);
    if (drop > 0.1) flags.push({ level: 'warn', title: `HRV down ${Math.round(drop * 100)}%` });
  }

  // Sleep: under 7 h on average over 3 nights.
  const sleep = days.slice(-3).map((d) => d.sleepSecs).filter((x): x is number => x != null);
  if (sleep.length === 3 && mean(sleep) < 7 * 3600) {
    flags.push({ level: 'warn', title: `Sleep averaging ${r1(mean(sleep) / 3600)} h` });
  }

  flags.push(...load);
  if (!today) flags.push({ level: 'info', title: 'No training data yet' });
  else if (flags.every((f) => f.level === 'info')) flags.unshift({ level: 'info', title: 'No warning signs' });

  return {
    date: today?.date ?? null,
    ctl: today?.ctl ?? null,
    atl: today?.atl ?? null,
    tsb: today?.tsb ?? null,
    zone: today ? formZone(today.tsb) : null,
    ramp: today?.ramp ?? null,
    flags,
  };
}

export interface SeasonWeek {
  week: number;
  start: string;
  phase: string;
  kind: string;
  plannedHours: number;
  plannedTss: number;
  /** Planned hours by sport. */
  plan: { swim: number; bike: number; run: number };
  /** Completed hours by sport. */
  swim: number;
  bike: number;
  run: number;
  other: number;
  completedHours: number;
  completedTss: number;
  event?: string;
}

/** One row per plan week: planned hours/TSS next to completed hours (by sport) and TSS. */
export function seasonWeeks(activities: ActivitySummary[], planned: Map<number, { hours: number; tss: number; swim?: number; bike?: number; run?: number }>): SeasonWeek[] {
  const rows: SeasonWeek[] = PLAN_WEEKS.map((w) => ({
    week: w.week,
    start: w.start,
    phase: w.phase,
    kind: w.kind,
    plannedHours: planned.get(w.week)?.hours ?? w.hours,
    plannedTss: planned.get(w.week)?.tss ?? 0,
    plan: { swim: planned.get(w.week)?.swim ?? 0, bike: planned.get(w.week)?.bike ?? 0, run: planned.get(w.week)?.run ?? 0 },
    swim: 0,
    bike: 0,
    run: 0,
    other: 0,
    completedHours: 0,
    completedTss: 0,
    event: w.race?.name ?? (w.rehearsal ? 'Half rehearsal' : w.bigDay ? 'Big Day' : w.tests ? 'Field tests' : undefined),
  }));
  for (const a of activities) {
    const w = weekForDate(a.start_date_local.slice(0, 10));
    if (!w || !a.moving_time) continue;
    const row = rows[w.week - 1]!;
    const h = a.moving_time / 3600;
    const s = sportOf(a.type);
    if (s === 'Swim') row.swim += h;
    else if (s === 'Ride') row.bike += h;
    else if (s === 'Run') row.run += h;
    else row.other += h;
    row.completedHours += h;
    row.completedTss += a.icu_training_load ?? 0;
  }
  return rows.map((r) => ({ ...r, swim: r1(r.swim), bike: r1(r.bike), run: r1(r.run), other: r1(r.other), completedHours: r1(r.completedHours), completedTss: Math.round(r.completedTss), plannedHours: r1(r.plannedHours) }));
}
