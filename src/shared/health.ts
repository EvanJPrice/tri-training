// Lab and clinic tests: VO2 max (with ventilatory thresholds), DEXA scans, and panels like blood work.
// You type in the numbers from the report. They're kept in the dashboard (never sent to intervals.icu or a share
// link) and checked against your training: VT1 against your Z2, VT2 against your field-test LTHR, lean mass for
// resting burn, and blood markers against the lab's range and what endurance athletes aim for.

import { addDays, daysBetween, formatShortDate } from './dates.ts';
import type { Flag, FlagLevel } from './fatigue.ts';
import type { Thresholds } from './types.ts';
import { bikeLthrOf, BIKE_HR_ZONES, RUN_HR_ZONES } from './zones.ts';
import { readMarker } from './markers.ts';

/** One result on a panel, with the lab's reference range when the report gives one. */
export interface Marker {
  name: string;
  value: number;
  unit: string;
  low?: number;
  high?: number;
}

interface Base {
  id: string;
  date: string;
  /** Clinic or lab. */
  where?: string;
  notes?: string;
}

/**
 * - vo2max: a lab test on a treadmill (run) or bike, ml/kg/min. VT1 (aerobic threshold) and VT2 (respiratory
 *   compensation point, close to lactate threshold) as heart rate, and as pace (s/km) or power (W) when the report has them.
 * - dexa: a body composition scan. Lean mass is lean soft tissue (bone is separate). Bone Z-score is against your age.
 * - panel: blood work or any other lab panel, as named markers.
 */
export type HealthTest = Base &
  (
    | { kind: 'vo2max'; sport: 'run' | 'bike'; vo2max: number; weightKg?: number; maxHr?: number; vt1Hr?: number; vt2Hr?: number; vt1Pace?: number; vt2Pace?: number; vt1Power?: number; vt2Power?: number }
    | { kind: 'dexa'; weightKg: number; bodyFatPct: number; leanKg: number; fatKg?: number; boneKg?: number; visceralFatG?: number; boneZ?: number }
    | { kind: 'panel'; name: string; markers: Marker[] }
  );

export type HealthKind = HealthTest['kind'];
type Distribute<T> = T extends unknown ? Omit<T, 'id'> : never;
export type NewHealthTest = Distribute<HealthTest>;

export const HEALTH_KIND_LABEL: Record<HealthKind, string> = { vo2max: 'VO2 max', dexa: 'DEXA scan', panel: 'Blood work or other panel' };

