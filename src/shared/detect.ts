// Reads field-test results out of a recording, so you don't have to type them in.

import type { Thresholds } from './types.ts';
import { bikeLthrOf } from './zones.ts';

/** One lap/interval as intervals.icu splits a recording (pool swims: each swim between rests). */
export interface Interval {
  type?: string;
  distance?: number | null;
  moving_time?: number | null;
  elapsed_time?: number | null;
}

/**
 * CSS test from a pool swim's intervals: the fastest 400 m, then the fastest 200 m after it.
 * Null when the recording doesn't have both (e.g. the watch split a time trial at a wall).
 */
export function cssFromIntervals(ivs: Interval[]): { t400: number; t200: number } | null {
  const swims = ivs
    .map((iv, i) => ({ i, m: iv.distance ?? 0, t: iv.moving_time || iv.elapsed_time || 0 }))
    .filter((s, i) => ivs[i]!.type !== 'RECOVERY' && s.t > 0);
  const fastest = (m: number, after = -1) =>
    swims.filter((s) => Math.abs(s.m - m) < 5 && s.i > after).reduce<(typeof swims)[number] | undefined>((b, s) => (!b || s.t < b.t ? s : b), undefined);
  const t400 = fastest(400);
  const t200 = t400 && fastest(200, t400.i);
  if (!t400 || !t200 || !(t400.t > t200.t)) return null;
  return { t400: t400.t, t200: t200.t };
}

/** Which field test a planned workout is, by its name. */
export function testKindOf(name: string): 'css' | 'run-30' | 'bike-30' | null {
  if (name === 'Swim · CSS test') return 'css';
  if (name === 'Run · 30-min test') return 'run-30';
  if (name === 'Bike · 30-min test') return 'bike-30';
  return null;
}

/** A recording's samples. Watches record unevenly (every 1–5 s), so everything here is weighted by time. */
export interface Streams {
  time: number[];
  heartrate?: (number | null)[];
  distance?: (number | null)[];
  watts?: (number | null)[];
}

const TEST_SECS = 1800;
const FIRST_PART = 600;
const LAST_FIVE = 300;

/** ∫ of a sampled series from the start up to each sample (linear between samples; gaps in data count as 0). */
function cumulative(time: number[], v: (number | null)[]): number[] {
  const out = [0];
  for (let i = 1; i < time.length; i++) out.push(out[i - 1]! + ((time[i]! - time[i - 1]!) * ((v[i] ?? 0) + (v[i - 1] ?? 0))) / 2);
  return out;
}

/** Linear interpolation of a per-sample array at time t. */
function at(time: number[], v: number[], t: number): number {
  let lo = 0;
  let hi = time.length - 1;
  if (t <= time[0]!) return v[0]!;
  if (t >= time[hi]!) return v[hi]!;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (time[mid]! <= t) lo = mid;
    else hi = mid;
  }
  const f = (t - time[lo]!) / (time[hi]! - time[lo]! || 1);
  return v[lo]! + f * (v[hi]! - v[lo]!);
}

const has = (v?: (number | null)[]) => Boolean(v && v.some((x) => x != null && x > 0));

/**
 * A 30-minute test (run or bike) from the recording: the 30 minutes you went hardest (furthest on a run, highest
 * power on a ride with power, highest heart rate otherwise), or the 10 + 20 min laps if your watch made them.
 * LTHR = average heart rate of the last 20 min; the run's distance and the ride's average power over all 30.
 * `lastFive`: the last 5 minutes' power (ride) or speed (run) as a share of the 30-minute average, to spot a held-back start.
 */
