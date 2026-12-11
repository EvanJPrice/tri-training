// Planned-vs-completed matching and TrainingPeaks-style compliance colours:
//   green  = completed within 80–120% of the plan
//   yellow = 50–79% or 121–150%
//   orange = under 50% or over 150%
//   red    = planned, date has passed, nothing completed
//   grey   = completed with nothing planned
// "Of the plan" is judged on time and on distance, whichever is further off. Swims go by their planned distance
// alone (the watch pauses between lengths, so moving time leaves out the rests the plan counts);
// runs (and outdoor rides) are planned by time, so their distance is estimated from your recent pace.
// An indoor ride, or a workout with no distance recorded, is judged on time alone.
// A workout you marked done counts as done in full (green, and the plan's time, distance and load where the
// recording has less), while the recording itself stays as it is.

import type { ActivitySummary, PlannedSession, Sport } from './types.ts';

export type Compliance = 'green' | 'yellow' | 'orange' | 'red' | 'grey' | 'planned';

export function sportOf(activityType: string): Sport | null {
  const t = activityType.toLowerCase();
  if (t.includes('swim')) return 'Swim';
  if (t.includes('ride') || t.includes('cycl') || t.includes('bike')) return 'Ride';
  if (t.includes('run')) return 'Run';
  if (t.includes('weight') || t.includes('strength')) return 'WeightTraining';
  return null;
}

export function complianceOf(plannedSecs: number, completedSecs: number): Exclude<Compliance, 'red' | 'grey' | 'planned'> {
  return complianceOfRatio(completedSecs / plannedSecs);
}

export function complianceOfRatio(r: number): Exclude<Compliance, 'red' | 'grey' | 'planned'> {
  if (r >= 0.8 && r <= 1.2) return 'green';
  if (r >= 0.5 && r <= 1.5) return 'yellow';
  return 'orange';
}

/** Your usual speed (m/s) from recent workouts: runs, and outdoor rides (indoor ride distance means little). */
export type Speeds = { Run?: number; Ride?: number };

/** Usual speeds from recent activities: needs at least 2 of a kind with distance, 30+ minutes in all. */
export function typicalSpeeds(acts: ActivitySummary[]): Speeds {
  const out: Speeds = {};
  for (const [sport, ok] of [['Run', (t: string) => sportOf(t) === 'Run'], ['Ride', (t: string) => t === 'Ride']] as const) {
    const list = acts.filter((a) => ok(a.type) && (a.distance ?? 0) > 0 && (a.moving_time ?? 0) > 0);
    const secs = list.reduce((n, a) => n + a.moving_time!, 0);
    if (list.length >= 2 && secs >= 1800) out[sport] = list.reduce((n, a) => n + a.distance!, 0) / secs;
  }
  return out;
}

export interface Measure {
  key: 'time' | 'distance' | 'load';
  /** Seconds, metres or TSS. */
  planned: number;
  done: number;
  /** done / planned. */
  ratio: number;
  /** Planned distance estimated from your usual pace (the plan sets time, not distance). */
  estimated?: boolean;
}

/** How far a done / planned ratio is from the plan: |log ratio|, so 50% and 200% count as equally far. */
const offBy = (ratio: number) => (Number.isNaN(ratio) ? Infinity : Math.abs(Math.log(Math.max(ratio, 0.001))));

export interface Coverage {
  measures: Measure[];
  /** The measure the colour comes from: time or distance, whichever is further from the plan. */
  basis: 'time' | 'distance';
  ratio: number;
}

/** The distance a planned workout stands for, and whether it's an estimate. */
export function plannedDistance(p: PlannedSession, activityType: string | undefined, speeds: Speeds): { m: number; estimated: boolean } | null {
  if (p.distanceM) return { m: p.distanceM, estimated: false };
  if (p.sport === 'Run' && speeds.Run) return { m: p.movingTimeSec * speeds.Run, estimated: true };
  if (p.sport === 'Ride' && activityType === 'Ride' && speeds.Ride) return { m: p.movingTimeSec * speeds.Ride, estimated: true };
  return null;
}