const r1 = (x: number) => Math.round(x * 10) / 10;
const num = (v: unknown, lo: number, hi: number): number | undefined | null => {
  if (v == null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};
const text = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

/** Checks a test from the form. Returns what to save, or what's wrong with it. */
export function parseHealthTest(body: unknown, today: string): NewHealthTest | string {
  const b = (body ?? {}) as Record<string, unknown>;
  const date = b.date;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < '2000-01-01' || date > today) return 'Pick the date of the test, up to today.';
  const base = { date, where: text(b.where), notes: text(b.notes, 1000) };
  const fields = <K extends string>(spec: Record<K, [number, number, string]>) => {
    const out: Partial<Record<K, number>> = {};
    for (const [k, [lo, hi, label]] of Object.entries(spec) as Array<[K, [number, number, string]]>) {
      const n = num(b[k], lo, hi);
      if (n === null) return `${label} looks wrong.`;
      if (n !== undefined) out[k] = n;
    }
    return out;
  };

  if (b.kind === 'vo2max') {
    const f = fields({
      vo2max: [15, 100, 'VO2 max'], weightKg: [25, 300, 'Weight'], maxHr: [100, 240, 'Max HR'], vt1Hr: [60, 230, 'VT1 heart rate'], vt2Hr: [60, 235, 'VT2 heart rate'],
      vt1Pace: [120, 900, 'VT1 pace'], vt2Pace: [120, 900, 'VT2 pace'], vt1Power: [30, 800, 'VT1 power'], vt2Power: [30, 900, 'VT2 power'],
    });
    if (typeof f === 'string') return f;
    if (f.vo2max == null) return 'Enter your VO2 max (ml/kg/min).';
    if (f.vt1Hr && f.vt2Hr && f.vt1Hr >= f.vt2Hr) return 'VT1 should be a lower heart rate than VT2.';
    const sport = b.sport === 'bike' ? 'bike' : 'run';
    return { ...base, kind: 'vo2max', sport, ...f, vo2max: f.vo2max } as NewHealthTest;
  }
  if (b.kind === 'dexa') {
    const f = fields({ weightKg: [25, 300, 'Weight'], bodyFatPct: [2, 70, 'Body fat'], leanKg: [15, 150, 'Lean mass'], fatKg: [1, 200, 'Fat mass'], boneKg: [0.5, 10, 'Bone mass'], visceralFatG: [0, 5000, 'Visceral fat'], boneZ: [-6, 6, 'Bone Z-score'] });
    if (typeof f === 'string') return f;
    if (f.weightKg == null || f.bodyFatPct == null || f.leanKg == null) return 'Enter at least total mass, body fat % and lean mass from the report.';
    return { ...base, kind: 'dexa', ...f } as NewHealthTest;
  }
  if (b.kind === 'panel') {
    const name = text(b.name, 80) ?? 'Blood work';
    const rows = Array.isArray(b.markers) ? b.markers : [];
    const markers: Marker[] = [];
    for (const m of rows as Array<Record<string, unknown>>) {
      const mName = text(m?.name, 80);
      if (!mName && (m?.value == null || m.value === '')) continue;
      const value = num(m?.value, -1e6, 1e6);
      if (!mName || value == null) return `Each marker needs a name and a number${mName ? ` (${mName})` : ''}.`;
      const low = num(m.low, -1e6, 1e6);
      const high = num(m.high, -1e6, 1e6);
      if (low === null || high === null) return `The range for ${mName} looks wrong.`;
      markers.push({ name: mName, value, unit: text(m.unit, 20) ?? '', ...(low != null && { low }), ...(high != null && { high }) });
    }
    if (!markers.length) return 'Add at least one marker.';
    return { ...base, kind: 'panel', name, markers };
  }
  return 'Pick a kind of test.';
}

// ---------- VO2 max ----------

export type Vo2Test = Extract<HealthTest, { kind: 'vo2max' }>;
export type DexaTest = Extract<HealthTest, { kind: 'dexa' }>;
export type PanelTest = Extract<HealthTest, { kind: 'panel' }>;

export interface Note {
  level: FlagLevel | 'good';
  /** The takeaway in a few words. */
  title: string;
}

const zoneBounds = (sport: 'run' | 'bike', lthr: number) => {
  const z2 = (sport === 'run' ? RUN_HR_ZONES : BIKE_HR_ZONES).find((z) => z.zone === 'Z2')!;
  return { lo: Math.round(lthr * z2.lo!), hi: Math.round(lthr * z2.hi!) };
};

/** The field-test threshold HR for that sport (bike: estimated from the run until your bike test). */
const lthrFor = (sport: 'run' | 'bike', th: Pick<Thresholds, 'runLthr' | 'bikeLthr'>) => (sport === 'run' ? th.runLthr : (bikeLthrOf(th)?.bpm ?? null));