export function thirtyMinTest(s: Streams, kind: 'run-30' | 'bike-30', lapStart?: number): ThirtyMinReading | null {
  const { time } = s;
  if (time.length < 2 || time.at(-1)! - time[0]! < TEST_SECS - 30) return null;
  const hr = has(s.heartrate) ? cumulative(time, s.heartrate!) : null;
  const watts = kind === 'bike-30' && has(s.watts) ? cumulative(time, s.watts!) : null;
  const dist = kind === 'run-30' && has(s.distance) ? s.distance!.map((d, i, arr) => d ?? arr.slice(0, i).reverse().find((x) => x != null) ?? 0) : null;
  const score = dist ? (t: number) => at(time, dist, t + TEST_SECS) - at(time, dist, t) : watts ? (t: number) => at(time, watts, t + TEST_SECS) - at(time, watts, t) : hr ? (t: number) => at(time, hr, t + TEST_SECS) - at(time, hr, t) : null;
  if (!score) return null;
  const last = time.at(-1)! - TEST_SECS;
  let t0 = lapStart != null && lapStart <= last ? lapStart : time[0]!;
  if (lapStart == null || lapStart > last) {
    let best = -Infinity;
    for (const t of time) {
      if (t > last) break;
      const v = score(t);
      if (v > best) [best, t0] = [v, t];
    }
  }
  const out: ThirtyMinReading = {};
  if (hr) out.avgHrLast20 = Math.round((at(time, hr, t0 + TEST_SECS) - at(time, hr, t0 + FIRST_PART)) / (TEST_SECS - FIRST_PART));
  if (dist) out.distanceKm = Math.round((at(time, dist, t0 + TEST_SECS) - at(time, dist, t0)) / 10) / 100;
  if (watts) out.avgPower30 = Math.round((at(time, watts, t0 + TEST_SECS) - at(time, watts, t0)) / TEST_SECS);
  const amount = dist ?? watts;
  if (amount) {
    const all = at(time, amount, t0 + TEST_SECS) - at(time, amount, t0);
    const end = at(time, amount, t0 + TEST_SECS) - at(time, amount, t0 + TEST_SECS - LAST_FIVE);
    if (all > 0) out.lastFive = Math.round(((end / LAST_FIVE) / (all / TEST_SECS)) * 100) / 100;
  }
  return out.avgHrLast20 != null || out.distanceKm != null || out.avgPower30 != null ? out : null;
}

export interface ThirtyMinReading {
  avgHrLast20?: number;
  distanceKm?: number;
  avgPower30?: number;
  lastFive?: number;
}

/** Where the 10 + 20 min test laps start, if the watch split the recording that way (seconds into it). */
export function testLapStart(ivs: Array<Interval & { start_time?: number | null }>): number | undefined {
  for (let i = 0; i + 1 < ivs.length; i++) {
    const a = ivs[i]!.elapsed_time ?? 0;
    const b = ivs[i + 1]!.elapsed_time ?? 0;
    if (Math.abs(a - FIRST_PART) <= 15 && Math.abs(b - (TEST_SECS - FIRST_PART)) <= 20 && ivs[i]!.start_time != null) return ivs[i]!.start_time!;
  }
  return undefined;
}

/**
 * Test workouts from the last `days` days (today included) that have no saved result yet: the ones whose
 * recording is worth reading. A result counts for a test when it's the same kind on the same day.
 */
export function testsAwaiting<S extends { uid: string; date: string; name: string }>(
  sessions: S[],
  tests: Array<{ kind: string; date: string }>,
  today: string,
  from: string,
): Array<S & { kind: 'css' | 'run-30' | 'bike-30' }> {
  return sessions.flatMap((s) => {
    const kind = testKindOf(s.name);
    if (!kind || s.date > today || s.date < from || tests.some((t) => t.kind === kind && t.date === s.date)) return [];
    return [{ ...s, kind }];
  });
}

/**
 * Why a test read from a recording doesn't look like a real test effort, or null when it does. Compared with what you
 * have now: threshold heart rate within 10% (a bike with no test yet: 88–102% of your run's, as it's usually a few
 * beats lower), FTP, run pace and CSS within 15%. Such a reading isn't saved by itself: it waits in the workout for you
 * to keep, fix or ignore. (An easy ride read as a bike test once set a threshold heart rate of 132 against a run's 185.)
 */