/** How much of the planned workout you did: time, distance and load. */
export function coverageOf(p: PlannedSession, a: ActivitySummary, speeds: Speeds = {}): Coverage {
  const measures: Measure[] = [];
  const time: Measure = { key: 'time', planned: p.movingTimeSec, done: a.moving_time ?? 0, ratio: (a.moving_time ?? 0) / p.movingTimeSec };
  measures.push(time);
  const dist = (a.distance ?? 0) > 0 ? plannedDistance(p, a.type, speeds) : null;
  if (dist) measures.push({ key: 'distance', planned: dist.m, done: a.distance!, ratio: a.distance! / dist.m, ...(dist.estimated ? { estimated: true } : {}) });
  if (p.tss && a.icu_training_load != null) measures.push({ key: 'load', planned: p.tss, done: a.icu_training_load, ratio: a.icu_training_load / p.tss });
  const off = (m: Measure) => offBy(m.ratio);
  // A pool swim's moving time leaves out the rests the plan counts, so a swim with a set distance goes by distance.
  const swimByDistance = p.sport === 'Swim' && dist && !dist.estimated;
  const basis = swimByDistance ? measures[1]! : measures.filter((m) => m.key !== 'load').reduce((w, m) => (off(m) > off(w) ? m : w), time);
  return { measures, basis: basis.key as 'time' | 'distance', ratio: basis.ratio };
}

export interface DayItem {
  planned?: PlannedSession;
  activity?: ActivitySummary;
  compliance: Compliance;
  /** Planned and completed: how much of the plan you did (by the recording, even when marked done). */
  coverage?: Coverage;
  /** You marked it done: it counts in full, whatever the recording says. */
  markedDone?: boolean;
  /** Short unplanned runs or rides that got you to this workout (the gym, run club): in the week's total hours and load, not in that sport's row or the colour. */
  extras?: ActivitySummary[];
}

/** What a marked-done workout adds on top of its recording, so it counts as the full planned workout. */
export function markedTopUp(it: DayItem): SportTotals {
  if (!it.markedDone || !it.planned) return zero();
  const a = it.activity;
  const p = it.planned;
  return {
    hours: Math.max(0, p.movingTimeSec - (a?.moving_time ?? 0)) / 3600,
    tss: Math.max(0, (p.tss ?? 0) - (a?.icu_training_load ?? 0)),
    km: Math.max(0, (p.distanceM ?? 0) - (a?.distance ?? 0)) / 1000,
  };
}

/** A recording started this soon after the last one ended is the same workout restarted (the watch was stopped, a sensor dropped out…). */
export const SPLIT_GAP_SECS = 30 * 60;

const startSecs = (a: ActivitySummary) => Date.parse(`${a.start_date_local.slice(0, 19)}Z`) / 1000;
const endSecs = (a: ActivitySummary) => startSecs(a) + (a.elapsed_time ?? a.moving_time ?? 0);

/** One workout recorded in parts, as a single recording: the parts' totals, the first part's id and name. */
export function joinParts(parts: ActivitySummary[]): ActivitySummary {
  if (parts.length === 1) return parts[0]!;
  const sum = (k: 'moving_time' | 'distance' | 'icu_training_load') => (parts.some((p) => p[k] != null) ? parts.reduce((s, p) => s + (p[k] ?? 0), 0) : null);
  const zones = parts.flatMap((p) => (p.icu_hr_zone_times ? [p.icu_hr_zone_times] : []));
  return {
    ...parts[0]!,
    moving_time: sum('moving_time'),
    distance: sum('distance'),
    icu_training_load: sum('icu_training_load'),
    elapsed_time: endSecs(parts.at(-1)!) - startSecs(parts[0]!),
    icu_hr_zone_times: zones.length ? zones.reduce((t, z) => t.map((v, i) => v + (z[i] ?? 0)), new Array<number>(Math.max(...zones.map((z) => z.length))).fill(0)) : null,
    parts,
  };
}

/** Same-sport recordings, each started within SPLIT_GAP_SECS of the last one ending: one outing recorded in parts. */
function outings(acts: ActivitySummary[]): ActivitySummary[][] {
  const out: ActivitySummary[][] = [];
  for (const a of acts) {
    const last = out.at(-1)?.at(-1);
    if (last && startSecs(a) >= endSecs(last) - 60 && startSecs(a) - endSecs(last) <= SPLIT_GAP_SECS) out.at(-1)!.push(a);
    else out.push([a]);
  }
  return out;
}

