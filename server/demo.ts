// Sample data so the dashboard is usable before an intervals.icu API key is set.
// Deterministic: the same dates always produce the same numbers.
// Inside the plan, demo activities follow the planned workouts (with misses and over/under-shoots,
// so compliance colours show up); before the plan, a typical beginner week.

import { addDays, daysBetween, weekdayIndex } from '../src/shared/dates.ts';
import { weekForDate } from '../src/shared/plan.ts';
import type { ActivitySummary, Thresholds, WellnessDay } from '../src/shared/types.ts';
import { buildWeek } from '../src/shared/workouts.ts';

function noise(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

const LOAD_PER_HOUR: Record<string, number> = { Swim: 45, Ride: 55, Run: 62, WeightTraining: 0 };
const PRE_PLAN_WEEK: Array<[number, string, number]> = [
  [1, 'Swim', 40],
  [2, 'Run', 40],
  [3, 'Ride', 60],
  [4, 'Swim', 40],
  [5, 'Run', 55],
  [6, 'Ride', 100],
];

function zoneTimes(secs: number, seed: number): number[] {
  // Mostly Z1–Z2, as the plan intends: 7 Friel zones (1, 2, 3, 4, 5a, 5b, 5c).
  const w = [0.3 + noise(seed) * 0.1, 0.45 + noise(seed + 1) * 0.1, 0.12, 0.06, 0.02, 0.01, 0.004];
  const total = w.reduce((a, b) => a + b, 0);
  return w.map((x) => Math.round((secs * x) / total));
}

function activity(date: string, type: string, secs: number, seed: number, km: number): ActivitySummary {
  return {
    id: `demo-${date}-${type}-${seed}`,
    start_date_local: `${date}T07:00:00`,
    type,
    name: `Demo ${type.toLowerCase()}`,
    moving_time: secs,
    distance: Math.round(km * 1000),
    icu_training_load: Math.round((secs / 3600) * (LOAD_PER_HOUR[type] ?? 40)),
    icu_hr_zone_times: type === 'WeightTraining' ? null : zoneTimes(secs, seed),
  };
}

export function demoActivities(oldest: string, newest: string, th: Thresholds): ActivitySummary[] {
  const out: ActivitySummary[] = [];
  const weeks = new Map<number, ReturnType<typeof buildWeek>>();
  for (let i = 0; i <= daysBetween(oldest, newest); i++) {
    const date = addDays(oldest, i);
    const seedBase = Number(date.replaceAll('-', ''));
    const pw = weekForDate(date);
    if (pw) {
      if (!weeks.has(pw.week)) weeks.set(pw.week, buildWeek(pw.week, th));
      weeks.get(pw.week)!.sessions.filter((s) => s.date === date).forEach((s, j) => {
        const seed = seedBase + j;
        const r = noise(seed);
        if (r < 0.08) return; // missed
        const factor = r < 0.15 ? 0.6 : r > 0.95 ? 1.35 : 0.9 + noise(seed + 2) * 0.2;
        const secs = Math.round(s.movingTimeSec * factor);
        const km = s.sport === 'Swim' ? ((s.distanceM ?? 0) / 1000) * factor : s.sport === 'Ride' ? (secs / 3600) * 27 : s.sport === 'Run' ? (secs / 3600) * 9.5 : 0;
        out.push(activity(date, s.sport, secs, seed, km));
      });
    } else {
      const dow = weekdayIndex(date);
      for (const [d, type, mins] of PRE_PLAN_WEEK) {
        if (d !== dow) continue;
        const seed = seedBase + d;
        if (noise(seed) < 0.12) continue;
        const secs = Math.round(mins * 60 * (0.85 + noise(seed + 1) * 0.3));
        out.push(activity(date, type, secs, seed, type === 'Swim' ? secs / 140 / 10 : type === 'Ride' ? (secs / 3600) * 26 : (secs / 3600) * 9.5));
      }
    }
  }
  return out.reverse();
}

export function demoWellness(oldest: string, newest: string): WellnessDay[] {
  const out: WellnessDay[] = [];
  for (let i = 0; i <= daysBetween(oldest, newest); i++) {
    const date = addDays(oldest, i);
    const seed = Number(date.replaceAll('-', ''));
    const daysLeft = daysBetween(date, newest);
    out.push({
      id: date,
      // The last two days show elevated resting HR so the warning flag is visible in the demo.
      restingHR: Math.round(54 + noise(seed) * 3 + (daysLeft < 2 ? 8 : 0)),
      hrv: Math.round(62 + noise(seed + 7) * 10),
      sleepSecs: Math.round((7 + noise(seed + 3) * 1.5) * 3600),
    });
  }
  return out;
}