/** What a VO2 max test says about your training: VT1 against your Z2, VT2 against your field LTHR, and VO2 max at today's weight. */
export function vo2Notes(t: Vo2Test, th: Pick<Thresholds, 'runLthr' | 'bikeLthr'>, weightNowKg?: number | null): Note[] {
  const notes: Note[] = [];
  const field = lthrFor(t.sport, th);
  // Before your first field test, VT2 stands in for threshold HR.
  const lthr = field ?? t.vt2Hr ?? null;
  const sportName = t.sport === 'run' ? 'run' : 'bike';
  if (t.vt1Hr && lthr) {
    const z2 = zoneBounds(t.sport, lthr);
    if (t.vt1Hr < z2.lo - 1) notes.push({ level: 'warn', title: `VT1 ${t.vt1Hr} bpm is under your ${sportName} Z2 (${z2.lo}–${z2.hi})` });
    else if (t.vt1Hr <= z2.hi + 1) notes.push({ level: 'good', title: `VT1 ${t.vt1Hr} bpm is inside your ${sportName} Z2 (${z2.lo}–${z2.hi})` });
    else notes.push({ level: 'good', title: `VT1 ${t.vt1Hr} bpm is above your ${sportName} Z2 (${z2.lo}–${z2.hi})` });
  }
  if (t.vt2Hr && !field) {
    notes.push({ level: 'info', title: `VT2 (${t.vt2Hr} bpm) stands in for threshold HR` });
  } else if (t.vt2Hr && field) {
    const gap = t.vt2Hr - field;
    notes.push(
      Math.abs(gap) <= 3
        ? { level: 'good', title: `VT2 agrees with your ${sportName} zones` }
        : { level: 'info', title: `VT2 is ${Math.abs(gap)} bpm ${gap > 0 ? 'above' : 'below'} your ${sportName} LTHR` },
    );
  }
  if (t.weightKg) {
    if (weightNowKg && Math.abs(weightNowKg - t.weightKg) >= 0.5) {
      notes.push({ level: 'info', title: `About ${r1((t.vo2max * t.weightKg) / weightNowKg)} ml/kg/min at today's weight` });
    } else notes.push({ level: 'info', title: `Absolute VO2 max ${r1((t.vo2max * t.weightKg) / 1000)} L/min` });
  }
  return notes;
}

// ---------- DEXA ----------

const fatOf = (t: DexaTest) => t.fatKg ?? (t.weightKg * t.bodyFatPct) / 100;
/** Fat-free mass (lean + bone), kg. */
export const fatFreeKg = (t: DexaTest) => t.weightKg - fatOf(t);
/** Body fat % at a newer weight, if your lean mass hasn't changed. */
export const bodyFatAt = (t: DexaTest, kg: number) => ((kg - fatFreeKg(t)) / kg) * 100;
/** Resting burn from fat-free mass (Katch–McArdle): 370 + 21.6 × FFM, kcal a day. */
export const restingKcal = (t: DexaTest) => Math.round((370 + 21.6 * fatFreeKg(t)) / 10) * 10;

/** What a scan says: change since the scan before, body fat at today's weight, and bone density. */
export function dexaNotes(t: DexaTest, before: DexaTest | undefined, weightNow?: { date: string; kg: number } | null): Note[] {
  const notes: Note[] = [];
  if (before) {
    const dLean = t.leanKg - before.leanKg;
    const dFat = fatOf(t) - fatOf(before);
    const level: Note['level'] = dLean >= -0.3 && dFat <= 0.3 ? 'good' : dLean < -0.5 ? 'warn' : 'info';
    const what = `${dLean > 0.3 ? 'lean mass up' : dLean >= -0.3 ? 'lean mass held' : 'lean mass down'}, ${dFat > 0.3 ? 'fat up' : dFat < -0.3 ? 'fat down' : 'fat steady'}`;
    notes.push({ level, title: `Since ${formatShortDate(before.date)}: ${what}` });
  }
  if (weightNow && weightNow.date > t.date && Math.abs(weightNow.kg - t.weightKg) >= 0.5) {
    notes.push({ level: 'info', title: `About ${r1(bodyFatAt(t, weightNow.kg))}% body fat at today's weight` });
  }
  if (t.boneZ != null && t.boneZ <= -1) {
    notes.push({ level: 'warn', title: `Bone density ${t.boneZ <= -2 ? 'below range' : 'low'} for your age` });
  }
  return notes;
}

// ---------- panels ----------

const norm = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** What a marker's result means: the verdict in a few words ("below the lab's range"). */
export interface MarkerNote {
  level: FlagLevel;
  title: string;
}

export interface MarkerHistory {
  name: string;
  unit: string;
  low?: number;
  high?: number;
  /** Oldest first. */
  points: Array<{ date: string; value: number }>;
}

