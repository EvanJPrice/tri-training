export type Phase = 'Prep' | 'Base 1' | 'Base 2' | 'Base 3' | 'Build 1' | 'Build 2' | 'Peak' | 'Race' | 'Transition';
export type WeekKind = 'load' | 'easy';
export type Sport = 'Swim' | 'Ride' | 'Run' | 'WeightTraining';

export interface PlanWeek {
  week: number; // 1-based
  start: string; // Monday, YYYY-MM-DD
  phase: Phase;
  hours: number; // planned endurance hours (strength not included)
  kind: WeekKind;
  race?: { date: string; name: string; priority: 'A' | 'B' };
  /** Date of the solo half-distance rehearsal. */
  rehearsal?: string;
  /** Saturday of a Big Day race rehearsal week. */
  bigDay?: string;
  /** Field tests (CSS, bike, run) are scheduled this week. */
  tests?: boolean;
}

/**
 * Field-test results. Times in seconds, power in watts, HR in bpm, distance in km.
 * - css: 400 m and 200 m time trials → CSS = (T400 − T200) / 2 per 100 m.
 * - bike-30 / run-30: Friel's 30-min solo time trial (lap at 10 min). LTHR = average HR of the last 20 min;
 *   threshold power / pace = average over the full 30 min.
 * - ftp-20: Coggan's 20-min power test → FTP = 95% of average power.
 */
export type TestResult = (
  | { id: string; date: string; kind: 'css'; t400: number; t200: number }
  | { id: string; date: string; kind: 'bike-30'; avgHrLast20?: number; avgPower30?: number }
  | { id: string; date: string; kind: 'run-30'; avgHrLast20?: number; distanceKm?: number }
  | { id: string; date: string; kind: 'ftp-20'; avgPower20: number }
) & {
  /** The recording it came from. */
  activityId?: string;
  /** 'recording': read from the recording and saved automatically, not yet changed by you. */
  source?: 'recording';
  /** Saved from the recording without its threshold heart rate, and why (e.g. a held-back start). */
  hrLeftOut?: string;
};

export type TestKind = TestResult['kind'];

/** A test result before it has been saved (no id yet). */
export type NewTestResult = { [K in TestKind]: Omit<Extract<TestResult, { kind: K }>, 'id'> }[TestKind];

export interface SchedulePrefs {
  /** 0 = Monday … 6 = Sunday */
  workDays: number[];
  workStart: string; // "HH:MM"
  workEnd: string;
  /** Minutes between a workout and work: commute, shower. */
  bufferMins: number;
  earliest: string;
  latest: string;
  weekendStart: string;
}

export interface AthleteSettings {
  /** Use power targets on the bike only if you have a power meter or smart trainer. */
  bikeTarget: 'power' | 'hr';
  /** Working hours; workouts are timed around them. */
  schedule?: SchedulePrefs;
  /** Trips and other time away: the plan drops (or lightens) those days everywhere, watch and calendar included. */
  trips?: Trip[];
}

/** Time away from training: a trip (nothing planned) or a lighter stretch (runs only, e.g. a wedding weekend). */
export interface Trip {
  id: string;
  /** "Canoe trip", "Wedding" */
  name: string;
  /** First and last day, YYYY-MM-DD, inclusive. */
  from: string;
  to: string;
  /** 'away': no training those days. 'light': only the runs are kept (they need no gear or pool). */
  kind: 'away' | 'light';
}

export interface Thresholds {
  cssSecPer100: number | null;
  ftp: number | null;
  runLthr: number | null;
  bikeLthr: number | null;
  /** Functional threshold run pace, seconds per km. */
  runPaceSecPerKm: number | null;
  bikeTarget: 'power' | 'hr';
}

export interface Step {
  cue?: string;
  secs?: number;
  meters?: number;
  target?: string;
  cadence?: string;
}

export interface Block {
  title?: string;
  reps?: number;
  steps: Step[];
}

export interface PlannedSession {
  uid: string;
  date: string;
  week: number;
  sport: Sport;
  name: string;
  description: string;
  movingTimeSec: number;
  distanceM?: number;
  target?: 'POWER' | 'HR' | 'PACE';
  /** Planned Training Stress Score and Intensity Factor (estimated from the workout's steps). */
  tss?: number;
  if?: number;
  /** Scheduled local start/end ("HH:MM"), set around working hours. */
  start?: string;
  end?: string;
  timeNote?: string;
  /** Start time you chose yourself ("HH:MM"); otherwise it is placed around your working hours. */
  pinnedStart?: string;
  /** A class with a set time (e.g. the Tuesday swim class, "18:40"–"20:00"), unless you pick another time. */
  fixedStart?: string;
  fixedEnd?: string;
  /** The plan's original date, when you moved the workout. */
  planDate?: string;
  /** The plan's original duration, when you changed it. */
  planMovingTimeSec?: number;
  /** Swapped for an easy version. */
  easy?: boolean;
  /** An easy version exists (hard sessions only). */
  canEasy?: boolean;
  /** Your own note on the workout. */
  note?: string;
  /** You skipped it: kept only so it can be restored. */
  skipped?: boolean;
  /** Dropped because you're away: the trip's name (see AthleteSettings.trips). Skipped as well. */
  away?: string;
  /** You added it yourself; it isn't in the plan. */
  added?: boolean;
  /** Strength sessions: each exercise's sets and reps, so the dashboard can suggest weights from your log. */
  lifts?: LiftPrescription[];
}

