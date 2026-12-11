// Thresholds and training zones.
//
// Zones are Joe Friel's, as published by TrainingPeaks ("Joe Friel's Quick Guide to Setting Zones"):
// heart rate as % of LTHR (separate run and bike tables), bike power as % of FTP (Coggan levels),
// run pace as % of functional threshold pace. Swim zones are offsets from CSS (Swim Smooth convention),
// since Friel's guide gives swim targets as threshold pace ± seconds per 100 m.

import type { AthleteSettings, TestResult, Thresholds } from './types.ts';

/** "7:45" or "1:02:03" or "465" → seconds. Returns NaN when unparseable. */
export function parseDuration(text: string): number {
  const parts = text.trim().split(':');
  if (parts.length === 0 || parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return NaN;
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
}

/** 112 → "1:52" */
export function formatPace(secs: number): string {
  const s = Math.round(secs);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Critical swim speed: CSS per 100 m = (T400 − T200) / 2, i.e. 200 m ÷ (T400 − T200) as a speed. */
export function cssFromTimes(t400: number, t200: number): number {
  if (!(t400 > t200 && t200 > 0)) throw new Error('400 m time must be longer than 200 m time');
  return (t400 - t200) / 2;
}

/** Coggan 20-minute test: FTP = 95% of average power. */
export function ftpFromTwentyMin(avgPower20: number): number {
  return Math.round(avgPower20 * 0.95);
}

/** Friel 30-minute run test: threshold pace = average pace over the full 30 minutes. */
export function runPaceFromThirtyMin(distanceKm: number): number {
  if (!(distanceKm > 0)) throw new Error('Distance must be positive');
  return 1800 / distanceKm;
}

function byDate(tests: TestResult[]): TestResult[] {
  return [...tests].sort((a, b) => a.date.localeCompare(b.date));
}

function latestValue(tests: TestResult[], pick: (t: TestResult) => number | null | undefined): number | null {
  for (const t of byDate(tests).reverse()) {
    const v = pick(t);
    if (v != null && Number.isFinite(v)) return v;
  }
  return null;
}

/** The value a test contributes to each threshold, or undefined if it doesn't measure it. */
export const testMeasures = {
  css: (t: TestResult) => (t.kind === 'css' ? cssFromTimes(t.t400, t.t200) : undefined),
  ftp: (t: TestResult) => (t.kind === 'ftp-20' ? ftpFromTwentyMin(t.avgPower20) : t.kind === 'bike-30' && t.avgPower30 ? Math.round(t.avgPower30) : undefined),
  bikeLthr: (t: TestResult) => (t.kind === 'bike-30' ? t.avgHrLast20 : undefined),
  runLthr: (t: TestResult) => (t.kind === 'run-30' ? t.avgHrLast20 : undefined),
  runPace: (t: TestResult) => (t.kind === 'run-30' && t.distanceKm ? runPaceFromThirtyMin(t.distanceKm) : undefined),
};

export function currentThresholds(tests: TestResult[], settings: AthleteSettings): Thresholds {
  return {
    cssSecPer100: latestValue(tests, testMeasures.css),
    ftp: latestValue(tests, testMeasures.ftp),
    bikeLthr: latestValue(tests, testMeasures.bikeLthr),
    runLthr: latestValue(tests, testMeasures.runLthr),
    runPaceSecPerKm: latestValue(tests, testMeasures.runPace),
    bikeTarget: settings.bikeTarget,
  };
}

// ---------- zone definitions (fractions of threshold; null = open-ended) ----------

export interface ZoneDef {
  zone: string;
  name: string;
  lo: number | null;
  hi: number | null;
}

export const RUN_HR_ZONES: ZoneDef[] = [
  { zone: 'Z1', name: 'Recovery', lo: null, hi: 0.85 },
  { zone: 'Z2', name: 'Aerobic', lo: 0.85, hi: 0.89 },
  { zone: 'Z3', name: 'Tempo', lo: 0.9, hi: 0.94 },
  { zone: 'Z4', name: 'Sub-threshold', lo: 0.95, hi: 0.99 },
  { zone: 'Z5a', name: 'Super-threshold', lo: 1.0, hi: 1.02 },
  { zone: 'Z5b', name: 'Aerobic capacity', lo: 1.03, hi: 1.06 },
  { zone: 'Z5c', name: 'Anaerobic capacity', lo: 1.06, hi: null },
];

export const BIKE_HR_ZONES: ZoneDef[] = [
  { zone: 'Z1', name: 'Recovery', lo: null, hi: 0.81 },
  { zone: 'Z2', name: 'Aerobic', lo: 0.81, hi: 0.89 },
  { zone: 'Z3', name: 'Tempo', lo: 0.9, hi: 0.93 },
  { zone: 'Z4', name: 'Sub-threshold', lo: 0.94, hi: 0.99 },
  { zone: 'Z5a', name: 'Super-threshold', lo: 1.0, hi: 1.02 },
  { zone: 'Z5b', name: 'Aerobic capacity', lo: 1.03, hi: 1.06 },
  { zone: 'Z5c', name: 'Anaerobic capacity', lo: 1.06, hi: null },
];

export const BIKE_POWER_ZONES: ZoneDef[] = [
  { zone: 'Z1', name: 'Active recovery', lo: null, hi: 0.55 },
  { zone: 'Z2', name: 'Endurance', lo: 0.55, hi: 0.74 },
  { zone: 'Z3', name: 'Tempo', lo: 0.75, hi: 0.89 },
  { zone: 'Z4', name: 'Lactate threshold', lo: 0.9, hi: 1.04 },
  { zone: 'Z5', name: 'VO2 max', lo: 1.05, hi: 1.2 },
  { zone: 'Z6', name: 'Anaerobic capacity', lo: 1.2, hi: null },
];

/** Run pace zones as % of threshold pace *time* per km (higher % = slower). */
export const RUN_PACE_ZONES: ZoneDef[] = [
  { zone: 'Z1', name: 'Recovery', lo: 1.29, hi: null },
  { zone: 'Z2', name: 'Aerobic', lo: 1.14, hi: 1.29 },
  { zone: 'Z3', name: 'Tempo', lo: 1.06, hi: 1.13 },
  { zone: 'Z4', name: 'Sub-threshold', lo: 0.99, hi: 1.05 },
  { zone: 'Z5a', name: 'Super-threshold', lo: 0.97, hi: 1.0 },
  { zone: 'Z5b', name: 'Aerobic capacity', lo: 0.9, hi: 0.96 },
  { zone: 'Z5c', name: 'Anaerobic capacity', lo: null, hi: 0.9 },
];

/** Swim zones as seconds per 100 m slower (+) or faster (−) than CSS. */
export const SWIM_CSS_ZONES: Array<{ zone: string; name: string; lo: number | null; hi: number | null }> = [
  { zone: 'Z1', name: 'Recovery', lo: 10, hi: null },
  { zone: 'Z2', name: 'Endurance', lo: 6, hi: 10 },
  { zone: 'Z3', name: 'Tempo', lo: 3, hi: 5 },
  { zone: 'Z4', name: 'Threshold (CSS)', lo: -1, hi: 2 },
  { zone: 'Z5', name: 'VO2 max', lo: null, hi: -2 },
];

export interface ZoneRow {
  zone: string;
  name: string;
  range: string;
  value: string;
}

const pctRange = (z: ZoneDef) =>
  z.lo == null ? `< ${Math.round(z.hi! * 100)}%` : z.hi == null ? `> ${Math.round(z.lo * 100)}%` : `${Math.round(z.lo * 100)}–${Math.round(z.hi * 100)}%`;

function absRange(z: ZoneDef, base: number | null, unit: string, fmt: (v: number) => string = (v) => String(Math.round(v))): string {
  if (base == null) return '—';
  if (z.lo == null) return `< ${fmt(base * z.hi!)} ${unit}`;
  if (z.hi == null) return `> ${fmt(base * z.lo)} ${unit}`;
  return `${fmt(base * z.lo)}–${fmt(base * z.hi)} ${unit}`;
}

export interface ZoneTables {
  runHr: ZoneRow[];
  runPace: ZoneRow[];
  bikeHr: ZoneRow[];
  bikePower: ZoneRow[];
  swim: ZoneRow[];
}

/**
 * Bike threshold heart rate: from your bike test, or until you've done one, estimated from your run's. It's usually
 * 5–10 beats lower (Friel), so run LTHR − 7.
 */
export function bikeLthrOf(th: Pick<Thresholds, 'bikeLthr' | 'runLthr'>): { bpm: number; estimated: boolean } | null {
  if (th.bikeLthr) return { bpm: th.bikeLthr, estimated: false };
  return th.runLthr ? { bpm: th.runLthr - 7, estimated: true } : null;
}

export function zoneTables(th: Thresholds): ZoneTables {
  const table = (zones: ZoneDef[], base: number | null, unit: string, fmt?: (v: number) => string) =>
    zones.map((z) => ({ zone: z.zone, name: z.name, range: pctRange(z), value: absRange(z, base, unit, fmt) }));
  const css = th.cssSecPer100;
  const swim = SWIM_CSS_ZONES.map((z) => {
    const off = (v: number) => (v >= 0 ? `+${v}` : `${v}`);
    const range = z.lo == null ? `faster than CSS ${off(z.hi!)} s` : z.hi == null ? `slower than CSS ${off(z.lo)} s` : `CSS ${off(z.lo)} to ${off(z.hi)} s`;
    const value = css == null ? '—' : z.lo == null ? `faster than ${formatPace(css + z.hi!)} /100m` : z.hi == null ? `slower than ${formatPace(css + z.lo)} /100m` : `${formatPace(css + z.lo)}–${formatPace(css + z.hi)} /100m`;
    return { zone: z.zone, name: z.name, range, value };
  });
  return {
    runHr: table(RUN_HR_ZONES, th.runLthr, 'bpm'),
    runPace: table(RUN_PACE_ZONES, th.runPaceSecPerKm, '/km', formatPace),
    bikeHr: table(BIKE_HR_ZONES, bikeLthrOf(th)?.bpm ?? null, 'bpm'),
    bikePower: table(BIKE_POWER_ZONES, th.ftp, 'W'),
    swim,
  };
}
