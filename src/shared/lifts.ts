// Your lifting history, from Hevy: synced through its API (server/hevy.ts) or from an export
// (Profile → Settings → Export & import data → Export workouts).
// The CSV is read in the browser and only this summary is stored: per exercise, your best recent set
// and an estimated one-rep max. Strength workouts then suggest weights for their sets and reps.
//
// Estimated 1RM: Epley, weight × (1 + reps / 30), from sets of 1–15 reps (warm-ups left out).
// Each exercise also keeps its best estimated max week by week, for the progress charts.
// "Recent" is the 12 weeks before your last logged workout; an exercise you haven't done in that time
// uses its all-time best instead. Weights stay in Hevy's convention (e.g. dumbbells as you logged them).

import { addDays, formatShortDate, weekdayIndex } from './dates.ts';
import type { LiftPrescription } from './types.ts';

export interface LiftRecord {
  /** Best estimated one-rep max (0 for bodyweight-only exercises). */
  e1rm: number;
  /** The set it came from. */
  weight: number;
  reps: number;
  date: string;
  /** The last time you logged this exercise. */
  lastDate: string;
  /** Working sets logged in the last 12 weeks. */
  recentSets: number;
  /** Best estimated max each week you did it: [Monday, e1RM], oldest first (the last WEEKS_KEPT). Not for bodyweight-only exercises. */
  weeks?: Array<[string, number]>;
}

/** Weeks of history kept per exercise: about five years. */
export const WEEKS_KEPT = 260;

export interface LiftBaseline {
  source: 'Hevy';
  unit: 'lb' | 'kg';
  importedAt: string;
  /** First and last workout in the export. */
  from: string;
  through: string;
  sessions: number;
  exercises: Record<string, LiftRecord>;
}

/** RFC 4180 CSV: quoted fields may contain commas, quotes ("") and newlines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f !== ''));
}

const MONTHS: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

/** Hevy dates: "15 Nov 2026, 14:50" (or ISO, "2026-11-15 14:50:00") → "2026-11-15". */
export function hevyDate(s: string): string | null {
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(s.trim());
  if (iso) return iso[1]!;
  const m = /^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})/.exec(s.trim());
  const mm = m && MONTHS[m[2]!.toLowerCase()];
  return m && mm ? `${m[3]}-${mm}-${m[1]!.padStart(2, '0')}` : null;
}

/** Hevy times: "15 Nov 2026, 14:50" (or "2026-11-15 14:50:00") → "2026-11-15T14:50", local, as Hevy wrote it. */
export function hevyLocalTime(s: string): string | null {
  const d = hevyDate(s);
  const t = /[ ,T](\d{1,2}):(\d{2})/.exec(s);
  return d && t ? `${d}T${t[1]!.padStart(2, '0')}:${t[2]}` : null;
}

export const e1rm = (weight: number, reps: number) => weight * (1 + reps / 30);

const daysBefore = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) - days * 86400000).toISOString().slice(0, 10);

/** One logged set, from the CSV export or Hevy's API. `session` tells workouts apart. */
export interface LoggedSet {
  date: string;
  session: string;
  exercise: string;
  warmup: boolean;
  weight: number;
  reps: number;
}

/** Summarises a Hevy workout export. Throws if the file isn't one. */
export function summarizeHevy(text: string, now = new Date()): LiftBaseline {
  const [header, ...rows] = parseCsv(text.replace(/^\uFEFF/, ''));
  const col = (name: string) => header?.indexOf(name) ?? -1;
  const unit = col('weight_lbs') >= 0 ? 'lb' : col('weight_kg') >= 0 ? 'kg' : null;
  const [iStart, iEx, iType, iW, iReps] = [col('start_time'), col('exercise_title'), col('set_type'), col(unit === 'kg' ? 'weight_kg' : 'weight_lbs'), col('reps')];
  if (!unit || iStart < 0 || iEx < 0 || iReps < 0) throw new Error("That doesn't look like a Hevy workout export (expected columns start_time, exercise_title, weight_lbs or weight_kg, reps).");

  const sets = rows
    .map((r) => ({ date: hevyDate(r[iStart] ?? ''), session: r[iStart] ?? '', exercise: (r[iEx] ?? '').trim(), warmup: (r[iType] ?? '') === 'warmup', weight: Number(r[iW] || 0), reps: Number(r[iReps] || 0) }))
    .filter((s): s is LoggedSet => Boolean(s.date && s.exercise));
  if (!sets.length) throw new Error('No workouts found in that file.');
  return summarizeSets(sets, unit, now);
}