/** Every marker across your panels, by name, oldest result first. */
export function markerHistory(tests: HealthTest[]): MarkerHistory[] {
  const by = new Map<string, MarkerHistory>();
  for (const t of [...tests].sort((a, b) => a.date.localeCompare(b.date))) {
    if (t.kind !== 'panel') continue;
    for (const m of t.markers) {
      const h = by.get(norm(m.name)) ?? { name: m.name, unit: m.unit, points: [] };
      h.points.push({ date: t.date, value: m.value });
      Object.assign(h, { name: m.name, unit: m.unit || h.unit, low: m.low ?? h.low, high: m.high ?? h.high });
      by.set(norm(m.name), h);
    }
  }
  return [...by.values()];
}

/** What one marker's latest result means (see readMarker): null when there's nothing to say. */
export function markerNote(m: Marker): MarkerNote | null {
  const r = readMarker(m);
  return r.level === 'ok' ? null : { level: r.level === 'warn' ? 'warn' : 'info', title: r.verdict };
}

/** The panel to copy markers from when adding a new one of that name: names, units and ranges, ready for new values. */
export function lastPanel(tests: HealthTest[], name?: string): PanelTest | undefined {
  const panels = tests.filter((t): t is PanelTest => t.kind === 'panel').sort((a, b) => b.date.localeCompare(a.date));
  return (name ? panels.find((p) => norm(p.name) === norm(name)) : undefined) ?? panels[0];
}

// ---------- on the dashboard ----------

/** A result is news for 4 weeks (a warning on Today); after that it stays in the readiness checks. */
const FRESH_DAYS = 28;
/** Markers count for a year; after that, retest. */
const STALE_DAYS = 365;

/** Checks for the dashboard's readiness list: flagged blood markers, a VT1 under your Z2, low bone density. */
export function healthFlags(tests: HealthTest[], today: string, th: Pick<Thresholds, 'runLthr' | 'bikeLthr'>): Flag[] {
  const flags: Flag[] = [];
  const levelFor = (date: string, level: FlagLevel): FlagLevel => (level === 'warn' && daysBetween(date, today) > FRESH_DAYS ? 'info' : level);
  for (const h of markerHistory(tests)) {
    const last = h.points.at(-1)!;
    if (daysBetween(last.date, today) > STALE_DAYS) continue;
    const note = markerNote({ name: h.name, value: last.value, unit: h.unit, low: h.low, high: h.high });
    if (!note) continue;
    flags.push({ level: levelFor(last.date, note.level), title: `${h.name} ${last.value}${h.unit ? ` ${h.unit}` : ''} (${formatShortDate(last.date)})` });
  }
  const latest = <T extends HealthTest>(pick: (t: HealthTest) => t is T) => tests.filter(pick).sort((a, b) => b.date.localeCompare(a.date))[0];
  for (const sport of ['run', 'bike'] as const) {
    const v = latest((t): t is Vo2Test => t.kind === 'vo2max' && t.sport === sport && t.vt1Hr != null);
    if (!v || daysBetween(v.date, today) > STALE_DAYS) continue;
    if (vo2Notes(v, th).some((n) => n.level === 'warn')) flags.push({ level: levelFor(v.date, 'warn'), title: `Aerobic threshold (VT1) ${v.vt1Hr} bpm is under your ${sport} Z2` });
  }
  const scan = latest((t): t is DexaTest => t.kind === 'dexa');
  if (scan && scan.boneZ != null && scan.boneZ <= -1 && daysBetween(scan.date, today) <= STALE_DAYS) {
    flags.push({ level: levelFor(scan.date, 'warn'), title: `Bone Z-score ${scan.boneZ} (${formatShortDate(scan.date)})` });
  }
  return flags;
}

/** When each kind of test is worth repeating, for the "next" line on the Tests tab. */
export const RETEST_DAYS: Record<HealthKind, number> = { vo2max: 182, dexa: 120, panel: 182 };
export const retestDate = (t: HealthTest) => addDays(t.date, RETEST_DAYS[t.kind]);
