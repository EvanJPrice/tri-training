import type { DayItem, WeekSummary } from '../shared/compliance.ts';
import type { Flag, Readiness, SeasonWeek } from '../shared/fatigue.ts';
import type { PmcDay } from '../shared/pmc.ts';
import type { AthleteSettings, NewTestResult, PlanWeek, PlannedRace, PlannedSession, SessionEdit, TestResult, Thresholds, WellnessDay } from '../shared/types.ts';
import type { AddTime, EditPatch } from '../shared/edits.ts';
import type { AddKind, AddOption, IntervalsEvent, WeekWorkouts } from '../shared/workouts.ts';
import type { ZoneTables } from '../shared/zones.ts';
import type { ExportedWorkout, LiftBaseline } from '../shared/lifts.ts';
import type { LoadRow } from '../shared/load.ts';
import type { RecordingDetail } from '../shared/recording.ts';
import type { Track } from '../shared/track.ts';
import type { HealthTest, NewHealthTest } from '../shared/health.ts';
import type { ReportDraft } from '../shared/report.ts';
import type { Burn, LibraryMeal, Meal, MealDraft, Totals } from '../shared/food.ts';

import type { ActivityEdit, ManualLog } from '../shared/logging.ts';
import type { Profile } from '../shared/profile.ts';
import type { ActivitySummary, RemovedRecording } from '../shared/types.ts';

export type { DayItem, Flag, PmcDay, Readiness, SeasonWeek, WeekSummary };

/** One day's body weight: logged here, or from intervals.icu (a scale, Garmin Connect). */
export interface WeightEntry {
  date: string;
  kg: number;
  from: 'dashboard' | 'intervals';
}

export interface Status {
  mode: 'live' | 'demo';
  athleteName?: string;
  today: string;
  raceDate: string;
  planStart: string;
  daysToRace: number;
  currentWeek: PlanWeek | null;
  weeks: PlanWeek[];
  /** A copy without a daily sync job: the app syncs when opened. */
  syncDue?: boolean;
}

export interface Athlete {
  tests: TestResult[];
  settings: AthleteSettings;
  thresholds: Thresholds;
  zones: ZoneTables;
}

export interface Dashboard {
  today: string;
  pmc: PmcDay[];
  readiness: Readiness;
  raceDay: PmcDay | null;
  wellness: WellnessDay[];
  week: { number: number | null; phase: string | null; kind: string | null; days: Array<{ date: string; items: DayItem[] }>; summary: WeekSummary };
  timeInZones: Record<string, number[]>;
  /** Load this week against the 4 weeks before, overall and per sport (missing from offline copies saved before it existed). */
  load?: LoadRow[];
}

/** A day of food (GET /api/food/:date): meals, totals, what you burned and what to aim for. */
export interface FoodDay {
  date: string;
  today: string;
  meals: Meal[];
  totals: Totals;
  /** Null without a DEXA scan (resting burn comes from it). */
  burn: Burn | null;
  weightKg: number | null;
  /** Swim, bike and run hours that day; on today, the planned hours until you've done some (`hoursPlanned`). */
  hours: number;
  hoursPlanned: boolean;
  targets: { carbs: [number, number]; protein: [number, number] };
  readsMeals: boolean;
}

/** Strength tab (GET /api/strength). */
export interface Strength {
  today: string;
  phase: { key: 'MS' | 'SM'; name: string; planPhase: string; sets: number; reps: [number, number]; rir: number; rest: string; load: string } | null;
  /** The last 12 weeks, oldest first: planned strength sessions, how many are done, and sessions that weren't on the plan. */
  weeks: Array<{ start: string; week: number | null; phase: string | null; planned: number; done: number; extra: number }>;
  /** Strength workouts, planned and done, from the first of those weeks to two weeks ahead (days without any left out). */
  days: Array<{ date: string; items: DayItem[] }>;
  next: { date: string; item: DayItem } | null;
}

export interface CalendarDay {
  date: string;
  items: DayItem[];
  skipped: PlannedSession[];
  race?: PlannedRace & { tss: number };
  /** You're away (or training light) this day; its workouts are dropped. */
  trip?: { name: string; kind: 'away' | 'light' };
}