/** A workout from a Hevy export, for intervals.icu. Times are local; weights kg. */
export interface ExportedWorkout {
  /** "YYYY-MM-DDTHH:MM". The export has no ids, so this tells workouts apart. */
  start: string;
  end: string;
  title: string;
  description: string;
  exercises: Array<{
    title: string;
    sets: Array<{ type: string; weight_kg: number | null; reps: number | null; duration_seconds: number | null; distance_meters: number | null }>;
  }>;
}

const LB = 0.45359237;

/** The workouts in a Hevy export that started on or after `from`, one per start time, exercises in order. */
export function exportedWorkouts(text: string, from: string): ExportedWorkout[] {
  const [header, ...rows] = parseCsv(text.replace(/^\uFEFF/, ''));
  const col = (name: string) => header?.indexOf(name) ?? -1;
  const lb = col('weight_lbs') >= 0;
  const miles = col('distance_miles') >= 0;
  const [iTitle, iStart, iEnd, iDesc, iEx, iType, iW, iReps, iDist, iSecs] = [
    col('title'), col('start_time'), col('end_time'), col('description'), col('exercise_title'), col('set_type'),
    col(lb ? 'weight_lbs' : 'weight_kg'), col('reps'), col(miles ? 'distance_miles' : 'distance_km'), col('duration_seconds'),
  ];
  const num = (r: string[], i: number) => (i >= 0 && r[i] !== '' && r[i] != null && Number.isFinite(Number(r[i])) ? Number(r[i]) : null);
  const byStart = new Map<string, ExportedWorkout>();
  for (const r of rows) {
    const start = hevyLocalTime(r[iStart] ?? '');
    const exercise = (r[iEx] ?? '').trim();
    if (!start || start.slice(0, 10) < from || !exercise) continue;
    let w = byStart.get(start);
    if (!w) {
      const end = hevyLocalTime(r[iEnd] ?? '');
      w = { start, end: end && end > start ? end : start, title: (r[iTitle] ?? '').trim(), description: (r[iDesc] ?? '').trim(), exercises: [] };
      byStart.set(start, w);
    }
    let e = w.exercises.find((x) => x.title === exercise);
    if (!e) w.exercises.push((e = { title: exercise, sets: [] }));
    const weight = num(r, iW);
    const dist = num(r, iDist);
    e.sets.push({
      type: r[iType] || 'normal',
      weight_kg: weight == null ? null : Math.round((lb ? weight * LB : weight) * 100) / 100,
      reps: num(r, iReps),
      duration_seconds: num(r, iSecs),
      distance_meters: dist == null ? null : Math.round(dist * (miles ? 1609.344 : 1000)),
    });
  }
  return [...byStart.values()].sort((a, b) => a.start.localeCompare(b.start));
}

const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const numOrNull = (x: unknown) => x === null || (typeof x === 'number' && Number.isFinite(x));