/**
 * Pairs each day's completed activities with that day's planned sessions of the same sport. Each planned session takes
 * the recording closest to it in time and distance, or a run of back-to-back recordings (same sport, each started
 * within SPLIT_GAP_SECS of the last one ending) when together they're closer: a workout restarted partway counts as
 * one in parts, while the jog to run club stays an extra run beside the run club 5 km. With more sessions of a sport
 * planned than outings recorded, each recording counts on its own. Recordings left over show as extra workouts
 * (back-to-back ones as one in parts).
 */
export function matchDay(date: string, today: string, planned: PlannedSession[], activities: ActivitySummary[], speeds: Speeds = {}, marked: ReadonlySet<string> = new Set()): DayItem[] {
  const items: DayItem[] = [];
  const sorted = [...activities].sort((a, b) => a.start_date_local.localeCompare(b.start_date_local));
  const paired = new Map<PlannedSession, ActivitySummary[]>();
  const unused: ActivitySummary[][] = sorted.filter((a) => !sportOf(a.type)).map((a) => [a]);
  for (const sport of new Set(sorted.flatMap((a) => sportOf(a.type) ?? []))) {
    const recs = sorted.filter((a) => sportOf(a.type) === sport);
    const plans = planned.filter((p) => p.sport === sport);
    const grouped = outings(recs);
    // Every recording alone, and every run of back-to-back recordings within an outing.
    const units = grouped.length >= plans.length ? grouped.flatMap((o) => o.flatMap((_, i) => o.slice(i).map((_, j) => o.slice(i, i + j + 1)))) : recs.map((a) => [a]);
    // Closest pairs first, each recording used once.
    const pairs = plans.flatMap((p) => units.map((u) => ({ p, u, off: offBy(coverageOf(p, joinParts(u), speeds).ratio) })));
    pairs.sort((x, y) => x.off - y.off);
    const used = new Set<ActivitySummary>();
    for (const { p, u } of pairs) {
      if (paired.has(p) || u.some((a) => used.has(a))) continue;
      paired.set(p, u);
      u.forEach((a) => used.add(a));
    }
    unused.push(...outings(recs.filter((a) => !used.has(a))));
  }
  for (const p of planned) {
    const parts = paired.get(p);
    if (parts) {
      const a = joinParts(parts);
      const coverage = coverageOf(p, a, speeds);
      if (marked.has(p.uid)) items.push({ planned: p, activity: a, compliance: 'green', coverage, markedDone: true });
      else items.push({ planned: p, activity: a, compliance: complianceOfRatio(coverage.ratio), coverage });
    } else if (marked.has(p.uid) && date <= today) {
      items.push({ planned: p, compliance: 'green', markedDone: true });
    } else {
      items.push({ planned: p, compliance: date < today ? 'red' : 'planned' });
    }
  }
  for (const u of unused.sort((a, b) => a[0]!.start_date_local.localeCompare(b[0]!.start_date_local))) items.push({ activity: joinParts(u), compliance: 'grey' });
  return attachExtras(items);
}

/** An unplanned run or ride this short is getting somewhere (the gym, run club), not a workout of its own, unless it was a plan workout or indoors. */
export const EXTRA_MAX_SECS = 20 * 60;

/** A strength recording this short, beside another strength session that day, is a stray (the watch started by mistake). */
export const STRAY_STRENGTH_SECS = 5 * 60;

const isStrength = (it: DayItem) => it.planned?.sport === 'WeightTraining' || (it.activity != null && sportOf(it.activity.type) === 'WeightTraining');
/** Done from one of the plan's workouts on the watch (it keeps the workout's name), or indoors: a workout, never a trip somewhere. */
const deliberate = (a: ActivitySummary) => /^(Run|Bike|Swim|Brick|Strength) · /.test(a.name ?? '') || /^virtual/i.test(a.type);
const isExtra = (it: DayItem) =>
  it.compliance === 'grey' &&
  !!it.activity &&
  !deliberate(it.activity) &&
  ((['Run', 'Ride'].includes(sportOf(it.activity.type) ?? '') && (it.activity.moving_time ?? 0) <= EXTRA_MAX_SECS) || (isStrength(it) && (it.activity.moving_time ?? 0) <= STRAY_STRENGTH_SECS));