export interface CalendarWeek {
  week: PlanWeek;
  plannedHours: number;
  days: CalendarDay[];
  summary: WeekSummary;
}

/** A calendar month as full Monday-to-Sunday weeks; `summary` covers only the month's own days. */
export interface CalendarMonth {
  month: string;
  rows: Array<{ start: string; week: PlanWeek | null; days: CalendarDay[]; summary: WeekSummary }>;
  summary: WeekSummary;
}

/** Your read-only share link; `url` is null when sharing is off. */
export interface ShareInfo {
  url: string | null;
  createdAt?: string;
  showTimes?: boolean;
  showDone?: boolean;
}

/** What the shared page knows: the plan's shape and whose it is. */
export interface SharedStatus {
  profile: Profile;
  showTimes: boolean;
  showDone: boolean;
  today: string;
  raceDate: string;
  planStart: string;
  daysToRace: number;
  currentWeek: PlanWeek | null;
  weeks: PlanWeek[];
}

export interface SessionInfo {
  required: boolean;
  loggedIn: boolean;
  password: boolean;
  passkeys: number;
  /** No passkey yet: the first one is created with the setup link. */
  setup: boolean;
  /** The race, for the sign-in page (null before setup). */
  race: { name: string; place?: string; date: string; logo?: string } | null;
}

/** Where a key comes from: a server setting, saved in Settings, or not set. */
export type KeyFrom = 'env' | 'saved' | null;
export interface ProfileInfo {
  /** null: a new copy, set up first. */
  profile: Profile | null;
  connections: { intervals: KeyFrom; anthropic: KeyFrom };
}
export type ProfileSetup = Pick<Profile, 'name' | 'race' | 'start' | 'hours' | 'timeZone' | 'about'>;

export interface HevyStatus {
  connected: boolean;
  keyFrom: 'env' | 'saved' | null;
  lastRun: string | null;
  ok: boolean | null;
  message: string | null;
  imported: number;
  lastWebhook: string | null;
  /** What to paste into Hevy's webhook settings; null when not hosted or not connected. */
  webhook?: { url: string; token: string } | null;
}

export interface HevySyncResult {
  skipped?: boolean;
  added: number;
  updated: number;
  removed: number;
  onWatch: number;
  message: string;
}