/** Checks workouts sent from the browser (at most a few years' worth). */
export function validExportedWorkouts(x: unknown): x is ExportedWorkout[] {
  return (
    Array.isArray(x) &&
    x.length <= 2000 &&
    x.every(
      (w: ExportedWorkout) =>
        w && LOCAL.test(w.start) && LOCAL.test(w.end) && typeof w.title === 'string' && w.title.length <= 200 && typeof w.description === 'string' && w.description.length <= 5000 &&
        Array.isArray(w.exercises) && w.exercises.length <= 100 &&
        w.exercises.every(
          (e) =>
            e && typeof e.title === 'string' && e.title.length <= 200 && Array.isArray(e.sets) && e.sets.length <= 100 &&
            e.sets.every((s) => s && typeof s.type === 'string' && s.type.length <= 20 && numOrNull(s.weight_kg) && numOrNull(s.reps) && numOrNull(s.duration_seconds) && numOrNull(s.distance_meters)),
        ),
    )
  );
}

/** Per exercise: best recent set and estimated max. Weights in `unit`. */
export function summarizeSets(sets: LoggedSet[], unit: 'lb' | 'kg', now = new Date()): LiftBaseline {
  const dates = sets.map((s) => s.date).sort();
  const through = dates.at(-1)!;
  const recentFrom = daysBefore(through, 84);

  const exercises: Record<string, LiftRecord> = {};
  const byExercise = new Map<string, LoggedSet[]>();
  for (const s of sets) byExercise.set(s.exercise, [...(byExercise.get(s.exercise) ?? []), s]);
  for (const [name, list] of byExercise) {
    const working = list.filter((s) => !s.warmup && Number.isFinite(s.weight) && s.reps >= 1 && s.reps <= 15);
    if (!working.length) continue;
    const recent = working.filter((s) => s.date >= recentFrom);
    const pool = recent.length ? recent : working;
    const best = pool.reduce((a, s) => (e1rm(s.weight, s.reps) > e1rm(a.weight, a.reps) || (s.weight === 0 && a.weight === 0 && s.reps > a.reps) ? s : a));
    const byWeek = new Map<string, number>();
    for (const s of working) {
      const monday = addDays(s.date, -weekdayIndex(s.date));
      byWeek.set(monday, Math.max(byWeek.get(monday) ?? 0, e1rm(s.weight, s.reps)));
    }
    const weeks = [...byWeek].filter(([, v]) => v > 0).sort(([a], [b]) => a.localeCompare(b)).slice(-WEEKS_KEPT).map(([w, v]): [string, number] => [w, Math.round(v)]);
    exercises[name] = {
      e1rm: Math.round(e1rm(best.weight, best.reps)),
      weight: best.weight,
      reps: best.reps,
      date: best.date,
      lastDate: list.map((s) => s.date).sort().at(-1)!,
      recentSets: recent.length,
      ...(weeks.length ? { weeks } : {}),
    };
  }
  return { source: 'Hevy', unit, importedAt: now.toISOString(), from: dates[0]!, through, sessions: new Set(sets.map((s) => s.session)).size, exercises };
}

export interface LiftTrend {
  status: 'gaining' | 'holding' | 'losing' | 'not lately' | 'too new';
  /** Best estimated max in the last 4 weeks, and in the 4 weeks before (or 5–12 weeks back, if you skipped those). */
  now?: number;
  before?: number;
  /** Change, in percent. */
  pct?: number;
}

/** Within this much (percent) counts as holding: a rep more or less on a heavy set moves the estimate about 3%. */
export const TREND_BAND = 3;

/**
 * Gaining, holding or losing strength on one exercise: the best estimated max in the last 4 weeks of your log against
 * the 4 weeks before. Bests rather than averages, so a lighter accessory day doesn't read as a loss.
 */
export function liftTrend(r: LiftRecord, through: string): LiftTrend | null {
  if (!r.weeks?.length) return null;
  const monday = addDays(through, -weekdayIndex(through));
  const best = (fromWeeksBack: number, toWeeksBack: number) => {
    const vals = r.weeks!.filter(([w]) => w > addDays(monday, -7 * toWeeksBack) && w <= addDays(monday, -7 * fromWeeksBack)).map(([, v]) => v);
    return vals.length ? Math.max(...vals) : null;
  };
  const now = best(0, 4);
  if (now == null) return { status: 'not lately' };
  const before = best(4, 8) ?? best(8, 12);
  if (before == null) return { status: 'too new', now };
  const pct = Math.round(((now - before) / before) * 1000) / 10;
  return { status: pct > TREND_BAND ? 'gaining' : pct < -TREND_BAND ? 'losing' : 'holding', now, before, pct };
}

