// Completed workouts that didn't come from your watch: ones you log by hand, and strength sessions from Hevy.
// Both become manual activities in intervals.icu, so they count everywhere a watch activity does
// (compliance, weekly totals, fitness and fatigue).
//
// Load for a hand-logged workout comes from how hard it felt (session RPE, 1–10), mapped to an intensity
// factor: TSS = hours × IF² × 100, the same formula as planned workouts. Strength gets no TSS, like the plan.

import { tzOffsetMin } from './dates.ts';
import type { ActivitySummary, Sport } from './types.ts';
import { sportOf } from './compliance.ts';

export const LOG_SPORTS: Sport[] = ['Swim', 'Ride', 'Run', 'WeightTraining'];

/** Effort scale (RPE 1–10) with the intensity factor each level stands for. */
export const RPE: Array<{ rpe: number; label: string; if: number }> = [
  { rpe: 1, label: 'Very easy', if: 0.5 },
  { rpe: 2, label: 'Easy', if: 0.58 },
  { rpe: 3, label: 'Easy, conversational', if: 0.65 },
  { rpe: 4, label: 'Steady', if: 0.72 },
  { rpe: 5, label: 'Moderate', if: 0.78 },
  { rpe: 6, label: 'Comfortably hard', if: 0.83 },
  { rpe: 7, label: 'Hard', if: 0.88 },
  { rpe: 8, label: 'Very hard', if: 0.93 },
  { rpe: 9, label: 'Near max', if: 0.98 },
  { rpe: 10, label: 'All out', if: 1.03 },
];

/** The effort that best matches an intensity factor (to prefill the form from a planned workout). */
export function rpeForIf(intensity: number): number {
  return RPE.reduce((best, r) => (Math.abs(r.if - intensity) < Math.abs(best.if - intensity) ? r : best)).rpe;
}

/** Estimated TSS for a hand-logged workout; none for strength. */
export function estimateLoad(sport: Sport, secs: number, rpe: number): number | null {
  if (sport === 'WeightTraining') return null;
  const r = RPE.find((x) => x.rpe === rpe);
  return r ? Math.round((secs / 3600) * r.if * r.if * 100) : null;
}

/** A workout you log on the dashboard. */
export interface ManualLog {
  date: string;
  /** "HH:MM"; noon when left out. */
  start?: string;
  sport: Sport;
  mins: number;
  /** Metres. */
  distanceM?: number;
  rpe?: number;
  /** Load to use instead of the effort estimate ("as planned": the plan's TSS for the time you did). */
  tss?: number;
  name?: string;
  notes?: string;
}

/** The plan's TSS scaled to how long you actually went. */
export const asPlannedTss = (plannedTss: number, plannedSecs: number, secs: number) => Math.round((plannedTss * secs) / plannedSecs);