export function implausibleReading(kind: 'css' | 'run-30' | 'bike-30', found: Record<string, number>, th: Thresholds): string | null {
  const off = (v: number | undefined, ref: number | null, tol: number) => v != null && ref != null && Math.abs(v / ref - 1) > tol;
  if (kind === 'css') {
    const css = found.t400 != null && found.t200 != null ? (found.t400 - found.t200) / 2 : undefined;
    return off(css, th.cssSecPer100, 0.15) ? 'CSS more than 15% off your current one' : null;
  }
  const hr = found.avgHrLast20;
  if (kind === 'run-30') {
    if (off(hr, th.runLthr, 0.1)) return 'threshold heart rate more than 10% off your current one';
    return found.distanceKm && off(1800 / found.distanceKm, th.runPaceSecPerKm, 0.15) ? 'threshold pace more than 15% off your current one' : null;
  }
  if (th.bikeLthr != null ? off(hr, th.bikeLthr, 0.1) : hr != null && th.runLthr != null && (hr < th.runLthr * 0.88 || hr > th.runLthr * 1.02)) {
    return th.bikeLthr != null ? 'threshold heart rate more than 10% off your current one' : "threshold heart rate too far below your run's";
  }
  return off(found.avgPower30, th.ftp, 0.15) ? 'FTP more than 15% off your current one' : null;
}

/** A last 5 minutes this much above the 30-minute average: the start was held back (an even all-out effort ends a few % up). */
const HELD_BACK = 1.15;
/** Threshold heart rate this many beats under what's expected: the effort didn't reach threshold. */
const HR_SHORT = 10;

/**
 * What of a test read from a recording is worth saving by itself. Power and pace only show what you did, so they stand
 * on their own; threshold heart rate is only right when the effort really was at threshold. It's left out (`hrLeftOut`
 * says why) when the start was held back and the last 5 minutes were much harder, or when it's 10+ bpm under your
 * current or expected LTHR (a bike with no test yet: 7 under your run's). `keep` is null when the reading doesn't look
 * like a test at all (see implausibleReading): an easy ride with a low heart rate and no fast finish, say.
 */
export function screenReading(
  kind: 'css' | 'run-30' | 'bike-30',
  found: Record<string, number>,
  th: Thresholds,
): { keep: Record<string, number> | null; hrLeftOut?: string; doubt?: string } {
  const { lastFive, ...reading } = found;
  if (kind === 'css') {
    const doubt = implausibleReading(kind, reading, th);
    return doubt ? { keep: null, doubt } : { keep: reading };
  }
  const { avgHrLast20: hr, ...rest } = reading;
  const expected = kind === 'run-30' ? th.runLthr : (bikeLthrOf(th)?.bpm ?? null);
  const heldBack = lastFive != null && lastFive > HELD_BACK;
  const low = hr != null && expected != null && hr < expected - HR_SHORT;
  if (hr == null || (!heldBack && !low)) {
    const doubt = implausibleReading(kind, reading, th);
    return doubt ? { keep: null, doubt } : { keep: reading };
  }
  // A held-back start explains the low heart rate, so the rest is judged on its own. Otherwise a low heart rate might
  // mean it wasn't a test at all, so the whole reading has to look like one first.
  const doubt = implausibleReading(kind, heldBack ? rest : reading, th);
  if (doubt || !Object.keys(rest).length) return { keep: null, doubt: doubt ?? 'only heart rate, and it looks too low for threshold' };
  const end = kind === 'bike-30' ? 'power' : 'pace';
  const hrLeftOut = heldBack
    ? `the last 5 min were ${Math.round((lastFive! - 1) * 100)}% above your 30-min average ${end}, so your heart rate (${hr}) hadn't reached threshold`
    : `heart rate ${hr} is ${expected! - hr} bpm under your ${kind === 'bike-30' && !th.bikeLthr ? 'expected' : 'current'} threshold of ${expected}`;
  return { keep: rest, hrLeftOut };
}
