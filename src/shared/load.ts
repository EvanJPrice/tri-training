// Load spikes: this week against your last 4 weeks, overall and per sport.
// The acute:chronic idea (Gabbett 2016) in weeks: the warning compares this week with the biggest of the 4 full weeks
// before, i.e. how far into new territory you're going. (Against the 4-week average, the plan's own build-two-rest-one
// rhythm reads as a spike every time a rest week ends; the average and ratio are still shown for reference.)
// Running gets the tightest limits because that's where the injuries come from (Nielsen 2014: more than about 30%
// more running in 2 weeks raised injury risk), plus a check on the long run. Bike and swim are low impact, so they're
// only noted. Done exactly as written, the plan never goes past info level.
//
// This week counts what's done so far plus what's still planned, so a spike shows up before you've run into it.

import { addDays, weekdayIndex } from './dates.ts';
import type { Flag, FlagLevel } from './fatigue.ts';

const mondayOf = (iso: string) => addDays(iso, -weekdayIndex(iso));

export type LoadSport = 'Swim' | 'Ride' | 'Run';

/** One workout, done or planned. `mins` is moving time. */
export interface LoadEntry {
  date: string;
  sport: LoadSport | null;
  mins: number;
  tss: number;
}

export interface LoadRow {
  key: 'All' | LoadSport | 'LongRun';
  label: string;
  unit: 'TSS' | 'min';
  /** This week: done so far plus still planned. */
  week: number;
  done: number;
  /** Average of the 4 full weeks before (for the long run: the longest run in those weeks). */
  base: number;
  /** The biggest of those 4 weeks. */
  peak: number;
  /** week / base: the acute:chronic ratio, when there's enough of a base to compare against. */
  ratio: number | null;
  /** week / peak: how far past your biggest recent week. This is what sets the level. */
  vsPeak: number | null;
  level: FlagLevel | null;
}

export interface LoadCheck {
  weekStart: string;
  rows: LoadRow[];
  flags: Flag[];
}

interface Rule {
  key: LoadRow['key'];
  label: string;
  unit: LoadRow['unit'];
  /** Below this base there's too little to compare against. */
  minBase: number;
  /** The increase must be at least this much (TSS or minutes) to count. */
  minRise: number;
  /** [this week / biggest recent week, level] from the highest down. */
  steps: Array<[number, FlagLevel]>;
}

const RULES: Rule[] = [
  { key: 'All', label: 'All training', unit: 'TSS', minBase: 100, minRise: 100, steps: [[1.5, 'warn'], [1.3, 'info']] },
  { key: 'Run', label: 'Running', unit: 'min', minBase: 30, minRise: 30, steps: [[1.5, 'danger'], [1.3, 'warn']] },
  { key: 'Ride', label: 'Cycling', unit: 'min', minBase: 60, minRise: 60, steps: [[1.5, 'info']] },
  { key: 'Swim', label: 'Swimming', unit: 'min', minBase: 20, minRise: 30, steps: [[1.5, 'info']] },
];

/** Long run: more than this many minutes over your longest run in the 4 weeks before. */
const LONG_RUN_JUMP = 20;
const LONG_RUN_MIN_BASE = 20;

const r2 = (x: number) => Math.round(x * 100) / 100;

/**
 * `done`: recorded workouts (at least the last 5 weeks). `planned`: the plan's workouts for this week.
 * Days before today count what you did, days after count the plan, and today counts whichever is more per sport.
 */
export function loadChecks(today: string, done: LoadEntry[], planned: LoadEntry[]): LoadCheck {
  const monday = mondayOf(today);
  const from = addDays(monday, -28);
  const weekIdx = (d: string) => Math.floor((Date.parse(d) - Date.parse(from)) / (7 * 864e5));

  type Totals = { All: number; Swim: number; Ride: number; Run: number; LongRun: number };
  const zero = (): Totals => ({ All: 0, Swim: 0, Ride: 0, Run: 0, LongRun: 0 });
  const prior = [zero(), zero(), zero(), zero()];
  const add = (t: Totals, e: LoadEntry) => {
    t.All += e.tss;
    if (e.sport) t[e.sport] += e.mins;
    if (e.sport === 'Run') t.LongRun = Math.max(t.LongRun, e.mins);
  };
  for (const e of done) if (e.date >= from && e.date < monday) add(prior[weekIdx(e.date)]!, e);

  const thisDone = zero();
  const thisWeek = zero();
  for (let i = 0; i < 7; i++) {
    const date = addDays(monday, i);
    const did = zero();
    const plan = zero();
    for (const e of done) if (e.date === date) add(did, e);
    for (const e of planned) if (e.date === date) add(plan, e);
    const use = date < today ? did : date > today ? plan : null;
    for (const k of Object.keys(thisWeek) as Array<keyof Totals>) {
      if (date <= today) thisDone[k] = k === 'LongRun' ? Math.max(thisDone[k], did[k]) : thisDone[k] + did[k];
      const v = use ? use[k] : Math.max(did[k], plan[k]);
      thisWeek[k] = k === 'LongRun' ? Math.max(thisWeek[k], v) : thisWeek[k] + v;
    }
  }

  const rows: LoadRow[] = [];
  const flags: Flag[] = [];

  for (const rule of RULES) {
    const k = rule.key as keyof Totals;
    const base = prior.reduce((s, t) => s + t[k], 0) / 4;
    const peak = Math.max(...prior.map((t) => t[k]));
    const week = thisWeek[k];
    const ratio = base >= rule.minBase ? week / base : null;
    const vsPeak = base >= rule.minBase ? week / peak : null;
    const level = vsPeak != null && week - peak >= rule.minRise ? rule.steps.find(([r]) => vsPeak >= r)?.[1] ?? null : null;
    rows.push({ key: rule.key, label: rule.label, unit: rule.unit, week: Math.round(week), done: Math.round(thisDone[k]), base: Math.round(base), peak: Math.round(peak), ratio: ratio != null ? r2(ratio) : null, vsPeak: vsPeak != null ? r2(vsPeak) : null, level });
    if (level) {
      flags.push({ level, title: `${rule.label} ${Math.round((vsPeak! - 1) * 100)}% past your biggest recent week` });
    }
  }

  const longest = Math.max(...prior.map((t) => t.LongRun));
  const longNow = thisWeek.LongRun;
  const longLevel: FlagLevel | null = longest >= LONG_RUN_MIN_BASE && longNow - longest > LONG_RUN_JUMP ? 'warn' : null;
  const longRatio = longest >= LONG_RUN_MIN_BASE ? r2(longNow / longest) : null;
  rows.push({ key: 'LongRun', label: 'Longest run', unit: 'min', week: Math.round(longNow), done: Math.round(thisDone.LongRun), base: Math.round(longest), peak: Math.round(longest), ratio: longRatio, vsPeak: longRatio, level: longLevel });
  if (longLevel) {
    flags.push({ level: longLevel, title: `Long run ${Math.round(longNow - longest)} min longer than recent` });
  }

  return { weekStart: monday, rows, flags };
}