/** A completed activity as intervals.icu takes it (POST /activities/manual). */
export interface ManualActivity {
  start_date_local: string;
  type: Sport;
  name: string;
  moving_time: number;
  elapsed_time: number;
  distance?: number;
  icu_training_load?: number;
  icu_rpe?: number;
  description?: string;
  external_id?: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const DEFAULT_NAME: Record<Sport, string> = { Swim: 'Swim', Ride: 'Ride', Run: 'Run', WeightTraining: 'Strength' };

/** Checks what the form sent. Returns a clean log, or an error message to show. */
export function parseLog(b: unknown, today: string): ManualLog | string {
  if (!b || typeof b !== 'object') return 'Nothing to log.';
  const x = b as Record<string, unknown>;
  if (typeof x.date !== 'string' || !DAY.test(x.date)) return 'Pick a date.';
  if (x.date > today) return "You can't log a workout in the future.";
  if (!LOG_SPORTS.includes(x.sport as Sport)) return 'Pick a sport.';
  const mins = Number(x.mins);
  if (!Number.isFinite(mins) || mins < 1 || mins > 960) return 'Duration should be 1 to 960 minutes.';
  if (x.start != null && x.start !== '' && (typeof x.start !== 'string' || !CLOCK.test(x.start))) return 'Start time should look like 17:30.';
  const distanceM = x.distanceM == null || x.distanceM === '' ? undefined : Number(x.distanceM);
  if (distanceM != null && (!Number.isFinite(distanceM) || distanceM < 0 || distanceM > 400_000)) return "That distance doesn't look right.";
  const rpe = x.rpe == null || x.rpe === '' ? undefined : Number(x.rpe);
  if (rpe != null && !(Number.isInteger(rpe) && rpe >= 1 && rpe <= 10)) return 'Effort should be 1 to 10.';
  const tss = x.tss == null || x.tss === '' ? undefined : Number(x.tss);
  if (tss != null && !(Number.isFinite(tss) && tss >= 0 && tss <= 1000)) return "That TSS doesn't look right.";
  const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
  const out: ManualLog = { date: x.date, sport: x.sport as Sport, mins: Math.round(mins) };
  if (typeof x.start === 'string' && x.start) out.start = x.start;
  if (distanceM) out.distanceM = Math.round(distanceM);
  if (rpe != null) out.rpe = rpe;
  if (tss != null && x.sport !== 'WeightTraining') out.tss = Math.round(tss);
  const name = text(x.name, 120);
  const notes = text(x.notes, 2000);
  if (name) out.name = name;
  if (notes) out.notes = notes;
  return out;
}

/** A change to an activity your watch recorded: what intervals.icu lets you change in place. */
export interface ActivityEdit {
  sport?: Sport;
  name?: string;
  /** Empty string clears them. */
  notes?: string;
  rpe?: number | null;
}

export function parseActivityEdit(b: unknown): ActivityEdit | string {
  if (!b || typeof b !== 'object') return 'Nothing to change.';
  const x = b as Record<string, unknown>;
  const out: ActivityEdit = {};
  if (x.sport != null) {
    if (!LOG_SPORTS.includes(x.sport as Sport)) return 'Pick a sport.';
    out.sport = x.sport as Sport;
  }
  if (x.name != null) {
    if (typeof x.name !== 'string' || !x.name.trim()) return 'Give it a name.';
    out.name = x.name.trim().slice(0, 120);
  }
  if (x.notes != null) {
    if (typeof x.notes !== 'string') return 'Notes should be text.';
    out.notes = x.notes.trim().slice(0, 2000);
  }
  if (x.rpe !== undefined) {
    const rpe = x.rpe === null || x.rpe === '' ? null : Number(x.rpe);
    if (rpe != null && !(Number.isInteger(rpe) && rpe >= 1 && rpe <= 10)) return 'Effort should be 1 to 10.';
    out.rpe = rpe;
  }
  return out;
}

export function logToActivity(l: ManualLog): ManualActivity {
  const secs = l.mins * 60;
  const load = l.tss ?? (l.rpe != null ? estimateLoad(l.sport, secs, l.rpe) : null);
  return {
    start_date_local: `${l.date}T${l.start ?? '12:00'}:00`,
    type: l.sport,
    name: l.name ?? DEFAULT_NAME[l.sport],
    moving_time: secs,
    elapsed_time: secs,
    ...(l.distanceM ? { distance: l.distanceM } : {}),
    ...(load != null ? { icu_training_load: load } : {}),
    ...(l.rpe != null ? { icu_rpe: l.rpe } : {}),
    ...(l.notes ? { description: l.notes } : {}),
  };
}

// ---------- Hevy ----------

/** A workout from Hevy's API (GET /v1/workouts/events). Weights are always kilograms. */
export interface HevyWorkout {
  id: string;
  title: string;
  description?: string | null;
  start_time: string;
  end_time: string;
  exercises: Array<{
    title: string;
    notes?: string | null;
    sets: Array<{ type?: string; weight_kg?: number | null; reps?: number | null; distance_meters?: number | null; duration_seconds?: number | null; rpe?: number | null }>;
  }>;
}

/** Our id for a Hevy workout in intervals.icu (external_id). */
export const hevyExternalId = (id: string) => `hevy-${id}`;

/** UTC ISO time → local "YYYY-MM-DDTHH:MM:SS" in a time zone. */
export function localDateTime(iso: string, timeZone: string): string {
  const ms = Date.parse(iso);
  return new Date(ms + tzOffsetMin(ms, timeZone) * 60_000).toISOString().slice(0, 19);
}

/** Local "YYYY-MM-DDTHH:MM" in a time zone → UTC ISO. */
export function utcFromLocal(local: string, timeZone: string): string {
  const asUtc = Date.parse(`${local.slice(0, 16)}:00Z`);
  // The offset at the right moment: guess with the offset at asUtc, then correct (matters only near a clock change).
  const ms = asUtc - tzOffsetMin(asUtc - tzOffsetMin(asUtc, timeZone) * 60_000, timeZone) * 60_000;
  return new Date(ms).toISOString();
}

const KG_TO_LB = 2.20462;
/** Kilograms in your unit, rounded the way Hevy shows them. */
export const fromKg = (kg: number, unit: 'lb' | 'kg') => (unit === 'lb' ? Math.round(kg * KG_TO_LB * 2) / 2 : Math.round(kg * 10) / 10);

/** "Squat (Barbell): 135×5, 155×5, 175×5 (3 working sets)" per exercise; warm-ups left out. */
export function hevySummary(w: HevyWorkout, unit: 'lb' | 'kg'): string {
  const lines = w.exercises.map((e) => {
    const sets = e.sets.filter((s) => s.type !== 'warmup');
    const parts = sets.map((s) =>
      s.weight_kg ? `${fromKg(s.weight_kg, unit)}×${s.reps ?? 0}` : s.reps ? `${s.reps} reps` : s.duration_seconds ? `${s.duration_seconds}s` : s.distance_meters ? `${s.distance_meters} m` : '',
    );
    return `${e.title}: ${parts.filter(Boolean).join(', ') || `${sets.length} sets`}`;
  });
  return [w.description?.trim(), lines.join('\n'), 'From Hevy.'].filter(Boolean).join('\n\n');
}

export interface LiftedExercise {
  name: string;
  /** Runs of identical sets: "3 × 5 @ 185" is { n: 3, reps: 5, weight: 185 }; time or distance sets keep their text. */
  sets: Array<{ n: number; reps?: number; weight?: number; text?: string }>;
}

/** A strength session's text back into exercises (what hevySummary wrote), or null if it isn't one. Your note stays as `note`. */
export function parseLifted(text: string): { note?: string; exercises: LiftedExercise[] } | null {
  const paras = text.trim().split(/\n\s*\n/).filter((p) => p.trim() !== 'From Hevy.');
  const line = /^(.+?): (.+)$/;
  // The sets come after your note, if any.
  const i = paras.map((p) => p.split('\n').every((l) => line.test(l.trim()))).lastIndexOf(true);
  if (i < 0) return null;
  const exercises = paras[i]!.split('\n').map((l): LiftedExercise => {
    const [, name, rest] = line.exec(l.trim())!;
    const sets: LiftedExercise['sets'] = [];
    for (const tok of rest!.split(', ')) {
      const m = /^(?:(\d+(?:\.\d+)?)×(\d+)|(\d+) reps)$/.exec(tok);
      const reps = m ? Number(m[2] ?? m[3]) : undefined;
      const weight = m?.[1] ? Number(m[1]) : undefined;
      const txt = m ? undefined : tok;
      const last = sets.at(-1);
      if (last && last.reps === reps && last.weight === weight && last.text === txt) last.n++;
      else sets.push({ n: 1, ...(reps != null ? { reps } : {}), ...(weight != null ? { weight } : {}), ...(txt ? { text: txt } : {}) });
    }
    return { name: name!, sets };
  });
  if (!exercises.some((e) => e.sets.some((x) => x.reps != null))) return null;
  const note = paras.filter((_, j) => j !== i).join('\n\n').trim();
  return { ...(note ? { note } : {}), exercises };
}

export function hevyToActivity(w: HevyWorkout, timeZone: string, unit: 'lb' | 'kg'): ManualActivity {
  const secs = Math.max(60, Math.round((Date.parse(w.end_time) - Date.parse(w.start_time)) / 1000));
  return {
    start_date_local: localDateTime(w.start_time, timeZone),
    type: 'WeightTraining',
    name: w.title || 'Strength',
    moving_time: secs,
    elapsed_time: secs,
    description: hevySummary(w, unit),
    external_id: hevyExternalId(w.id),
  };
}

/** One set as kept for your lifting summary: exercise, kg, reps, warm-up. */
export type CompactSet = [exercise: string, kg: number, reps: number, warmup: 0 | 1];
/** A Hevy workout, trimmed to what the lifting summary needs. */
export interface CompactWorkout {
  date: string;
  sets: CompactSet[];
}

export function compactHevy(w: HevyWorkout, timeZone: string): CompactWorkout {
  return {
    date: localDateTime(w.start_time, timeZone).slice(0, 10),
    sets: w.exercises.flatMap((e) => e.sets.filter((s) => s.reps != null).map((s): CompactSet => [e.title.trim(), s.weight_kg ?? 0, s.reps ?? 0, s.type === 'warmup' ? 1 : 0])),
  };
}

/** A Hevy workout as kept for showing what you lifted (KV hevy-sessions): local start and end, and its sets as text. */
export interface HevySession {
  start: string;
  end: string;
  title: string;
  summary: string;
}

export function hevySession(w: HevyWorkout, timeZone: string, unit: 'lb' | 'kg'): HevySession {
  return { start: localDateTime(w.start_time, timeZone).slice(0, 16), end: localDateTime(w.end_time, timeZone).slice(0, 16), title: w.title || 'Strength', summary: hevySummary(w, unit) };
}

/**
 * Strength recordings from your watch with the Hevy workout they overlap (the import was skipped so it isn't counted
 * twice): what you lifted becomes the description, and the session lasts as long as Hevy says if that's longer.
 */
export function withHevyDetails<A extends ActivitySummary>(acts: A[], sessions: Record<string, HevySession>): A[] {
  const list = Object.values(sessions);
  if (!list.length) return acts;
  const t = (s: string) => Date.parse(`${s.slice(0, 16)}:00Z`);
  return acts.map((a) => {
    if (a.type !== 'WeightTraining' || a.source === 'MANUAL' || a.description) return a;
    const start = t(a.start_date_local);
    const end = start + (a.elapsed_time ?? a.moving_time ?? 0) * 1000;
    const h = list.find((x) => t(x.start) < end + 15 * 60_000 && start < t(x.end) + 15 * 60_000);
    if (!h) return a;
    const secs = Math.round((t(h.end) - t(h.start)) / 1000);
    return { ...a, description: h.summary, moving_time: Math.max(a.moving_time ?? 0, secs) };
  });
}

/** Whether a Hevy workout overlaps a strength activity your watch already recorded (so it isn't counted twice). */
export function overlapsWatch(a: ManualActivity, existing: Array<{ start_date_local: string; type: string; moving_time?: number | null; source?: string | null; external_id?: string | null }>): boolean {
  const t = (s: string) => Date.parse(`${s}Z`);
  const start = t(a.start_date_local);
  const end = start + a.moving_time * 1000;
  return existing.some((e) => {
    if (e.type !== 'WeightTraining' || e.source === 'MANUAL' || e.external_id?.startsWith('hevy-')) return false;
    const s = t(e.start_date_local);
    return s < end + 15 * 60_000 && start < s + (e.moving_time ?? 0) * 1000 + 15 * 60_000;
  });
}

/**
 * Hand-logged workouts your watch (or Hevy) also recorded (same day, same sport), each paired with the recording
 * that counts instead: hand-log id → recording id. Each recording replaces at most one. Ones you said to keep
 * (`kept`) are left alone. Hevy imports a watch also recorded are handled when they're imported (overlapsWatch).
 */
export function supersededLogs(acts: ActivitySummary[], kept: Set<string> = new Set()): Map<string, string> {
  const out = new Map<string, string>();
  const used = new Set<string>();
  const watch = acts.filter((a) => (a.source && a.source !== 'MANUAL') || a.external_id?.startsWith('hevy-'));
  const day = (a: ActivitySummary) => a.start_date_local.slice(0, 10);
  for (const m of acts.filter((a) => a.source === 'MANUAL' && !a.external_id?.startsWith('hevy-') && !kept.has(a.id))) {
    const w = watch.find((x) => !used.has(x.id) && day(x) === day(m) && sportOf(x.type) != null && sportOf(x.type) === sportOf(m.type));
    if (w) {
      used.add(w.id);
      out.set(m.id, w.id);
    }
  }
  return out;
}
