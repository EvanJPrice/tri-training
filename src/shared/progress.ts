// Your field tests over the season: one round per test week (weeks 1, 9, 21, 31), for the progress table and charts.

import { addDays } from './dates.ts';
import { PLAN_WEEKS, TEST_WEEKS, weekForDate } from './plan.ts';
import type { TestResult } from './types.ts';
import { formatPace, testMeasures } from './zones.ts';

export type Metric = keyof typeof testMeasures;

export const METRICS: Record<Metric, { label: string; unit: string; fmt: (v: number) => string; lowerIsBetter?: boolean }> = {
  css: { label: 'Swim CSS', unit: '/100 m', fmt: (v) => formatPace(v), lowerIsBetter: true },
  runPace: { label: 'Run threshold pace', unit: '/km', fmt: (v) => formatPace(v), lowerIsBetter: true },
  runLthr: { label: 'Run LTHR', unit: 'bpm', fmt: (v) => String(Math.round(v)) },
  bikeLthr: { label: 'Bike LTHR', unit: 'bpm', fmt: (v) => String(Math.round(v)) },
  ftp: { label: 'Bike FTP', unit: 'W', fmt: (v) => String(Math.round(v)) },
};

export interface Round {
  week: number;
  /** Monday of the test week. */
  start: string;
}

/** The plan's test rounds, in order. */
export const rounds = (): Round[] => [...TEST_WEEKS].sort((a, b) => a - b).map((week) => ({ week, start: PLAN_WEEKS[week - 1]!.start }));

/** The round a test belongs to: the last test week on or before it (a test done late still counts for its round). */
export function roundOf(date: string): number {
  const week = weekForDate(date)?.week ?? 1;
  const all = rounds();
  return [...all].reverse().find((r) => r.week <= week)?.week ?? all[0]!.week;
}

export interface MetricProgress {
  metric: Metric;
  /** Per round, the latest result in it (or null). */
  byRound: Array<{ value: number; date: string } | null>;
  /** Every result, oldest first. */
  points: Array<{ value: number; date: string }>;
  /** Latest minus first, when there are two or more. */
  change: number | null;
}

export function progress(tests: TestResult[]): MetricProgress[] {
  const sorted = [...tests].sort((a, b) => a.date.localeCompare(b.date));
  return (Object.keys(METRICS) as Metric[]).map((metric) => {
    const points = sorted.flatMap((t) => {
      const value = testMeasures[metric](t);
      return value == null ? [] : [{ value, date: t.date }];
    });
    const byRound = rounds().map((r) => points.filter((p) => roundOf(p.date) === r.week).at(-1) ?? null);
    // From the values as shown (whole seconds, bpm, watts), so it matches the table.
    const change = points.length >= 2 ? Math.round(points.at(-1)!.value) - Math.round(points[0]!.value) : null;
    return { metric, byRound, points, change };
  });
}

/** "6 s faster", "+4 bpm", "+12 W", or "no change". */
export function describeChange(metric: Metric, change: number): string {
  const m = METRICS[metric];
  const r = Math.round(change);
  if (r === 0) return 'no change';
  if (m.lowerIsBetter) return `${Math.abs(r)} s ${r < 0 ? 'faster' : 'slower'}`;
  return `${r > 0 ? '+' : '−'}${Math.abs(r)} ${m.unit}`;
}

/** When a round's tests are: its week, Monday to Sunday. */
export const roundEnd = (r: Round) => addDays(r.start, 6);