/** One exercise in a strength session. */
export interface LiftPrescription {
  name: string;
  /** Hevy exercise names that count for this one; the most recently logged is used. */
  hevy?: string[];
  sets: number;
  reps?: [number, number];
  /** Reps left in the tank at the end of each set. */
  rir?: number;
  /** Timed holds (planks), in seconds. */
  secs?: [number, number];
  /** A main lift (kept in the heavy phase). */
  main?: boolean;
}

/**
 * Your change to one planned workout, keyed by its uid. Applied on top of the plan everywhere:
 * dashboard, calendar feed and intervals.icu (and so your watch).
 */
export interface SessionEdit {
  date?: string;
  /** "HH:MM"; absent = placed around working hours. */
  start?: string;
  /** New duration in minutes. */
  mins?: number;
  easy?: boolean;
  skip?: boolean;
  note?: string;
  /** A workout you added yourself (not in the plan): what it is, the day you added it to, and its length. */
  add?: AddedWorkout;
  /** Changed in the dashboard but not yet sent to intervals.icu. */
  pending?: boolean;
  /** Where the latest change came from. */
  source?: 'dashboard' | 'intervals';
  updatedAt?: string;
}

export type PlanEdits = Record<string, SessionEdit>;

export interface AddedWorkout {
  /** One of the plan's workout kinds (see ADD_KINDS in workouts.ts). */
  kind: string;
  date: string;
  mins: number;
}

export interface PlannedRace {
  uid: string;
  date: string;
  name: string;
  priority: 'A' | 'B';
}

/** Subset of an intervals.icu wellness record. `id` is the date. */
export interface WellnessDay {
  id: string;
  ctl?: number | null;
  atl?: number | null;
  rampRate?: number | null;
  restingHR?: number | null;
  hrv?: number | null;
  sleepSecs?: number | null;
  /** Body weight, kg. */
  weight?: number | null;
}

/** Subset of an intervals.icu activity. */
/** A recording you removed from the dashboard. It stays in Garmin and intervals.icu. */
export interface RemovedRecording {
  id: string;
  date: string;
  type: string;
  name?: string;
  moving_time?: number | null;
  at: string;
}

export interface ActivitySummary {
  id: string;
  start_date_local: string;
  type: string;
  name?: string;
  moving_time?: number | null;
  /** Start to finish, pauses included. */
  elapsed_time?: number | null;
  distance?: number | null;
  icu_training_load?: number | null;
  /** Seconds in each heart-rate zone, as configured in intervals.icu. */
  icu_hr_zone_times?: number[] | null;
  /** Where it came from: GARMIN_CONNECT, UPLOAD, MANUAL (logged on the dashboard or imported from Hevy)… */
  source?: string | null;
  /** hevy-<id> for Hevy imports. */
  external_id?: string | null;
  description?: string | null;
  /** Pool swims: the pool length the watch was set to (25 or 50 m) and how many lengths it counted. */
  pool_length?: number | null;
  lengths?: number | null;
  /** How hard it felt, 1–10, when logged by hand. */
  icu_rpe?: number | null;
  /** Energy burned, kcal, as the watch worked it out (resting burn for that time included). */
  calories?: number | null;
  /** Added by the dashboard: a workout you logged by hand that this watch recording replaced. */
  hiddenLog?: { id: string; name?: string; moving_time?: number | null };
  /** Added by the dashboard: a hand log you said is separate from the watch's recording that day. */
  keptSeparate?: boolean;
  /** Added by the dashboard: one workout recorded in parts (stopped and restarted). Totals are all parts; the id is the first's. */
  parts?: ActivitySummary[];
}

/** Your read-only share link (/share/<token>) and what it shows. */
export interface ShareSettings {
  token: string;
  createdAt: string;
  /** Show what time of day each workout is, not just the day. */
  showTimes: boolean;
  /** Show what you've done (completed activities, done/missed); off shares only the outline. Absent means on. */
  showDone?: boolean;
}