export interface SyncStatus {
  mode: 'live' | 'demo';
  autosyncInstalled: boolean;
  lastRun: string | null;
  ok: boolean | null;
  message: string | null;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string; login?: boolean } | null;
    if (res.status === 401 && err?.login) {
      window.dispatchEvent(new Event('login-required'));
    }
    throw new Error(err?.error ?? `${method} ${path} failed (${res.status})`);
  }
  // The service worker answers with its last saved copy when there's no connection (see public/sw.js).
  if (method === 'GET') window.dispatchEvent(new CustomEvent<string | null>('data-source', { detail: res.headers.get('x-offline-copy') }));
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export const api = {
  session: () => call<SessionInfo>('GET', '/api/session'),
  profile: () => call<ProfileInfo>('GET', '/api/profile'),
  saveProfile: (p: ProfileSetup) => call<{ profile: Profile; sync?: string }>('PUT', '/api/profile', p),
  saveConnections: (c: { intervalsApiKey?: string; athleteId?: string; anthropicKey?: string }) => call<{ athlete?: string; sync?: string }>('PUT', '/api/connections', c),
  passkeyRegisterOptions: (setupToken?: string) => call<unknown>('POST', '/api/passkey/register/options', { setupToken }),
  passkeyRegisterVerify: (response: unknown, name: string, setupToken?: string) => call<{ ok: true }>('POST', '/api/passkey/register/verify', { response, name, setupToken }),
  passkeyLoginOptions: () => call<unknown>('POST', '/api/passkey/login/options', {}),
  passkeyLoginVerify: (response: unknown) => call<{ ok: true }>('POST', '/api/passkey/login/verify', { response }),
  passkeys: () => call<Array<{ id: string; name: string; createdAt: string; lastUsedAt?: string }>>('GET', '/api/passkeys'),
  removePasskey: (id: string) => call<void>('DELETE', `/api/passkeys/${encodeURIComponent(id)}`),
  signinLink: () => call<{ url: string; expiresAt: string }>('POST', '/api/signin-link'),
  useSigninLink: (token: string) => call<{ ok: true }>('POST', '/api/signin-link/use', { token }),
  login: (password: string) => call<{ ok: true }>('POST', '/api/login', { password }),
  logout: async () => {
    const r = await call<{ ok: true }>('POST', '/api/logout');
    // Drop the offline copies of your data on this device.
    await globalThis.caches?.delete('data-v1').catch(() => false);
    return r;
  },
  status: () => call<Status>('GET', '/api/status'),
  dashboard: (days = 120) => call<Dashboard>('GET', `/api/dashboard?days=${days}`),
  calendar: (week: number) => call<CalendarWeek>('GET', `/api/calendar/${week}`),
  strength: () => call<Strength>('GET', '/api/strength'),
  calendarMonth: (ym: string) => call<CalendarMonth>('GET', `/api/calendar/month/${ym}`),
  share: () => call<ShareInfo>('GET', '/api/share'),
  createShare: (o: { showTimes?: boolean; showDone?: boolean }) => call<ShareInfo>('POST', '/api/share', o),
  updateShare: (o: { showTimes?: boolean; showDone?: boolean }) => call<ShareInfo>('PUT', '/api/share', o),
  stopShare: () => call<void>('DELETE', '/api/share'),
  shared: (token: string) => {
    const base = `/api/shared/${encodeURIComponent(token)}`;
    return {
      status: () => call<SharedStatus>('GET', base),
      week: (n: number) => call<CalendarWeek>('GET', `${base}/week/${n}`),
      month: (ym: string) => call<CalendarMonth>('GET', `${base}/month/${ym}`),
      season: () => call<SeasonWeek[]>('GET', `${base}/season`),
    };
  },
  season: () => call<SeasonWeek[]>('GET', '/api/season'),
  athlete: () => call<Athlete>('GET', '/api/athlete'),
  testResult: (kind: 'css' | 'run-30' | 'bike-30', date: string, activity?: string) =>
    call<{ saved: TestResult | null; found: Record<string, number> | null; doubt?: string | null; justSaved?: boolean }>('GET', `/api/test-result?kind=${kind}&date=${date}${activity ? `&activity=${encodeURIComponent(activity)}` : ''}`),
  addTest: (t: NewTestResult, replace?: string) => call<TestResult & { sync?: string }>('POST', `/api/tests${replace ? `?replace=${encodeURIComponent(replace)}` : ''}`, t),
  deleteTest: (id: string) => call<void>('DELETE', `/api/tests/${id}`),
  updateSettings: (s: Partial<AthleteSettings>) => call<AthleteSettings & { sync?: string }>('PUT', '/api/settings', s),
  week: (n: number) => call<WeekWorkouts>('GET', `/api/plan/week/${n}`),
  push: (from: number, to: number) => call<{ dryRun: boolean; count: number; events?: IntervalsEvent[] }>('POST', '/api/plan/push', { from, to }),
  remove: (from: number, to: number) => call<{ dryRun: boolean; removed: number }>('POST', '/api/plan/remove', { from, to }),
  calendarFeed: () => call<{ url: string | null }>('GET', '/api/calendar-feed'),
  syncStatus: () => call<SyncStatus>('GET', '/api/sync/status'),
  syncNow: () => call<{ dryRun: boolean; message: string }>('POST', '/api/sync'),
  editSession: (uid: string, patch: EditPatch) => call<{ session?: PlannedSession; sync?: string }>('PUT', `/api/sessions/${encodeURIComponent(uid)}`, patch),
  addOptions: (date: string, sport: string) => call<Array<AddOption & { time: AddTime | null }>>('GET', `/api/sessions/options?date=${date}&sport=${sport}`),
  addSession: (a: { kind: AddKind; date: string; mins: number; start?: string }) => call<{ session?: PlannedSession; sync?: string }>('POST', '/api/sessions', a),
  resetSession: (uid: string) => call<{ sync?: string } | undefined>('DELETE', `/api/sessions/${encodeURIComponent(uid)}/edits`),
  edits: () => call<Array<{ session: PlannedSession; edit: SessionEdit }>>('GET', '/api/edits'),
  syncThresholds: () => call<{ dryRun: boolean; updated?: string[] }>('POST', '/api/thresholds/sync'),
  lifts: () => call<LiftBaseline | null>('GET', '/api/lifts'),
  saveLifts: (b: LiftBaseline) => call<LiftBaseline>('PUT', '/api/lifts', b),
  deleteLifts: () => call<void>('DELETE', '/api/lifts'),
  importHevy: (through: string, workouts: ExportedWorkout[]) => call<{ message: string }>('POST', '/api/hevy/import', { through, workouts }),
  recording: (id: string) => call<RecordingDetail>('GET', `/api/recording/${encodeURIComponent(id)}`),
  track: (id: string) => call<Track>('GET', `/api/recording/${encodeURIComponent(id)}/track`),
  weights: () => call<WeightEntry[]>('GET', '/api/weight'),
  saveWeight: (date: string, kg: number) => call<{ sync?: string }>('PUT', '/api/weight', { date, kg }),
  deleteWeight: (date: string) => call<{ sync?: string }>('DELETE', `/api/weight/${date}`),
  healthTests: () => call<HealthTest[]>('GET', '/api/health-tests'),
  saveHealthTest: (t: NewHealthTest, replace?: string) => call<HealthTest>('POST', '/api/health-tests', { ...t, replace }),
  deleteHealthTest: (id: string) => call<void>('DELETE', `/api/health-tests/${encodeURIComponent(id)}`),
  reportReader: () => call<{ enabled: boolean }>('GET', '/api/health-tests/read'),
  readReport: (type: string, data: string) => call<ReportDraft>('POST', '/api/health-tests/read', { type, data }),
  food: (date: string) => call<FoodDay>('GET', `/api/food/${date}`),
  mealLibrary: () => call<LibraryMeal[]>('GET', '/api/food/library'),
  readMeal: (photo: { type: string; data: string } | null, note: string, match = true) => call<MealDraft>('POST', '/api/food/read', { photo, note, match }),
  /** `keep` is a new photo to keep with the meal; `m.photo` keeps the one it has. */
  saveMeal: (m: Omit<Meal, 'id'>, replace?: { id: string; date: string }, keep?: { type: string; data: string }) => call<Meal>('POST', '/api/food', { ...m, replace, keep }),
  mealPhotoUrl: (id: string) => `/api/food/photo/${encodeURIComponent(id)}`,
  deleteMeal: (date: string, id: string) => call<void>('DELETE', `/api/food/${date}/${encodeURIComponent(id)}`),
  logWorkout: (log: ManualLog) => call<ActivitySummary & { hiddenBy?: { id: string; name?: string; moving_time?: number | null } }>('POST', '/api/log', log),
  keepLog: (id: string, keep: boolean) => call<void>('POST', `/api/log/${encodeURIComponent(id)}/keep`, { keep }),
  editLog: (id: string, log: ManualLog) => call<ActivitySummary>('PUT', `/api/log/${encodeURIComponent(id)}`, log),
  editActivity: (id: string, edit: ActivityEdit) => call<ActivitySummary>('PUT', `/api/log/${encodeURIComponent(id)}`, edit),
  deleteLog: (id: string) => call<void>('DELETE', `/api/log/${encodeURIComponent(id)}`),
  removeRecording: (id: string, remove: boolean) => call<void>('POST', `/api/activities/${encodeURIComponent(id)}/remove`, { remove }),
  removedRecordings: () => call<RemovedRecording[]>('GET', '/api/activities/removed'),
  markDone: (uid: string, done: boolean) => call<void>('POST', `/api/sessions/${encodeURIComponent(uid)}/done`, { done }),
  hevy: () => call<HevyStatus>('GET', '/api/hevy'),
  connectHevy: (apiKey: string) => call<HevyStatus & { result: HevySyncResult | null }>('PUT', '/api/hevy', { apiKey }),
  disconnectHevy: () => call<HevyStatus>('DELETE', '/api/hevy'),
  hevySync: (force = false) => call<HevySyncResult | null>('POST', '/api/hevy/sync', { force }),
};