/**
 * Short unplanned runs and rides go with another workout that day: one of the same sport they lead into or follow
 * (within SPLIT_GAP_SECS), or else the day's strength session, planned or done (the run to the gym, often before the
 * session is logged). With neither, they stay workouts of their own; a run straight off the bike is a brick.
 * A stray few minutes of strength goes with the day's strength session too, or stays on its own without one.
 */
function attachExtras(items: DayItem[]): DayItem[] {
  const hosts = items.filter((it) => !isExtra(it));
  const gap = (x: ActivitySummary, h: ActivitySummary) => Math.max(startSecs(h) - endSecs(x), startSecs(x) - endSecs(h));
  const out = new Set(items);
  for (const it of items.filter(isExtra)) {
    const x = it.activity!;
    const near = hosts
      .filter((h) => h.activity && sportOf(h.activity.type) === sportOf(x.type) && gap(x, h.activity) <= SPLIT_GAP_SECS)
      // Closest first; a hand log's time can be a guess and overlap, so overlapping counts as far by the overlap.
      .sort((a, b) => Math.abs(gap(x, a.activity!)) - Math.abs(gap(x, b.activity!)))[0];
    const host = near ?? hosts.find(isStrength);
    if (!host) continue;
    (host.extras ??= []).push(x);
    out.delete(it);
  }
  return [...out];
}

export interface SportTotals {
  hours: number;
  tss: number;
  km: number;
}

export interface WeekSummary {
  planned: Record<Sport | 'total', SportTotals>;
  completed: Record<Sport | 'total', SportTotals>;
  /** Share of planned sessions (to date) completed green or yellow. */
  compliancePct: number | null;
  counts: Record<Compliance, number>;
}

const zero = (): SportTotals => ({ hours: 0, tss: 0, km: 0 });
const blank = () => ({ Swim: zero(), Ride: zero(), Run: zero(), WeightTraining: zero(), total: zero() });

export function summarizeWeek(items: DayItem[]): WeekSummary {
  const planned = blank();
  const completed = blank();
  const counts: Record<Compliance, number> = { green: 0, yellow: 0, orange: 0, red: 0, grey: 0, planned: 0 };
  for (const it of items) {
    counts[it.compliance]++;
    if (it.planned) {
      for (const k of [it.planned.sport, 'total'] as const) {
        planned[k].hours += it.planned.movingTimeSec / 3600;
        planned[k].tss += it.planned.tss ?? 0;
        planned[k].km += (it.planned.distanceM ?? 0) / 1000;
      }
    }
    // A trip to the gym or run club is time on your feet, not a run: the week's total, never the sport's row.
    for (const [a, trip] of [...(it.activity ? [[it.activity, false] as const] : []), ...(it.extras ?? []).map((x) => [x, true] as const)]) {
      const s = trip ? null : sportOf(a.type);
      for (const k of s ? ([s, 'total'] as const) : (['total'] as const)) {
        completed[k].hours += (a.moving_time ?? 0) / 3600;
        completed[k].tss += a.icu_training_load ?? 0;
        completed[k].km += (a.distance ?? 0) / 1000;
      }
    }
    if (it.markedDone && it.planned) {
      const up = markedTopUp(it);
      for (const k of [it.planned.sport, 'total'] as const) {
        completed[k].hours += up.hours;
        completed[k].tss += up.tss;
        completed[k].km += up.km;
      }
    }
  }
  const due = counts.green + counts.yellow + counts.orange + counts.red;
  const round = (t: SportTotals) => ({ hours: Math.round(t.hours * 10) / 10, tss: Math.round(t.tss), km: Math.round(t.km * 10) / 10 });
  const map = (r: ReturnType<typeof blank>) =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [k, round(v)])) as Record<Sport | 'total', SportTotals>;
  return { planned: map(planned), completed: map(completed), compliancePct: due ? Math.round(((counts.green + counts.yellow) / due) * 100) : null, counts };
}
