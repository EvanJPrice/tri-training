// Performance Management Chart, as TrainingPeaks defines it:
//   CTL (Fitness)  today = CTL yesterday + (TSS today − CTL yesterday) / 42
//   ATL (Fatigue)  today = ATL yesterday + (TSS today − ATL yesterday) / 7
//   TSB (Form)     today = CTL yesterday − ATL yesterday        ("yesterday's fitness minus yesterday's fatigue")
//   Ramp rate      = CTL today − CTL 7 days ago (fitness gained per week)
// Days with no training count as TSS 0. Future days use the planned TSS from the training plan.

import { addDays, daysBetween } from './dates.ts';

export const CTL_DAYS = 42;
export const ATL_DAYS = 7;

export interface PmcDay {
  date: string;
  tss: number;
  ctl: number;
  atl: number;
  tsb: number;
  ramp: number | null;
  projected: boolean;
}

export interface PmcInput {
  from: string;
  to: string;
  /** Completed TSS by date. */
  actual: Map<string, number>;
  /** Planned TSS by date, used for dates on or after `projectFrom` that have no completed TSS. */
  planned?: Map<string, number>;
  projectFrom?: string;
  seed?: { ctl: number; atl: number };
}

export function computePmc({ from, to, actual, planned, projectFrom, seed = { ctl: 0, atl: 0 } }: PmcInput): PmcDay[] {
  const out: PmcDay[] = [];
  let ctl = seed.ctl;
  let atl = seed.atl;
  const n = daysBetween(from, to);
  for (let i = 0; i <= n; i++) {
    const date = addDays(from, i);
    const done = actual.get(date) ?? 0;
    const future = projectFrom != null && date >= projectFrom;
    const projected = future && done === 0;
    const tss = projected ? (planned?.get(date) ?? 0) : done;
    const tsb = ctl - atl; // yesterday's values
    ctl += (tss - ctl) / CTL_DAYS;
    atl += (tss - atl) / ATL_DAYS;
    const weekAgo = out.at(-7);
    out.push({ date, tss, ctl: round1(ctl), atl: round1(atl), tsb: round1(tsb), ramp: weekAgo ? round1(ctl - weekAgo.ctl) : null, projected });
  }
  return out;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

export type FormZone = 'Transition' | 'Fresh' | 'Neutral' | 'Optimal training' | 'High risk';

/**
 * Common TSB guidance (Coggan/Friel; not an official TrainingPeaks scale):
 * above +25 fitness is fading, +5 to +25 fresh / race-ready, −10 to +5 neutral,
 * −30 to −10 productive training, below −30 high risk of overreaching.
 */
export function formZone(tsb: number): FormZone {
  if (tsb > 25) return 'Transition';
  if (tsb > 5) return 'Fresh';
  if (tsb >= -10) return 'Neutral';
  if (tsb >= -30) return 'Optimal training';
  return 'High risk';
}