/** Of the Hevy exercises that count for a lift, the one you logged most recently. */
export function pickLift(base: LiftBaseline, hevy: string[] = []): { exercise: string; record: LiftRecord } | null {
  let pick: { exercise: string; record: LiftRecord } | null = null;
  for (const exercise of hevy) {
    const record = base.exercises[exercise];
    if (record && (!pick || record.lastDate > pick.record.lastDate)) pick = { exercise, record };
  }
  return pick;
}

/** Weight for `reps` with `rir` reps left in the tank (inverse Epley), rounded to plates. */
export function targetWeight(oneRm: number, reps: number, rir: number, unit: 'lb' | 'kg'): number {
  const raw = oneRm / (1 + (reps + rir) / 30);
  const step = unit === 'lb' ? (raw >= 50 ? 5 : 2.5) : raw >= 20 ? 2.5 : 1;
  return Math.max(0, Math.round(raw / step) * step);
}

/** Suggested weight for one exercise in a session, or null without a logged weight for it. */
export function suggestion(base: LiftBaseline, l: LiftPrescription): { exercise: string; record: LiftRecord; weight: number | null } | null {
  const pick = pickLift(base, l.hevy);
  if (!pick) return null;
  if (!l.reps || pick.record.e1rm <= 0) return { ...pick, weight: null };
  const mid = Math.round((l.reps[0] + l.reps[1]) / 2);
  return { ...pick, weight: targetWeight(pick.record.e1rm, mid, l.rir ?? 2, base.unit) };
}

/** Checks a summary sent to the server: the right shape, sane numbers, not too big. */
export function validBaseline(b: unknown): b is LiftBaseline {
  if (!b || typeof b !== 'object') return false;
  const x = b as LiftBaseline;
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const num = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < 100000;
  if (x.source !== 'Hevy' || (x.unit !== 'lb' && x.unit !== 'kg') || !day.test(x.from) || !day.test(x.through) || !num(x.sessions) || typeof x.importedAt !== 'string') return false;
  if (!x.exercises || typeof x.exercises !== 'object') return false;
  const entries = Object.entries(x.exercises);
  if (entries.length > 1000) return false;
  const weeksOk = (w: unknown) => w === undefined || (Array.isArray(w) && w.length <= WEEKS_KEPT && w.every((x) => Array.isArray(x) && x.length === 2 && day.test(x[0]) && num(x[1])));
  return entries.every(([k, r]) => k.length <= 120 && r && num(r.e1rm) && num(r.weight) && num(r.reps) && num(r.recentSets) && day.test(r.date) && day.test(r.lastDate) && weeksOk(r.weeks));
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The line a strength workout's text carries until there's a Hevy log to take weights from. */
export const WEIGHTS_IN_DASHBOARD = 'Your suggested weights, from your Hevy log, are in the dashboard.';

/**
 * A strength workout's text with your suggested weights written in ("• Bench press: 4 × 4–6 @ 195 lb"), for the
 * watch and calendars. Unchanged without a Hevy log.
 */
export function withWeights(description: string, lifts: LiftPrescription[] | undefined, base: LiftBaseline | null): string {
  if (!base || !lifts?.length) return description;
  let out = description;
  let any = false;
  for (const l of lifts) {
    const w = suggestion(base, l)?.weight;
    if (!w) continue;
    const line = new RegExp(`^(• ${escapeRegExp(l.name)}: .*)$`, 'm');
    out = out.replace(line, `$1 @ ${w} ${base.unit}`);
    any = true;
  }
  return any ? out.replace(WEIGHTS_IN_DASHBOARD, `Weights from your Hevy log through ${formatShortDate(base.through)}.`) : out;
}
