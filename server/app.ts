import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { authRequired, createSigninLink, feedToken, hevyWebhookToken, hosted, isSignedIn, login, logout, passwordEnabled, requireAuth, useSigninLink, validCron, validFeedToken, validHevyWebhook } from './auth.ts';
import { listPasskeys, loginOptions, loginVerify, registerOptions, registerVerify, removePasskey } from './passkeys.ts';
import { buildIcs } from './ics.ts';
import { DEFAULT_SCHEDULE, validSchedule } from '../src/shared/schedule.ts';
import type { SchedulePrefs, Trip } from '../src/shared/types.ts';
import { tripOn, validateTrip } from '../src/shared/trips.ts';
import { addedUid, addTime, effectivePlan, inRange, mergeEdit, validateAdd, validatePatch, type EditPatch, type EffectivePlan } from '../src/shared/edits.ts';
import { loadEdits, saveEdits } from './edits.ts';
import { getJSON, setJSON, storageKind } from './kv.ts';
import { validBaseline, validExportedWorkouts, withWeights, type LiftBaseline } from '../src/shared/lifts.ts';
import { recordingDetail } from '../src/shared/recording.ts';
import { trackOf } from '../src/shared/track.ts';
import { checkHevyKey, HevyError, hevyStatus, importHevyExport, loadSessions, saveHevyKey, syncHevy, type HevySyncResult } from './hevy.ts';
import { logToActivity, parseActivityEdit, parseLog, supersededLogs, withHevyDetails } from '../src/shared/logging.ts';
import { loadShare, newShareToken, publicItems, saveShare, sharedBy } from './share.ts';
import { markedTopUp, matchDay, sportOf, summarizeWeek, typicalSpeeds, type DayItem, type Speeds } from '../src/shared/compliance.ts';
import { PHASE_INFO, strengthPhase } from '../src/shared/strength.ts';
import { addDays, daysBetween, todayLocal, DEFAULT_TIME_ZONE } from '../src/shared/dates.ts';
import { assessReadiness, seasonWeeks } from '../src/shared/fatigue.ts';
import { healthFlags, parseHealthTest, restingKcal, type DexaTest, type HealthTest } from '../src/shared/health.ts';
import { readHealthReport, ReportError, reportReadingEnabled } from './report.ts';
import { deleteMeal, keepablePhoto, library, mealPhoto, mealsOn, readMeal, saveMeal } from './food.ts';
import { dayBurn, fuelTargets, parseMeal, totals } from '../src/shared/food.ts';
import { loadChecks, type LoadEntry } from '../src/shared/load.ts';
import { applyProfile, PLAN_START, PLAN_WEEKS, PROFILE, RACE_DATE, UID_PREFIX, WEEK_ZERO, weekForDate } from '../src/shared/plan.ts';
import { DISTANCES, profileProblem, withSetup, type About, type Profile } from '../src/shared/profile.ts';
import { SAMPLE } from '../src/shared/profiles/preset.ts';
import { intervalsKey, loadProfile, loadSecrets, saveProfile, saveSecrets } from './profile.ts';
import { computePmc } from '../src/shared/pmc.ts';
import type { ActivitySummary, NewTestResult, RemovedRecording, ShareSettings, Sport, TestResult, Thresholds } from '../src/shared/types.ts';
import { addOptions, estimatedRaceTss, raceDistance, type AddKind } from '../src/shared/workouts.ts';
import { bikeLthrOf, cssFromTimes, currentThresholds, zoneTables } from '../src/shared/zones.ts';
import { cssFromIntervals, screenReading, testLapStart, testKindOf, testsAwaiting, thirtyMinTest } from '../src/shared/detect.ts';
import { demoActivities, demoWellness } from './demo.ts';
import { IntervalsClient, IntervalsError, ourId } from './intervals.ts';
import { Store } from './store.ts';
import { loadSyncState, matchRemote, recordSyncError, syncUpcoming, upcomingEvents, withRemoteUid } from './sync.ts';

// Only the hosted dashboard changes intervals.icu. A local copy has its own data (data/*.json), so anything it sent
// (a resync of its plan, its thresholds) would undo what you did on the hosted one. INTERVALS_WRITE=1 overrides.
const canWrite = Boolean(process.env.VERCEL) || process.env.INTERVALS_WRITE === '1';
/** intervals.icu, with the server's key or the one saved at setup (null: the demo). Set for each request by `useProfile`. */
let client: IntervalsClient | null = null;
let clientFor = '';
/** The saved profile, or null on a new copy that hasn't been set up. */
let profile: Profile | null = null;
const READ_ONLY_NOTE = 'Not sent to intervals.icu: this local copy only reads from it.';
const store = new Store();
const REPORT_PATH = '/api/health-tests/read';
const MEAL_PATH = '/api/food/read';
const MEAL_SAVE_PATH = '/api/food';
export const app = express();
app.set('trust proxy', true);
// Big enough for a lifting summary with years of weekly bests, or a season of Hevy workouts. An uploaded lab report
// or meal photo (base64) gets more room.
const jsonBody = express.json({ limit: '2mb' });
const reportBody = express.json({ limit: '6mb' });
app.use((req, res, next) => (req.path === REPORT_PATH || req.path === MEAL_PATH || (req.path === MEAL_SAVE_PATH && req.method === 'POST') ? reportBody : jsonBody)(req, res, next));
/** Before each request: this copy's profile (its plan) and intervals.icu key, which setup or Settings may have changed. */
async function useProfile(): Promise<void> {
  const key = await intervalsKey();
  const id = key ? `${key.athleteId}:${key.apiKey}` : '';
  if (id !== clientFor) {
    client = key ? new IntervalsClient(key.apiKey, key.athleteId, !canWrite) : null;
    clientFor = id;
  }
  profile = await loadProfile();
  applyProfile(profile ?? SAMPLE);
  TZ = process.env.APP_TIMEZONE ?? profile?.timeZone ?? DEFAULT_TIME_ZONE;
}
app.use('/api', (_req, _res, next) => useProfile().then(() => next(), next));
app.use('/api', requireAuth);

/** In demo mode, DEMO_TODAY=YYYY-MM-DD previews the dashboard as if it were that date. */
let TZ = process.env.APP_TIMEZONE ?? DEFAULT_TIME_ZONE;
const today = () => (!client && process.env.DEMO_TODAY ? process.env.DEMO_TODAY : todayLocal(new Date(), TZ));
/** Minutes after midnight now, where you are (null in the demo, whose "today" is fixed). */
const nowMinutes = (): number | null => {
  if (!client && process.env.DEMO_TODAY) return null;
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':').map(Number);
  return h! * 60 + m!;
};

type Handler = (req: Request, res: Response) => Promise<unknown>;
const route = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);
class BadRequest extends Error {}

async function schedulePrefs(): Promise<SchedulePrefs> {
  return (await store.load()).settings.schedule ?? DEFAULT_SCHEDULE;
}

async function thresholds(): Promise<Thresholds> {
  const data = await store.load();
  return currentThresholds(data.tests, data.settings);
}

// Planned workouts you marked done: they count in full, and whatever the watch recorded stays as it is.
const loadMarked = async () => new Set(Object.keys((await getJSON<Record<string, { at: string }>>('marked-done')) ?? {}));
async function setMarked(uid: string, done: boolean): Promise<void> {
  const all = (await getJSON<Record<string, { at: string }>>('marked-done')) ?? {};
  if (done) all[uid] = { at: new Date().toISOString() };
  else delete all[uid];
  await setJSON('marked-done', all);
}

// Recordings you removed (a mistaken or stray watch activity). Hidden from the dashboard, not deleted anywhere.
const loadRemoved = async () => (await getJSON<Record<string, RemovedRecording>>('removed-recordings')) ?? {};

// Hand logs you said are separate workouts, not the one your watch recorded that day.
const loadKept = async () => new Set((await getJSON<string[]>('kept-logs')) ?? []);
async function setKept(id: string, keep: boolean): Promise<void> {
  const kept = await loadKept();
  if (keep) kept.add(id);
  else kept.delete(id);
  await setJSON('kept-logs', [...kept]);
}
/** An edited hand log is saved under a new id: it stays kept. */
async function carryKept(oldId: string, newId: string): Promise<void> {
  const kept = await loadKept();
  if (!kept.delete(oldId)) return;
  kept.add(newId);
  await setJSON('kept-logs', [...kept]);
}

/**
 * Completed activities. A workout you logged by hand that the watch also recorded counts once, as the watch's;
 * the watch's carries `hiddenLog` so you can say they were separate workouts.
 */
async function activities(oldest: string, newest: string, th: Thresholds): Promise<ActivitySummary[]> {
  if (!client) return demoActivities(oldest, newest, th);
  // Walks aren't training: leave them out of workouts, weekly totals and fitness.
  // Recordings you removed are left out too, so a hand log they had replaced counts again.
  const removed = await loadRemoved();
  const raw = (await client.activities(oldest, newest)).filter((a) => a.type !== 'Walk' && !removed[String(a.id)]);
  // Watch strength recordings show what you lifted in Hevy then.
  const acts = raw.some((a) => a.type === 'WeightTraining') ? withHevyDetails(raw, await loadSessions()) : raw;
  if (!acts.some((a) => a.source === 'MANUAL')) return acts;
  const kept = await loadKept();
  const pairs = supersededLogs(acts, kept);
  const wouldPair = kept.size ? supersededLogs(acts) : new Map<string, string>();
  const hiddenBy = new Map([...pairs].map(([log, watch]) => [watch, acts.find((a) => a.id === log)!]));
  return acts
    .filter((a) => !pairs.has(a.id))
    .map((a) => {
      const h = hiddenBy.get(a.id);
      if (h) return { ...a, hiddenLog: { id: h.id, name: h.name, moving_time: h.moving_time } };
      return kept.has(a.id) && wouldPair.has(a.id) ? { ...a, keptSeparate: true } : a;
    });
}

// Your usual run and ride speeds, for estimating the distance of workouts planned by time.
let speedCache: { at: number; v: Speeds } | null = null;
async function speeds(th: Thresholds): Promise<Speeds> {
  if (speedCache && Date.now() - speedCache.at < 10 * 60_000) return speedCache.v;
  const t = today();
  const v = typicalSpeeds(await activities(addDays(t, -56), t, th));
  speedCache = { at: Date.now(), v };
  return v;
}

async function wellness(oldest: string, newest: string) {
  return client ? client.wellness(oldest, newest) : demoWellness(oldest, newest);
}

/** Re-sync upcoming workouts after anything that changes them. Never fails the request. */
async function resyncAfterChange(): Promise<string | undefined> {
  if (!client) return undefined;
  if (client.readOnly) return READ_ONLY_NOTE;
  try {
    return (await syncUpcoming(client, await thresholds(), today())).message;
  } catch (err) {
    await recordSyncError(err);
    return `Saved, but syncing to intervals.icu failed: ${(err as Error).message}`;
  }
}

/** The season as you'll actually do it: the plan with your edits, trips taken out, timed around your working hours. */
async function currentPlan(th: Thresholds): Promise<EffectivePlan> {
  const { settings } = await store.load();
  return effectivePlan(th, await loadEdits(), settings.schedule ?? DEFAULT_SCHEDULE, settings.trips ?? []);
}

/** Planned TSS per date across the whole plan, races included. */
function plannedTssByDate(plan: EffectivePlan, th: Thresholds): Map<string, number> {
  const map = new Map<string, number>();
  for (const s of plan.sessions) map.set(s.date, (map.get(s.date) ?? 0) + (s.tss ?? 0));
  for (const r of plan.races) map.set(r.date, (map.get(r.date) ?? 0) + estimatedRaceTss(raceDistance(r.priority), th));
  return map;
}

const enduranceHours = (list: { sport: string; movingTimeSec: number }[]) =>
  Math.round((list.filter((s) => s.sport !== 'WeightTraining').reduce((a, s) => a + s.movingTimeSec, 0) / 3600) * 10) / 10;

function weekRange(body: unknown): { from: number; to: number } {
  const { from, to } = (body ?? {}) as { from?: unknown; to?: unknown };
  const f = Number(from);
  const t = Number(to ?? from);
  if (!Number.isInteger(f) || !Number.isInteger(t) || f < 1 || t > PLAN_WEEKS.length || f > t) {
    throw new BadRequest(`Weeks must be whole numbers from 1 to ${PLAN_WEEKS.length}, with from ≤ to`);
  }
  if (t - f > 7) throw new BadRequest('Push at most 8 weeks at a time; workouts are rebuilt from your latest tests.');
  return { from: f, to: t };
}

const mondayOf = (iso: string) => addDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));

// ---------- login & scheduled sync ----------

app.get(
  '/api/session',
  route(async (req, res) => {
    const required = authRequired();
    const passkeys = required ? (await listPasskeys()).length : 0;
    // The race, for the sign-in page's heading (nothing private: it's what the shared plan shows too).
    const race = profile ? { name: profile.race.name, place: profile.race.place, date: profile.race.date, logo: profile.logo } : null;
    res.json({ required, loggedIn: !required || isSignedIn(req), password: passwordEnabled(), passkeys, setup: required && passkeys === 0, race });
  }),
);
app.post('/api/login', route(login));
app.post('/api/logout', logout);

app.post('/api/passkey/register/options', route((req, res) => registerOptions(req, res, isSignedIn(req))));
app.post('/api/passkey/register/verify', route((req, res) => registerVerify(req, res, isSignedIn(req))));
app.post('/api/passkey/login/options', route(loginOptions));
app.post('/api/passkey/login/verify', route(loginVerify));
app.post(
  '/api/signin-link',
  route(async (req, res) => {
    const { token, expiresAt } = await createSigninLink();
    res.json({ url: `${siteUrl(req)}/?signin=${token}`, expiresAt });
  }),
);
app.post('/api/signin-link/use', route(useSigninLink));
app.get(
  '/api/passkeys',
  route(async (_req, res) => {
    res.json((await listPasskeys()).map(({ id, name, createdAt, lastUsedAt }) => ({ id, name, createdAt, lastUsedAt })));
  }),
);
app.delete(
  '/api/passkeys/:id',
  route(async (req, res) => {
    const list = await listPasskeys();
    if (list.length <= 1) throw new BadRequest("That's your only passkey. Add another before removing it.");
    res.status((await removePasskey(String(req.params.id))) ? 204 : 404).end();
  }),
);

/** Daily sync, called by Vercel Cron (see scripts/build-vercel.mjs). */
app.get(
  '/api/cron/sync',
  route(async (req, res) => {
    if (!validCron(req)) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!profile) {
      res.json({ message: 'Not set up yet.' });
      return;
    }
    try {
      const tests = await autoLogTests().catch((err: Error) => ({ saved: [], sync: `Reading test results failed: ${err.message}` }));
      const result = await syncUpcoming(client, await thresholds(), today());
      // Hevy too; its failure is recorded in its own status and doesn't fail the plan sync.
      const hevy = await syncHevy(client, { timeZone: TZ, force: true }).catch((err: Error) => ({ message: `Hevy failed: ${err.message}` }));
      res.json({ ...result, hevy: hevy?.message, tests: tests.saved.length ? `Saved ${tests.saved.length} test result${tests.saved.length === 1 ? '' : 's'} from your recordings.` : undefined });
    } catch (err) {
      await recordSyncError(err);
      throw err;
    }
  }),
);

// ---------- calendar feed (Google Calendar, Apple Calendar, Outlook) ----------

const siteUrl = (req: Request) => `${req.protocol}://${req.get('host')}`;

/** Subscribable iCalendar feed of the whole plan. Public URL, protected by a secret token instead of the login. */
app.get(
  '/api/calendar.ics',
  route(async (req, res) => {
    if (!validFeedToken(req.query.token)) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'inline; filename="ironman-training.ics"');
    res.setHeader('Cache-Control', 'private, max-age=900');
    const th = await thresholds();
    const plan = await currentPlan(th);
    const lifts = await getJSON<LiftBaseline>('lifts');
    // Strength workouts with your suggested weights, as on the watch.
    const sessions = plan.sessions.map((x) => (x.lifts ? { ...x, description: withWeights(x.description, x.lifts, lifts) } : x));
    res.send(buildIcs(th, { ...plan, sessions }, { siteUrl: siteUrl(req), timeZone: TZ }));
  }),
);

/** The subscribe link, shown in Settings (behind the login). */
app.get(
  '/api/calendar-feed',
  route(async (req, res) => {
    const token = feedToken();
    res.json({ url: token ? `${siteUrl(req)}/api/calendar.ics?token=${encodeURIComponent(token)}` : null });
  }),
);

// ---------- read-only share link ----------

const shareUrl = (req: Request, token: string) => `${siteUrl(req)}/share/${token}`;
const shareInfo = (req: Request, s: ShareSettings | null) => (s ? { url: shareUrl(req, s.token), createdAt: s.createdAt, showTimes: s.showTimes, showDone: s.showDone !== false } : { url: null });

function shareOptions(body: unknown, prev?: ShareSettings | null): Pick<ShareSettings, 'showTimes' | 'showDone'> {
  const b = (body ?? {}) as { showTimes?: unknown; showDone?: unknown };
  if (b.showTimes !== undefined && typeof b.showTimes !== 'boolean') throw new BadRequest('showTimes must be true or false');
  if (b.showDone !== undefined && typeof b.showDone !== 'boolean') throw new BadRequest('showDone must be true or false');
  return {
    showTimes: (b.showTimes as boolean | undefined) ?? prev?.showTimes ?? true,
    showDone: (b.showDone as boolean | undefined) ?? prev?.showDone ?? true,
  };
}

// ---------- lifting history ----------

/** Your lifting summary (from a Hevy export), for suggested weights. Never shown on a share link. */
app.get('/api/lifts', route(async (_req, res) => res.json(await getJSON<LiftBaseline>('lifts'))));

/** Save a summary made in the browser from your Hevy export. Only the known fields are kept. */
app.put(
  '/api/lifts',
  route(async (req, res) => {
    const b = req.body as unknown;
    if (!validBaseline(b)) throw new BadRequest("That lifting summary isn't valid. Try exporting from Hevy again.");
    const clean: LiftBaseline = {
      source: 'Hevy',
      unit: b.unit,
      importedAt: new Date().toISOString(),
      from: b.from,
      through: b.through,
      sessions: b.sessions,
      exercises: Object.fromEntries(
        Object.entries(b.exercises).map(([k, r]) => [k, { e1rm: r.e1rm, weight: r.weight, reps: r.reps, date: r.date, lastDate: r.lastDate, recentSets: r.recentSets, ...(r.weeks ? { weeks: r.weeks } : {}) }]),
      ),
    };
    await setJSON('lifts', clean);
    res.json(clean);
  }),
);

app.delete(
  '/api/lifts',
  route(async (_req, res) => {
    await setJSON('lifts', null);
    res.status(204).end();
  }),
);

// ---------- one recording in detail (the workout drawer) ----------

app.get(
  '/api/recording/:id',
  route(async (req, res) => {
    if (!client) throw new BadRequest('Recording details need intervals.icu connected.');
    res.json(recordingDetail(await client.activityDetail(String(req.params.id))));
  }),
);

/** Its samples for the charts and map. */
app.get(
  '/api/recording/:id/track',
  route(async (req, res) => {
    if (!client) throw new BadRequest('Recording details need intervals.icu connected.');
    const id = String(req.params.id);
    const [a, streams] = await Promise.all([client.activity(id), client.rawStreams(id)]);
    res.json(trackOf(streams ?? [], a.type));
  }),
);

// ---------- body weight ----------
// What you log here is kept in the dashboard and sent to intervals.icu's wellness (so W/kg works there too).
// The chart also shows weights intervals.icu has from elsewhere (a smart scale, Garmin Connect); yours win on the same day.

type WeightLog = Record<string, number>;
const weightFrom = () => addDays(PLAN_START, -84);
const validDay = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= '2000-01-01';

/** Every weight we know of, oldest first: yours, and intervals.icu's on days you didn't log one. */
async function weights(): Promise<Array<{ date: string; kg: number; from: 'dashboard' | 'intervals' }>> {
  const t = today();
  const [log, well] = await Promise.all([getJSON<WeightLog>('body-weight'), client ? client.wellness(weightFrom(), t).catch(() => []) : Promise.resolve([])]);
  const byDate = new Map<string, { date: string; kg: number; from: 'dashboard' | 'intervals' }>();
  for (const w of well) if (w.weight && w.weight > 0) byDate.set(w.id, { date: w.id, kg: w.weight, from: 'intervals' });
  for (const [date, kg] of Object.entries(log ?? {})) byDate.set(date, { date, kg, from: 'dashboard' });
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

app.get('/api/weight', route(async (_req, res) => res.json(await weights())));

/** Send one day's weight (or null to clear it) to intervals.icu. Returns a note when it wasn't sent. */
async function sendWeight(date: string, kg: number | null): Promise<string | undefined> {
  if (!client) return undefined;
  if (client.readOnly) return READ_ONLY_NOTE;
  try {
    await client.updateWellness(date, { weight: kg });
    return undefined;
  } catch (err) {
    return `Saved here, but sending it to intervals.icu failed: ${(err as Error).message}`;
  }
}

app.put(
  '/api/weight',
  route(async (req, res) => {
    const { date, kg } = req.body as { date?: unknown; kg?: unknown };
    if (!validDay(date) || date > today()) throw new BadRequest('Pick a date up to today.');
    if (typeof kg !== 'number' || !Number.isFinite(kg) || kg < 25 || kg > 300) throw new BadRequest('That weight looks wrong.');
    const rounded = Math.round(kg * 10) / 10;
    await setJSON('body-weight', { ...((await getJSON<WeightLog>('body-weight')) ?? {}), [date]: rounded });
    res.json({ sync: await sendWeight(date, rounded) });
  }),
);

app.delete(
  '/api/weight/:date',
  route(async (req, res) => {
    const date = req.params.date;
    if (!validDay(date)) throw new BadRequest('Bad date.');
    const log = (await getJSON<WeightLog>('body-weight')) ?? {};
    delete log[date];
    await setJSON('body-weight', log);
    res.json({ sync: await sendWeight(date, null) });
  }),
);

// ---------- lab tests: VO2 max, DEXA, blood work ----------
// Kept in the dashboard only: never sent to intervals.icu, never on a share link. See src/shared/health.ts.

const loadHealth = async () => (await getJSON<HealthTest[]>('health-tests')) ?? [];

/** Whether uploaded reports can be read (ANTHROPIC_API_KEY is set). */
app.get(
  REPORT_PATH,
  route(async (_req, res) => res.json({ enabled: await reportReadingEnabled() })),
);

/** Read an uploaded report (`{ type, data }`, base64) into a form draft to check. Needs ANTHROPIC_API_KEY. */
app.post(
  REPORT_PATH,
  route(async (req, res) => res.json(await readHealthReport({ type: String(req.body?.type ?? ''), data: req.body?.data }, today()))),
);

app.get(
  '/api/health-tests',
  route(async (_req, res) => res.json((await loadHealth()).sort((a, b) => b.date.localeCompare(a.date)))),
);

/** Save a test; with `replace`, it takes the place of that one (an edit). */
app.post(
  '/api/health-tests',
  route(async (req, res) => {
    const test = parseHealthTest(req.body, today());
    if (typeof test === 'string') throw new BadRequest(test);
    const replace = typeof req.body?.replace === 'string' ? req.body.replace : undefined;
    const saved = { ...test, id: replace ?? randomUUID() } as HealthTest;
    await setJSON('health-tests', [...(await loadHealth()).filter((t) => t.id !== replace), saved]);
    res.json(saved);
  }),
);

app.delete(
  '/api/health-tests/:id',
  route(async (req, res) => {
    await setJSON('health-tests', (await loadHealth()).filter((t) => t.id !== req.params.id));
    res.json({ ok: true });
  }),
);

// ---------- food ----------
// A photo of your plate (or a few words) read by Claude into foods to check, and each day against what you burned.
// Kept in the dashboard only. See src/shared/food.ts.

/** Read a meal (`{ photo?: { type, data }, note?, match? }`) into a draft to check. Needs ANTHROPIC_API_KEY. */
app.post(
  MEAL_PATH,
  route(async (req, res) => {
    const match = req.body?.match !== false;
    res.json(await readMeal({ photo: req.body?.photo, note: req.body?.note, match }, match ? await library(today()) : []));
  }),
);

/** A meal's photo. Ids are never reused, so it can be cached for good. */
app.get(
  '/api/food/photo/:id',
  route(async (req, res) => {
    const photo = await mealPhoto(String(req.params.id));
    if (!photo) {
      res.status(404).json({ error: 'No such photo.' });
      return;
    }
    res.type(photo.type).set('Cache-Control', 'private, max-age=31536000, immutable').send(Buffer.from(photo.data, 'base64'));
  }),
);

/** Your meals of the last year, one per name, for searching. */
app.get('/api/food/library', route(async (_req, res) => res.json(await library(today()))));

/** A day's meals, its totals, what you burned and what to aim for. */
app.get(
  '/api/food/:date',
  route(async (req, res) => {
    const t = today();
    const date = String(req.params.date);
    if (!validDay(date) || date > t) throw new BadRequest('Pick a day up to today.');
    const th = await thresholds();
    const [meals, health, allWeights, acts, plan] = await Promise.all([mealsOn(date), loadHealth(), weights(), activities(date, date, th), currentPlan(th)]);
    const scan = health.filter((x): x is DexaTest => x.kind === 'dexa' && x.date <= date).sort((a, b) => b.date.localeCompare(a.date))[0];
    const weight = allWeights.filter((w) => w.date <= date).at(-1) ?? null;
    const burn = scan
      ? dayBurn(restingKcal(scan), acts.map((a) => ({ name: a.name ?? a.type, calories: a.calories ?? null, secs: a.elapsed_time ?? a.moving_time ?? 0 })))
      : null;
    // Swim, bike and run hours set the carbs: what you did, or on today, what's planned if you haven't done it yet.
    const endurance = (type: string) => ['Swim', 'Ride', 'Run'].includes(sportOf(type) ?? '');
    const doneHours = acts.filter((a) => endurance(a.type)).reduce((s, a) => s + (a.moving_time ?? 0), 0) / 3600;
    const plannedHours = plan.sessions.filter((s) => s.date === date && endurance(s.sport)).reduce((s, x) => s + x.movingTimeSec, 0) / 3600;
    const hours = doneHours > 0 || date < t ? doneHours : plannedHours;
    res.json({
      date,
      today: t,
      meals,
      totals: totals(meals.flatMap((m) => m.items)),
      burn,
      weightKg: weight?.kg ?? null,
      hours: Math.round(hours * 10) / 10,
      hoursPlanned: doneHours === 0 && date === t && plannedHours > 0,
      targets: fuelTargets(hours),
      readsMeals: await reportReadingEnabled(),
    });
  }),
);

/**
 * Save a meal; with `replace: { id, date }` it takes the place of that one (an edit). `keep: { type, data }` is a new
 * photo to keep with it; `photo: <id>` keeps the one it has.
 */
app.post(
  MEAL_SAVE_PATH,
  route(async (req, res) => {
    const meal = parseMeal(req.body, today());
    if (typeof meal === 'string') throw new BadRequest(meal);
    const r = req.body?.replace;
    const replace = r && typeof r.id === 'string' && validDay(r.date) ? { id: r.id as string, date: r.date as string } : undefined;
    const keep = req.body?.keep ? keepablePhoto(req.body.keep) : undefined;
    if (typeof keep === 'string') throw new BadRequest(keep);
    res.json(await saveMeal(meal, replace, keep));
  }),
);

app.delete(
  '/api/food/:date/:id',
  route(async (req, res) => {
    if (!validDay(req.params.date)) throw new BadRequest('Bad date.');
    await deleteMeal(String(req.params.date), String(req.params.id));
    res.json({ ok: true });
  }),
);

// ---------- logging workouts (by hand, and from Hevy) ----------

const needIntervals = () => {
  if (!client) throw new BadRequest('Logging needs intervals.icu connected (Settings → Connections).');
  return client;
};

/** Log a workout you did without the watch. It becomes a manual activity in intervals.icu. */
app.post(
  '/api/log',
  route(async (req, res) => {
    const c = needIntervals();
    const log = parseLog(req.body, today());
    if (typeof log === 'string') throw new BadRequest(log);
    const created = await c.createActivity(logToActivity(log));
    // Did the watch already record this? Then that counts, unless you say it was a separate workout.
    const sameDay = await c.activities(log.date, log.date);
    const watchId = supersededLogs(sameDay, await loadKept()).get(String(created.id));
    const watch = watchId ? sameDay.find((a) => a.id === watchId) : undefined;
    res.status(201).json({ ...summary(created), ...(watch ? { hiddenBy: { id: watch.id, name: watch.name, moving_time: watch.moving_time } } : {}) });
  }),
);

/** An activity by id, or null if it's gone. */
async function findActivity(c: IntervalsClient, id: string) {
  return c.activity(id).catch((err: unknown) => {
    if (err instanceof IntervalsError && err.status === 404) return null;
    throw err;
  });
}
const isHevy = (a: ActivitySummary) => Boolean(a.external_id?.startsWith('hevy-'));
const summary = (a: ActivitySummary) => ({ id: a.id, start_date_local: a.start_date_local, type: a.type, name: a.name, moving_time: a.moving_time, icu_training_load: a.icu_training_load });

/** What a test recording shows, or null when it doesn't look like the test (or can't be read). */
async function readTest(kind: 'css' | 'run-30' | 'bike-30', id: string): Promise<Record<string, number> | null> {
  if (!client) return null;
  if (kind === 'css') return cssFromIntervals(await client.intervals(id));
  const [ivs, streams] = await Promise.all([client.intervals(id), client.streams(id)]);
  return thirtyMinTest(streams, kind, testLapStart(ivs)) as Record<string, number> | null;
}

let lastAutoLog = 0;
let autoLogging: Promise<{ saved: TestResult[]; sync?: string }> | null = null;
/**
 * Saves the results of test workouts you've done from their recordings, so you don't have to type them in.
 * Looks at test workouts from the last three weeks that have no result yet. Results you deleted aren't read
 * again; ones you corrected stay as you left them. With `throttle`, runs at most every 10 minutes (it's called
 * on page loads). Returns the results it saved.
 */
async function autoLogTests(opts: { throttle?: boolean } = {}): Promise<{ saved: TestResult[]; sync?: string }> {
  // One at a time: a second call while one is reading waits for it instead of reading (and saving) the same tests.
  if (autoLogging) return autoLogging.then(() => ({ saved: [] }));
  autoLogging = readNewTests(opts);
  try {
    return await autoLogging;
  } finally {
    autoLogging = null;
  }
}

async function readNewTests(opts: { throttle?: boolean }): Promise<{ saved: TestResult[]; sync?: string }> {
  if (!client) return { saved: [] };
  const t = today();
  const th = await thresholds();
  const data = await store.load();
  const plan = await currentPlan(th);
  const from = addDays(t, -21);
  const waiting = testsAwaiting(plan.sessions, data.tests, t, from);
  if (opts.throttle && Date.now() - lastAutoLog < 10 * 60_000) return { saved: [] };
  lastAutoLog = Date.now();
  const acts = await activities(from, t, th);
  const usual = await speeds(th);
  const used = new Set([...(data.dismissed ?? []), ...data.tests.flatMap((x) => (x.activityId ? [x.activityId] : []))]);
  // The plan's test days, each with the recording that matched it…
  const found: Array<{ kind: 'css' | 'run-30' | 'bike-30'; a: ActivitySummary }> = waiting.flatMap((s) => {
    const items = matchDay(s.date, t, plan.sessions.filter((x) => x.date === s.date), acts.filter((a) => a.start_date_local.startsWith(s.date)), usual);
    const a = items.find((it) => it.planned?.uid === s.uid)?.activity;
    return a ? [{ kind: s.kind, a }] : [];
  });
  // …and a test done on another day, from the test workout on the watch (the recording keeps its name).
  for (const a of acts) {
    const kind = testKindOf(a.name ?? '');
    const date = a.start_date_local.slice(0, 10);
    if (kind && !found.some((x) => x.a.id === a.id) && !data.tests.some((x) => x.kind === kind && x.date === date)) found.push({ kind, a });
  }
  const saved: TestResult[] = [];
  for (const { kind, a } of found) {
    if (used.has(String(a.id))) continue;
    try {
      const reading = await readTest(kind, String(a.id));
      if (!reading) continue;
      // Doesn't look like a test effort: left in the workout for you to keep or not, rather than changing your zones.
      // A threshold heart rate the effort didn't reach is left out, and the power or pace saved without it.
      const { keep, hrLeftOut, doubt } = screenReading(kind, reading, th);
      if (!keep) {
        console.warn(`Not saving the ${kind} test read from activity ${a.id}: ${doubt}`);
        continue;
      }
      if (hrLeftOut) console.warn(`Saving the ${kind} test from activity ${a.id} without its LTHR: ${hrLeftOut}`);
      const test = parseTest({ kind, date: a.start_date_local.slice(0, 10), ...keep }); // same checks as typing them in
      const added = await store.addTestOnce({ ...test, activityId: String(a.id), source: 'recording', ...(hrLeftOut ? { hrLeftOut } : {}) });
      if (added) saved.push(added);
    } catch (err) {
      console.error(`Couldn't read the ${kind} test from activity ${a.id}:`, err);
    }
  }
  if (!saved.length) return { saved };
  const sync = [await sendThresholdsQuietly(), await resyncAfterChange()].filter(Boolean).join(' ') || undefined;
  return { saved, sync };
}

/**
 * A field test's results for one date: the one you saved, and what the recording shows (when there is one).
 * Query: kind (css, run-30, bike-30), date, and activity (optional).
 */
app.get(
  '/api/test-result',
  route(async (req, res) => {
    const kind = String(req.query.kind ?? '');
    const date = String(req.query.date ?? '');
    if (!['css', 'run-30', 'bike-30'].includes(kind) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequest('kind and date are required');
    // A result not saved yet is read from the recording and saved now.
    const auto = await autoLogTests().catch((err) => (console.error('Reading test results failed:', err), { saved: [] as TestResult[] }));
    const saved = (await store.load()).tests.find((t) => t.kind === kind && t.date === date) ?? null;
    const id = req.query.activity ? String(req.query.activity) : '';
    // What the recording shows, when it isn't what's saved (you deleted the result, or it was a different day).
    const found = id && saved?.activityId !== id ? await readTest(kind as 'css' | 'run-30' | 'bike-30', id) : null;
    // Why it wasn't saved by itself, when it doesn't look like a test effort.
    const doubt = found && !saved ? (screenReading(kind as 'css' | 'run-30' | 'bike-30', found, await thresholds()).doubt ?? null) : null;
    res.json({ saved, found, doubt, justSaved: auto.saved.some((t) => t.id === saved?.id) });
  }),
);

/**
 * Edit a completed workout. One you logged here can change anything: intervals.icu can't change duration or
 * distance in place, so it's logged again with your changes and the old one deleted. One your watch recorded can
 * change sport, name, notes and effort. Hevy workouts are edited in Hevy.
 */
app.put(
  '/api/log/:id',
  route(async (req, res) => {
    const c = needIntervals();
    const a = await findActivity(c, String(req.params.id));
    if (!a) {
      res.status(404).json({ error: 'That workout is gone. Refresh and try again.' });
      return;
    }
    if (isHevy(a)) throw new BadRequest('Edit it in Hevy; the dashboard follows.');
    if (a.source === 'MANUAL') {
      const log = parseLog(req.body, today());
      if (typeof log === 'string') throw new BadRequest(log);
      const created = await c.createActivity(logToActivity(log));
      await c.deleteActivity(String(a.id));
      await carryKept(String(a.id), String(created.id));
      res.json(summary(created));
      return;
    }
    const edit = parseActivityEdit(req.body);
    if (typeof edit === 'string') throw new BadRequest(edit);
    const updated = await c.updateActivity(String(a.id), {
      ...(edit.sport ? { type: edit.sport } : {}),
      ...(edit.name ? { name: edit.name } : {}),
      ...(edit.notes != null ? { description: edit.notes } : {}),
      ...(edit.rpe !== undefined ? { icu_rpe: edit.rpe ?? undefined } : {}),
    });
    res.json(summary(updated));
  }),
);

/** Say a hand log is a separate workout from the one your watch recorded that day (keep: true), or the same. */
app.post(
  '/api/log/:id/keep',
  route(async (req, res) => {
    const keep = (req.body as { keep?: unknown } | null)?.keep;
    if (typeof keep !== 'boolean') throw new BadRequest('keep must be true or false');
    await setKept(String(req.params.id), keep);
    res.status(204).end();
  }),
);

/**
 * Remove a recording from the dashboard (remove: true), or bring it back. It stays in Garmin and intervals.icu:
 * this only stops it counting towards workouts, weekly totals and fitness.
 */
app.post(
  '/api/activities/:id/remove',
  route(async (req, res) => {
    const remove = (req.body as { remove?: unknown } | null)?.remove;
    if (typeof remove !== 'boolean') throw new BadRequest('remove must be true or false');
    const id = String(req.params.id);
    const all = await loadRemoved();
    if (remove) {
      const c = needIntervals();
      const a = await findActivity(c, id);
      if (!a) {
        res.status(404).json({ error: 'That workout is already gone.' });
        return;
      }
      all[id] = { id, date: a.start_date_local.slice(0, 10), type: a.type, name: a.name, moving_time: a.moving_time, at: new Date().toISOString() };
    } else delete all[id];
    await setJSON('removed-recordings', all);
    speedCache = null;
    res.status(204).end();
  }),
);

app.get(
  '/api/activities/removed',
  route(async (_req, res) => {
    res.json(Object.values(await loadRemoved()).sort((a, b) => b.date.localeCompare(a.date)));
  }),
);

/** Delete a workout you logged here. Watch activities and Hevy imports can't be deleted from the dashboard. */
app.delete(
  '/api/log/:id',
  route(async (req, res) => {
    const c = needIntervals();
    const a = await findActivity(c, String(req.params.id));
    if (!a) {
      res.status(404).json({ error: 'That workout is already gone.' });
      return;
    }
    if (a.source !== 'MANUAL' || isHevy(a)) throw new BadRequest(isHevy(a) ? 'Delete it in Hevy; the dashboard follows.' : 'Only workouts logged here can be deleted here.');
    await c.deleteActivity(String(a.id));
    await setKept(String(a.id), false);
    res.status(204).end();
  }),
);

/** Upcoming strength workouts carry your suggested weights: after new Hevy data, send them again. */
async function weightsResync(): Promise<string | undefined> {
  const m = await resyncAfterChange();
  return m?.startsWith('Synced') ? 'Upcoming strength workouts now have your latest weights.' : m;
}
const afterHevy = async (r: HevySyncResult | null) => {
  if (r && !r.skipped && r.added + r.updated + r.removed + r.onWatch > 0) await weightsResync();
  return r;
};

/** Status, plus what to paste into Hevy for its webhook (hosted only: Hevy can't reach your Mac). */
app.get(
  '/api/hevy',
  route(async (req, res) => {
    const s = await hevyStatus();
    res.json({ ...s, webhook: s.connected && hosted() ? { url: `${siteUrl(req)}/api/hevy/webhook`, token: hevyWebhookToken() } : null });
  }),
);

/** Keeps work going after the response on Vercel (what @vercel/functions' waitUntil does). Elsewhere the server stays up anyway. */
function afterResponse(work: Promise<unknown>): void {
  type Ctx = { get?: () => { waitUntil?: (p: Promise<unknown>) => void } | undefined };
  (globalThis as Record<symbol, Ctx | undefined>)[Symbol.for('@vercel/request-context')]?.get?.()?.waitUntil?.(work);
}

/**
 * Hevy calls this each time you save a workout ({"workoutId": …}, set up at developers.hevy.com), so it shows here
 * within seconds. Hevy wants a 200 within 5 seconds or it retries, then drops the webhook: answer 200 once the token
 * checks out, even if the sync is slow or fails (that's recorded in Hevy's status, and the next sync catches up).
 */
app.post(
  '/api/hevy/webhook',
  route(async (req, res) => {
    if (!validHevyWebhook(req)) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const sync = syncHevy(client, { timeZone: TZ, force: true, webhook: true }).then(afterHevy).catch((err: Error) => console.error(`Hevy webhook sync failed: ${err.message}`));
    afterResponse(sync);
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([sync, new Promise((r) => (timer = setTimeout(r, 4000)))]);
    clearTimeout(timer);
    res.status(200).json({ ok: true });
  }),
);

/** Connect Hevy with an API key (checked first), then import. The key is never sent back. */
app.put(
  '/api/hevy',
  route(async (req, res) => {
    const key = (req.body as { apiKey?: unknown } | null)?.apiKey;
    if (typeof key !== 'string' || !/^[\w-]{8,100}$/.test(key.trim())) throw new BadRequest("That doesn't look like a Hevy API key.");
    await checkHevyKey(key.trim());
    await saveHevyKey(key.trim());
    const result = await afterHevy(await syncHevy(client, { timeZone: TZ, force: true }));
    res.json({ ...(await hevyStatus()), result });
  }),
);

/** Disconnect. Workouts already imported stay. */
app.delete(
  '/api/hevy',
  route(async (_req, res) => {
    await saveHevyKey(null);
    res.json(await hevyStatus());
  }),
);

/** Workouts from a Hevy export (read in the browser, from the start of the plan) → intervals.icu. */
app.post(
  '/api/hevy/import',
  route(async (req, res) => {
    const b = req.body as { workouts?: unknown; through?: unknown } | null;
    if (!validDay(b?.through) || !validExportedWorkouts(b?.workouts)) throw new BadRequest("Those workouts aren't valid. Try exporting from Hevy again.");
    const r = await importHevyExport(client, b.workouts, b.through, TZ);
    res.json({ message: [r.message, await weightsResync()].filter(Boolean).join(' ') });
  }),
);

/** Pull new Hevy workouts. Opening the dashboard calls this; without force it runs at most every 10 minutes. */
app.post(
  '/api/hevy/sync',
  route(async (req, res) => {
    const force = Boolean((req.body as { force?: unknown } | null)?.force);
    res.json(await afterHevy(await syncHevy(client, { timeZone: TZ, force })));
  }),
);

/** Your share link and its options (Settings). */
app.get('/api/share', route(async (req, res) => res.json(shareInfo(req, await loadShare()))));

/** Turn sharing on, or make a new link (the old one stops working). Body: { showTimes?, showDone? }. */
app.post(
  '/api/share',
  route(async (req, res) => {
    const s: ShareSettings = { token: newShareToken(), createdAt: new Date().toISOString(), ...shareOptions(req.body, await loadShare()) };
    await saveShare(s);
    res.json(shareInfo(req, s));
  }),
);

/** Change what the link shows, keeping the same link. */
app.put(
  '/api/share',
  route(async (req, res) => {
    const prev = await loadShare();
    if (!prev) throw new BadRequest('Sharing is off');
    const s: ShareSettings = { token: prev.token, createdAt: prev.createdAt, ...shareOptions(req.body, prev) };
    await saveShare(s);
    res.json(shareInfo(req, s));
  }),
);

/** Stop sharing: the link stops working. */
app.delete(
  '/api/share',
  route(async (_req, res) => {
    await saveShare(null);
    res.status(204).end();
  }),
);

/** Public: checks the link's token, and marks the response private and not for search engines. */
const shared = (fn: (s: ShareSettings, req: Request) => Promise<unknown>) =>
  route(async (req, res) => {
    const s = await sharedBy(req.params.token);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (!s) {
      res.status(404).json({ error: 'This link has been turned off. Ask for a new one.' });
      return;
    }
    res.json(await fn(s, req));
  });

const publicDay = (d: CalDay, s: ShareSettings) => ({ date: d.date, items: publicItems(d.items, s), skipped: [], race: d.race });
/** Outline only: totals from the planned workouts alone, so nothing you did shows. */
const publicSummary = <T,>(days: ReturnType<typeof publicDay>[], s: ShareSettings, own: T) => (s.showDone === false ? summarizeWeek(days.flatMap((d) => d.items)) : own);

app.get(
  '/api/shared/:token',
  shared(async (s) => {
    const t = today();
    // The plan's shape for the page to draw its weeks; nothing personal (no name, goal or extras).
    const plan: Profile = { race: { ...PROFILE.race, goal: undefined }, start: PROFILE.start, hours: PROFILE.hours, timeZone: PROFILE.timeZone, weeks: PROFILE.weeks, testWeeks: PROFILE.testWeeks, bigDayWeeks: PROFILE.bigDayWeeks, halfRehearsal: PROFILE.halfRehearsal };
    return { profile: plan, showTimes: s.showTimes, showDone: s.showDone !== false, today: t, raceDate: RACE_DATE, planStart: PLAN_START, daysToRace: daysBetween(t, RACE_DATE), currentWeek: weekForDate(t), weeks: PLAN_WEEKS };
  }),
);
/** The season overview: planned weeks, and (unless it's outline only) the hours done. */
app.get(
  '/api/shared/:token/season',
  shared(async (s) => {
    const rows = await seasonRows();
    return s.showDone === false ? rows.map((r) => ({ ...r, swim: 0, bike: 0, run: 0, other: 0, completedHours: 0, completedTss: 0 })) : rows;
  }),
);
app.get(
  '/api/shared/:token/week/:week',
  shared(async (s, req) => {
    const v = await weekView(Number(req.params.week));
    const days = v.days.map((d) => publicDay(d, s));
    return { ...v, days, summary: publicSummary(days, s, v.summary) };
  }),
);
app.get(
  '/api/shared/:token/month/:ym',
  shared(async (s, req) => {
    const v = await monthView(String(req.params.ym));
    const rows = v.rows.map((r) => {
      const days = r.days.map((d) => publicDay(d, s));
      return { ...r, days, summary: publicSummary(days, s, r.summary) };
    });
    const inMonth = rows.flatMap((r) => r.days).filter((d) => d.date.startsWith(v.month));
    return { ...v, rows, summary: publicSummary(inMonth, s, v.summary) };
  }),
);

// ---------- overview ----------

app.get(
  '/api/status',
  route(async (_req, res) => {
    const t = today();
    const athleteName = client ? (await client.athlete()).name : undefined;
    res.json({ mode: client ? 'live' : 'demo', athleteName, today: t, raceDate: RACE_DATE, planStart: PLAN_START, daysToRace: daysBetween(t, RACE_DATE), currentWeek: weekForDate(t), weeks: PLAN_WEEKS, syncDue: await syncDue() });
  }),
);

/**
 * A copy deployed without CRON_SECRET has no daily sync job; the dashboard then syncs when it's opened, at most
 * once every 20 hours.
 */
async function syncDue(): Promise<boolean> {
  if (!hosted() || process.env.CRON_SECRET || !client || !profile) return false;
  const last = (await loadSyncState()).lastRun;
  return !last || Date.now() - new Date(last).getTime() > 20 * 3600_000;
}

// ---------- whose dashboard: profile and connections ----------

/** Where a key comes from: a server setting (can't be changed here), saved at setup, or not set. */
const keyFrom = (env: string | undefined, saved: string | undefined) => (env?.trim() ? 'env' : saved ? 'saved' : null);

/** The profile the plan is built from (null: set up first), and which keys are set. Never the keys themselves. */
app.get(
  '/api/profile',
  route(async (_req, res) => {
    const s = await loadSecrets();
    res.json({
      profile,
      connections: { intervals: keyFrom(process.env.INTERVALS_API_KEY, s.intervalsApiKey), anthropic: keyFrom(process.env.ANTHROPIC_API_KEY, s.anthropicKey) },
    });
  }),
);

/** Setup, or a new race: the race, the start, the hours. A new race (or new hours) gets a new plan; your extras stay. */
app.put(
  '/api/profile',
  route(async (req, res) => {
    const b = (req.body ?? {}) as Partial<Profile>;
    if (!b.race || typeof b.race !== 'object' || !b.hours || typeof b.hours !== 'object') throw new BadRequest('Send the race and the hours.');
    const race = { name: String(b.race.name ?? '').trim().slice(0, 60), place: String(b.race.place ?? '').trim().slice(0, 60) || undefined, date: String(b.race.date ?? ''), distance: b.race.distance as Profile['race']['distance'] };
    const hours = { start: Number(b.hours.start), peak: Number(b.hours.peak) };
    const a = b.about && typeof b.about === 'object' ? b.about : undefined;
    const about: About | undefined = a
      ? { experience: a.experience, goal: a.goal, ...(a.goal === 'time' ? { targetTime: String(a.targetTime ?? '').trim() } : {}) }
      : profile?.about;
    const next = withSetup(profile, {
      name: typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 40) : profile?.name,
      race: { ...race, goal: race.name === profile?.race.name ? profile?.race.goal : undefined },
      start: String(b.start ?? ''),
      hours,
      timeZone: typeof b.timeZone === 'string' ? b.timeZone : (profile?.timeZone ?? DEFAULT_TIME_ZONE),
      about,
    });
    const problem = profileProblem(next);
    if (problem) throw new BadRequest(problem);
    await saveProfile(next);
    await useProfile();
    res.json({ profile, sync: await resyncAfterChange() });
  }),
);

/** intervals.icu and Claude keys, saved on the server. An empty value removes a saved key. The intervals.icu key is checked first. */
app.put(
  '/api/connections',
  route(async (req, res) => {
    const b = (req.body ?? {}) as { intervalsApiKey?: unknown; athleteId?: unknown; anthropicKey?: unknown };
    const text = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);
    const intervalsApiKey = text(b.intervalsApiKey);
    const athleteId = text(b.athleteId, 20);
    let athlete: string | undefined;
    if (intervalsApiKey) {
      if (process.env.INTERVALS_API_KEY) throw new BadRequest('This copy uses the server’s intervals.icu key (INTERVALS_API_KEY).');
      if (athleteId && !/^i?\d+$/.test(athleteId)) throw new BadRequest('The athlete ID looks like i123456.');
      try {
        athlete = (await new IntervalsClient(intervalsApiKey, athleteId || '0', true).athlete()).name ?? 'connected';
      } catch (err) {
        if (err instanceof IntervalsError && (err.status === 401 || err.status === 403 || err.status === 404)) throw new BadRequest('intervals.icu didn’t accept that key.');
        throw err;
      }
    }
    await saveSecrets({
      ...(intervalsApiKey !== undefined ? { intervalsApiKey, athleteId: intervalsApiKey ? athleteId : '' } : {}),
      ...(b.anthropicKey !== undefined ? { anthropicKey: text(b.anthropicKey) } : {}),
    });
    await useProfile();
    res.json({ athlete, sync: intervalsApiKey && profile ? await resyncAfterChange() : undefined });
  }),
);

/** Everything the top of the dashboard needs: PMC (history + projection), readiness, this week, time in zones. */
app.get(
  '/api/dashboard',
  route(async (req, res) => {
    await autoLogTests({ throttle: true }).catch((err) => console.error('Reading test results failed:', err));
    const t = today();
    const th = await thresholds();
    const historyDays = Math.min(365, Math.max(42, Number(req.query.days) || 120));
    const warmup = 180; // CTL needs about four 42-day time constants of history to settle
    const from = addDays(t, -(historyDays + warmup));
    const acts = await activities(from, t, th);
    const actual = new Map<string, number>();
    for (const a of acts) {
      const d = a.start_date_local.slice(0, 10);
      actual.set(d, (actual.get(d) ?? 0) + (a.icu_training_load ?? 0));
    }
    const end = t < RACE_DATE ? RACE_DATE : t;
    const plan = await currentPlan(th);
    const marked = await loadMarked();
    // A workout you marked done counts in full: add whatever load its recording is short of the plan.
    for (const date of new Set(plan.sessions.filter((s) => marked.has(s.uid) && s.date >= from && s.date <= t).map((s) => s.date))) {
      const items = matchDay(date, t, plan.sessions.filter((s) => s.date === date), acts.filter((a) => a.start_date_local.startsWith(date)), {}, marked);
      const extra = items.reduce((sum, it) => sum + markedTopUp(it).tss, 0);
      if (extra) actual.set(date, (actual.get(date) ?? 0) + extra);
    }
    const pmc = computePmc({ from, to: end, actual, planned: plannedTssByDate(plan, th), projectFrom: t }).slice(warmup);
    const todayRow = pmc.find((d) => d.date === t) ?? null;

    const well = await wellness(addDays(t, -60), t);

    // Load spikes: this week (done plus still planned) against the 4 weeks before, overall and per sport.
    const pw = weekForDate(t);
    const monday = mondayOf(t);
    const loadSport = (type: string) => {
      const s = sportOf(type);
      return s === 'Swim' || s === 'Ride' || s === 'Run' ? s : null;
    };
    const load = loadChecks(
      t,
      acts.filter((a) => a.start_date_local.slice(0, 10) >= addDays(monday, -28)).map((a): LoadEntry => ({ date: a.start_date_local.slice(0, 10), sport: loadSport(a.type), mins: (a.moving_time ?? 0) / 60, tss: a.icu_training_load ?? 0 })),
      plan.sessions.filter((s) => s.date >= monday && s.date <= addDays(monday, 6)).map((s): LoadEntry => ({ date: s.date, sport: loadSport(s.sport), mins: s.movingTimeSec / 60, tss: s.tss ?? 0 })),
    );
    const readiness = assessReadiness(todayRow, well, [...load.flags, ...healthFlags(await loadHealth(), t, th)]);

    // This week (Mon–Sun) with compliance.
    const usual = typicalSpeeds(acts.filter((a) => a.start_date_local.slice(0, 10) > addDays(t, -56)));
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(monday, i);
      const items = matchDay(date, t, plan.sessions.filter((s) => s.date === date), acts.filter((a) => a.start_date_local.startsWith(date)), usual, marked);
      return { date, items };
    });

    // Time in heart-rate zones over the last 28 days, by sport.
    const zones: Record<string, number[]> = {};
    for (const a of acts.filter((x) => x.start_date_local.slice(0, 10) > addDays(t, -28))) {
      if (!a.icu_hr_zone_times?.length) continue;
      const arr = (zones[sportOf(a.type) ?? 'Other'] ??= []);
      a.icu_hr_zone_times.forEach((secs, i) => (arr[i] = (arr[i] ?? 0) + secs));
    }

    res.json({
      today: t,
      pmc,
      readiness,
      raceDay: pmc.find((d) => d.date === RACE_DATE) ?? null,
      wellness: well,
      week: { number: pw?.week ?? null, phase: pw?.phase ?? null, kind: pw?.kind ?? null, days, summary: summarizeWeek(days.flatMap((d) => d.items)) },
      timeInZones: zones,
      load: load.rows,
    });
  }),
);

/** Calendar days from `from` to `to`: planned workouts matched with completed activities, skipped workouts, races. */
async function calendarDays(from: string, to: string) {
  const t = today();
  const th = await thresholds();
  const plan = await currentPlan(th);
  const trips = await store.trips();
  const acts = from <= t ? await activities(from, to < t ? to : t, th) : [];
  const usual = from <= t ? await speeds(th) : {};
  const marked = from <= t ? await loadMarked() : new Set<string>();
  const days = Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => {
    const date = addDays(from, i);
    const items = matchDay(date, t, plan.sessions.filter((s) => s.date === date), acts.filter((a) => a.start_date_local.startsWith(date)), usual, marked);
    const race = plan.races.find((r) => r.date === date);
    const trip = tripOn(trips, date);
    // Workouts a trip took out aren't listed as removed: the trip itself is shown on the day instead.
    return {
      date,
      items,
      skipped: plan.skipped.filter((s) => s.date === date && !s.away),
      race: race ? { ...race, tss: estimatedRaceTss(raceDistance(race.priority), th) } : undefined,
      trip: trip ? { name: trip.name, kind: trip.kind } : undefined,
    };
  });
  return { plan, days };
}
type CalDay = Awaited<ReturnType<typeof calendarDays>>['days'][number];

/** The plan week (or week 0) starting on a Monday, if there is one. */
const planWeekAt = (monday: string) => (monday === WEEK_ZERO.start ? WEEK_ZERO : PLAN_WEEKS.find((w) => w.start === monday) ?? null);

/** One plan week as a calendar: planned workouts, completed activities, compliance, weekly summary. */
async function weekView(n: number) {
  // Week 0 is the week before the plan starts, for workouts moved earlier.
  if (!Number.isInteger(n) || n < 0 || n > PLAN_WEEKS.length) throw new BadRequest('Unknown week');
  const week = n === 0 ? WEEK_ZERO : PLAN_WEEKS[n - 1]!;
  const end = addDays(week.start, 6);
  const { plan, days } = await calendarDays(week.start, end);
  return { week, plannedHours: enduranceHours(plan.sessions.filter((s) => inRange(s, week.start, end))), days, summary: summarizeWeek(days.flatMap((d) => d.items)) };
}


/** A calendar month ("2027-03") as full Monday-to-Sunday weeks, with a summary per week and for the month itself. */
async function monthView(ym: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym) || ym < WEEK_ZERO.start.slice(0, 7) || ym > RACE_DATE.slice(0, 7)) throw new BadRequest('Unknown month');
  const first = `${ym}-01`;
  const last = addDays(`${addDays(first, 31).slice(0, 7)}-01`, -1);
  const from = mondayOf(first);
  const to = addDays(mondayOf(last), 6);
  const { days } = await calendarDays(from, to);
  const rows = Array.from({ length: days.length / 7 }, (_, i) => {
    const list = days.slice(i * 7, i * 7 + 7);
    return { start: list[0]!.date, week: planWeekAt(list[0]!.date), days: list, summary: summarizeWeek(list.flatMap((d) => d.items)) };
  });
  const inMonth = days.filter((d) => d.date.startsWith(ym));
  return { month: ym, rows, summary: summarizeWeek(inMonth.flatMap((d) => d.items)) };
}

// ---------- strength ----------

/** Strength tab: this phase, sessions planned vs done for the last 12 weeks, every strength workout from then to two weeks ahead, and the next one. */
app.get(
  '/api/strength',
  route(async (_req, res) => {
    const t = today();
    const monday = mondayOf(t);
    const first = addDays(monday, -7 * 11) < WEEK_ZERO.start ? WEEK_ZERO.start : addDays(monday, -7 * 11);
    const { days } = await calendarDays(first, addDays(monday, 13));
    const lifting = (it: DayItem) => it.planned?.sport === 'WeightTraining' || (it.activity != null && sportOf(it.activity.type) === 'WeightTraining');
    const done = (it: DayItem) => Boolean(it.activity || it.markedDone);
    const weeks = Array.from({ length: daysBetween(first, monday) / 7 + 1 }, (_, i) => {
      const start = addDays(first, i * 7);
      const pw = weekForDate(start);
      const items = days.filter((d) => d.date >= start && d.date < addDays(start, 7) && d.date <= t).flatMap((d) => d.items.filter(lifting));
      const planned = days.filter((d) => d.date >= start && d.date < addDays(start, 7)).flatMap((d) => d.items.filter((it) => it.planned?.sport === 'WeightTraining'));
      return {
        start,
        week: pw?.week ?? null,
        phase: pw ? PHASE_INFO[strengthPhase(pw)].name : null,
        planned: planned.length,
        done: items.filter((it) => it.planned && done(it)).length,
        extra: items.filter((it) => !it.planned).length,
      };
    }).filter((w) => w.week || w.planned || w.extra);
    const strengthDays = days.map((d) => ({ date: d.date, items: d.items.filter(lifting) })).filter((d) => d.items.length);
    const next = days.flatMap((d) => (d.date >= t ? d.items.filter((it) => it.planned?.sport === 'WeightTraining' && !done(it)).map((it) => ({ date: d.date, item: it })) : []))[0] ?? null;
    const pw = weekForDate(t);
    res.json({ today: t, phase: pw ? { ...PHASE_INFO[strengthPhase(pw)], key: strengthPhase(pw), planPhase: pw.phase } : null, weeks, days: strengthDays, next });
  }),
);

app.get('/api/calendar/month/:ym', route(async (req, res) => res.json(await monthView(String(req.params.ym)))));
app.get('/api/calendar/:week', route(async (req, res) => res.json(await weekView(Number(req.params.week)))));

/** The season (Annual Training Plan): planned and completed hours and TSS for every week. */
/** Every week of the season: planned hours and load by sport, and what was done. */
async function seasonRows() {
  const t = today();
  const th = await thresholds();
  const plan = await currentPlan(th);
  const planned = new Map(
    PLAN_WEEKS.map((w) => {
      const end = addDays(w.start, 6);
      const list = plan.sessions.filter((s) => inRange(s, w.start, end));
      const tss = list.reduce((a, x) => a + (x.tss ?? 0), 0) + plan.races.filter((r) => inRange(r, w.start, end)).reduce((a, r) => a + estimatedRaceTss(raceDistance(r.priority), th), 0);
      const by = (sport: string) => enduranceHours(list.filter((s) => s.sport === sport));
      return [w.week, { hours: enduranceHours(list), tss, swim: by('Swim'), bike: by('Ride'), run: by('Run') }] as const;
    }),
  );
  const newest = t < RACE_DATE ? t : RACE_DATE;
  const acts = newest >= PLAN_START ? await activities(PLAN_START, newest, th) : [];
  return seasonWeeks(acts, planned);
}

app.get(
  '/api/season',
  route(async (_req, res) => {
    res.json(await seasonRows());
  }),
);

// ---------- athlete, tests, settings ----------

app.get(
  '/api/athlete',
  route(async (_req, res) => {
    await autoLogTests({ throttle: true }).catch((err) => console.error('Reading test results failed:', err));
    const data = await store.load();
    const th = currentThresholds(data.tests, data.settings);
    res.json({ ...data, thresholds: th, zones: zoneTables(th) });
  }),
);

function parseTest(body: unknown): NewTestResult {
  const b = (body ?? {}) as Record<string, unknown>;
  const date = String(b.date ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequest('date must be YYYY-MM-DD');
  const num = (k: string, lo: number, hi: number, optional = false): number | undefined => {
    if (optional && (b[k] == null || b[k] === '')) return undefined;
    const v = Number(b[k]);
    if (!Number.isFinite(v) || v < lo || v > hi) throw new BadRequest(`${k} must be between ${lo} and ${hi}`);
    return v;
  };
  switch (b.kind) {
    case 'css': {
      const t400 = num('t400', 120, 1800)!;
      const t200 = num('t200', 60, 900)!;
      try {
        cssFromTimes(t400, t200);
      } catch (e) {
        throw new BadRequest((e as Error).message);
      }
      return { date, kind: 'css', t400, t200 };
    }
    case 'bike-30': {
      const avgHrLast20 = num('avgHrLast20', 90, 220, true);
      const avgPower30 = num('avgPower30', 50, 600, true);
      if (avgHrLast20 == null && avgPower30 == null) throw new BadRequest('Enter heart rate, power, or both');
      return { date, kind: 'bike-30', ...(avgHrLast20 != null ? { avgHrLast20 } : {}), ...(avgPower30 != null ? { avgPower30 } : {}) };
    }
    case 'run-30': {
      const avgHrLast20 = num('avgHrLast20', 90, 220, true);
      const distanceKm = num('distanceKm', 2, 12, true);
      if (avgHrLast20 == null && distanceKm == null) throw new BadRequest('Enter heart rate, distance, or both');
      return { date, kind: 'run-30', ...(avgHrLast20 != null ? { avgHrLast20 } : {}), ...(distanceKm != null ? { distanceKm } : {}) };
    }
    case 'ftp-20':
      return { date, kind: 'ftp-20', avgPower20: num('avgPower20', 50, 600)! };
    default:
      throw new BadRequest('kind must be css, bike-30, run-30 or ftp-20');
  }
}

app.post(
  '/api/tests',
  route(async (req, res) => {
    const test = parseTest(req.body);
    // ?replace=<id>: this result takes the place of one you saved before (e.g. corrected numbers).
    const replace = req.query.replace ? String(req.query.replace) : undefined;
    const prev = replace ? (await store.load()).tests.find((t) => t.id === replace) : undefined;
    const saved = await store.addTest(prev?.activityId ? { ...test, activityId: prev.activityId } : test, replace);
    // New LTHR/FTP go to intervals.icu too, so the %LTHR targets on your watch use them.
    const sent = await sendThresholdsQuietly();
    res.status(201).json({ ...saved, sync: [sent, await resyncAfterChange()].filter(Boolean).join(' ') || undefined });
  }),
);

app.delete(
  '/api/tests/:id',
  route(async (req, res) => {
    const ok = Boolean(await store.deleteTest(String(req.params.id)));
    if (ok) {
      await sendThresholdsQuietly();
      await resyncAfterChange();
    }
    res.status(ok ? 204 : 404).end();
  }),
);

app.put(
  '/api/settings',
  route(async (req, res) => {
    const body = (req.body ?? {}) as { bikeTarget?: unknown; schedule?: unknown; trips?: unknown };
    const patch: { bikeTarget?: 'power' | 'hr'; schedule?: SchedulePrefs; trips?: Trip[] } = {};
    if (body.bikeTarget !== undefined) {
      if (body.bikeTarget !== 'power' && body.bikeTarget !== 'hr') throw new BadRequest('bikeTarget must be "power" or "hr"');
      patch.bikeTarget = body.bikeTarget;
    }
    if (body.schedule !== undefined) {
      const sched = { ...DEFAULT_SCHEDULE, ...(body.schedule as Partial<SchedulePrefs>) };
      const problem = validSchedule(sched);
      if (problem) throw new BadRequest(problem);
      patch.schedule = { ...sched, workDays: [...new Set(sched.workDays)].sort() };
    }
    if (body.trips !== undefined) {
      if (!Array.isArray(body.trips) || body.trips.length > 50) throw new BadRequest('trips must be a list of up to 50 trips');
      patch.trips = (body.trips as Array<Partial<Trip>>).map((t) => {
        const problem = validateTrip(t);
        if (problem) throw new BadRequest(problem);
        return { id: typeof t.id === 'string' && t.id ? t.id : randomUUID(), name: t.name!.trim(), from: t.from!, to: t.to!, kind: t.kind! };
      }).sort((a, b) => a.from.localeCompare(b.from));
    }
    const settings = await store.updateSettings(patch);
    res.json({ ...settings, sync: await resyncAfterChange() });
  }),
);

// ---------- plan & sync ----------

app.get(
  '/api/plan/week/:week',
  route(async (req, res) => {
    const n = Number(req.params.week);
    if (!Number.isInteger(n) || n < 1 || n > PLAN_WEEKS.length) throw new BadRequest('Unknown week');
    const week = PLAN_WEEKS[n - 1]!;
    const end = addDays(week.start, 6);
    const plan = await currentPlan(await thresholds());
    const sessions = plan.sessions.filter((s) => inRange(s, week.start, end));
    res.json({ week, sessions, race: plan.races.find((r) => inRange(r, week.start, end)), plannedHours: enduranceHours(sessions) });
  }),
);

app.post(
  '/api/plan/push',
  route(async (req, res) => {
    const { from, to } = weekRange(req.body);
    const th = await thresholds();
    const edits = await loadEdits();
    const range = { from: PLAN_WEEKS[from - 1]!.start, to: addDays(PLAN_WEEKS[to - 1]!.start, 6) };
    const events = upcomingEvents(th, edits, range, await store.trips());
    if (!client) {
      res.json({ dryRun: true, count: events.length, events });
      return;
    }
    // Update what's already there in place instead of adding duplicates.
    const remote = matchRemote(await client.events(addDays(range.from, -30), addDays(range.to, 120)), effectivePlan(th, edits, undefined, await store.trips()));
    const saved = await client.upsertEvents(events.map((e) => withRemoteUid(e, remote)));
    res.json({ dryRun: false, count: saved.length });
  }),
);

app.post(
  '/api/plan/remove',
  route(async (req, res) => {
    const { from, to } = weekRange(req.body);
    if (!client) {
      res.json({ dryRun: true, removed: 0 });
      return;
    }
    const events = await client.events(PLAN_WEEKS[from - 1]!.start, addDays(PLAN_WEEKS[to - 1]!.start, 6));
    // Only touch events this tool created; anything you added yourself stays.
    const ours = events.filter((e) => ourId(e)).map((e) => e.id);
    if (ours.length) await client.deleteEvents(ours);
    res.json({ dryRun: false, removed: ours.length });
  }),
);

// ---------- your changes to planned workouts ----------

/** Mark a planned workout done (or undo it). It counts in full; the recording matched to it isn't touched. Body: { done }. */
app.post(
  '/api/sessions/:uid/done',
  route(async (req, res) => {
    const uid = String(req.params.uid);
    const s = (await currentPlan(await thresholds())).sessions.find((x) => x.uid === uid);
    if (!s) throw new BadRequest('Unknown workout');
    const done = (req.body as { done?: unknown } | undefined)?.done;
    if (typeof done !== 'boolean') throw new BadRequest('done must be true or false');
    if (done && s.date > today()) throw new BadRequest("That workout is still to come: mark it done on the day or after");
    await setMarked(uid, done);
    res.status(204).end();
  }),
);

/** Move, retime, resize, make easy, skip or annotate one workout. Body: any of date, start, mins, easy, skip, note (null clears). */
app.put(
  '/api/sessions/:uid',
  route(async (req, res) => {
    const uid = String(req.params.uid);
    const th = await thresholds();
    const edits = await loadEdits();
    // A workout you added is measured against how you added it; the plan's against the plan.
    const add = edits[uid]?.add;
    const base = effectivePlan(th, add ? { [uid]: { add } } : {}).sessions.find((s) => s.uid === uid);
    if (!base) throw new BadRequest('Unknown workout');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: EditPatch = {};
    for (const k of ['date', 'start', 'mins', 'easy', 'skip', 'note'] as const) if (k in body) (patch as Record<string, unknown>)[k] = body[k];
    const problem = validatePatch(patch);
    if (problem) throw new BadRequest(problem);
    if (patch.easy && !base.canEasy) throw new BadRequest('This workout is already easy');
    edits[uid] = { ...mergeEdit(edits[uid], patch, { date: base.date, mins: Math.round(base.movingTimeSec / 60) }), pending: true, source: 'dashboard', updatedAt: new Date().toISOString() };
    await saveEdits(edits);
    const sync = await resyncAfterChange();
    const plan = await currentPlan(th);
    res.json({ session: [...plan.sessions, ...plan.skipped].find((s) => s.uid === uid), sync });
  }),
);

/** What you can add on a day for one sport: ?date=YYYY-MM-DD&sport=Swim|Ride|Run|WeightTraining. */
app.get(
  '/api/sessions/options',
  route(async (req, res) => {
    const date = String(req.query.date ?? '');
    const sport = String(req.query.sport ?? '');
    if (!['Swim', 'Ride', 'Run', 'WeightTraining'].includes(sport)) throw new BadRequest('sport must be Swim, Ride, Run or WeightTraining');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequest('date must be YYYY-MM-DD');
    const th = await thresholds();
    const [edits, prefs] = await Promise.all([loadEdits(), schedulePrefs()]);
    const now = date === today() ? nowMinutes() : null;
    res.json(addOptions(date, sport as Sport, th).map((o) => ({ ...o, time: addTime(th, edits, prefs, { kind: o.kind, date, mins: o.mins }, now) })));
  }),
);

/** Add a workout of your own to a day. Body: { kind, date, mins, start? }. It's sent to intervals.icu and your watch like the plan's. */
app.post(
  '/api/sessions',
  route(async (req, res) => {
    const body = (req.body ?? {}) as { kind?: unknown; date?: unknown; mins?: unknown; start?: unknown };
    const problem = validateAdd(body);
    if (problem) throw new BadRequest(problem);
    const add = { kind: body.kind as AddKind, date: body.date as string, mins: body.mins as number };
    const edits = await loadEdits();
    const uid = addedUid(add.date, add.kind, edits);
    // Without a time, it's placed around your working hours like the plan's workouts.
    edits[uid] = { add, ...(typeof body.start === 'string' ? { start: body.start } : {}), pending: true, source: 'dashboard', updatedAt: new Date().toISOString() };
    await saveEdits(edits);
    const sync = await resyncAfterChange();
    const plan = await currentPlan(await thresholds());
    res.json({ session: plan.sessions.find((s) => s.uid === uid), sync });
  }),
);

/** Undo every change to one workout: back to the plan. A workout you added is deleted. */
app.delete(
  '/api/sessions/:uid/edits',
  route(async (req, res) => {
    const uid = String(req.params.uid);
    const edits = await loadEdits();
    if (!edits[uid]) {
      res.status(204).end();
      return;
    }
    // Gone from the plan, so the next sync takes it off intervals.icu and your watch.
    if (edits[uid]!.add) delete edits[uid];
    else edits[uid] = { pending: true, source: 'dashboard', updatedAt: new Date().toISOString() };
    await saveEdits(edits);
    res.json({ sync: await resyncAfterChange() });
  }),
);

/** Every workout you've changed, for the Settings list. */
app.get(
  '/api/edits',
  route(async (_req, res) => {
    const edits = await loadEdits();
    const plan = await currentPlan(await thresholds());
    const list = [...plan.sessions, ...plan.skipped]
      .filter((s) => edits[s.uid] && (edits[s.uid]!.add || edits[s.uid]!.date || edits[s.uid]!.start || edits[s.uid]!.mins || edits[s.uid]!.easy || edits[s.uid]!.skip || edits[s.uid]!.note))
      .map((s) => ({ session: s, edit: edits[s.uid] }))
      .sort((a, b) => a.session.date.localeCompare(b.session.date));
    res.json(list);
  }),
);

/**
 * Sends your latest LTHR, FTP and CSS to intervals.icu's sport settings (which turn %LTHR targets into heart rates
 * and set how each activity's load is worked out). With a CSS, swim load comes from pace (sTSS) instead of
 * wrist heart rate, which is unreliable in the pool. intervals.icu applies new settings to new activities.
 */
async function sendThresholds(th: Thresholds): Promise<string[]> {
  if (!client) return [];
  const done: string[] = [];
  if (th.runLthr) {
    await client.updateSportSettings('Run', { lthr: th.runLthr });
    done.push(`Run LTHR ${th.runLthr} bpm`);
  }
  const ride: { ftp?: number; lthr?: number } = {};
  if (th.ftp) ride.ftp = th.ftp;
  // Always sent when known, estimate included: intervals.icu keeps the last one, so a deleted bike test would leave it behind.
  const bike = bikeLthrOf(th);
  if (bike) ride.lthr = bike.bpm;
  if (Object.keys(ride).length) {
    await client.updateSportSettings('Ride', ride);
    done.push([th.ftp && `Bike FTP ${th.ftp} W`, bike && `Bike LTHR ${bike.bpm} bpm${bike.estimated ? " (estimated from your run's until you do a bike test)" : ''}`].filter(Boolean).join(', '));
  }
  if (th.cssSecPer100) {
    // intervals.icu keeps threshold pace in metres per second.
    await client.updateSportSettings('Swim', { threshold_pace: 100 / th.cssSecPer100, pace_load_type: 'SWIM', load_order: 'PACE_HR_POWER' });
    const css = Math.round(th.cssSecPer100);
    done.push(`Swim CSS ${Math.floor(css / 60)}:${String(css % 60).padStart(2, '0')}/100 m (swim load from pace)`);
  }
  return done;
}

/** sendThresholds after a test is logged or deleted: reports what happened, never fails the request. */
async function sendThresholdsQuietly(): Promise<string | undefined> {
  if (client?.readOnly) return undefined;
  try {
    const done = await sendThresholds(await thresholds());
    return done.length ? `Updated in intervals.icu: ${done.join('; ')}.` : undefined;
  } catch (err) {
    return `Couldn't update your zones in intervals.icu: ${(err as Error).message}`;
  }
}

app.post(
  '/api/thresholds/sync',
  route(async (_req, res) => {
    const th = await thresholds();
    if (!client) {
      res.json({ dryRun: true, thresholds: th });
      return;
    }
    res.json({ dryRun: false, updated: await sendThresholds(th) });
  }),
);

app.get(
  '/api/sync/status',
  route(async (_req, res) => {
    const state = await loadSyncState();
    // Hosted on Vercel, the daily sync is a Vercel Cron job; on a Mac it's the launchd agent.
    const autosyncInstalled = Boolean(process.env.VERCEL) || existsSync(resolve(homedir(), 'Library/LaunchAgents/com.ironman-california.autosync.plist'));
    res.json({ mode: client ? 'live' : 'demo', autosyncInstalled, lastRun: state.lastRun ?? null, ok: state.ok ?? null, message: state.message ?? null });
  }),
);

app.post(
  '/api/sync',
  route(async (_req, res) => {
    if (!profile) throw new BadRequest('Set up your race first.');
    try {
      const tests = await autoLogTests().catch((err: Error) => ({ saved: [], sync: `Reading test results failed: ${err.message}` }));
      const result = await syncUpcoming(client, await thresholds(), today());
      // Hevy too; its failure is recorded in its own status and doesn't fail the plan sync.
      const hevy = await syncHevy(client, { timeZone: TZ, force: true }).catch((err: Error) => ({ message: `Hevy failed: ${err.message}` }));
      res.json({ ...result, hevy: hevy?.message, tests: tests.saved.length ? `Saved ${tests.saved.length} test result${tests.saved.length === 1 ? '' : 's'} from your recordings.` : undefined });
    } catch (err) {
      await recordSyncError(err);
      throw err;
    }
  }),
);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof BadRequest) {
    res.status(400).json({ error: err.message });
    return;
  }
  if (err instanceof ReportError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if ((err as { type?: string })?.type === 'entity.too.large') {
    res.status(413).json({ error: 'That upload is too big.' });
    return;
  }
  if (err instanceof HevyError) {
    res.status(err.status === 401 || err.status === 403 ? 400 : 502).json({ error: err.message });
    return;
  }
  if (err instanceof IntervalsError) {
    const hint = err.status === 401 || err.status === 403 ? ` Check the intervals.icu key${process.env.INTERVALS_API_KEY ? ' (INTERVALS_API_KEY)' : ' in Settings → Connections'}.` : '';
    res.status(502).json({ error: err.message + hint });
    return;
  }
  console.error(err);
  res.status(500).json({ error: err instanceof Error ? err.message : 'Unexpected error' });
});

export function describeMode(): string {
  const demo = process.env.DEMO_TODAY ? `, as of ${process.env.DEMO_TODAY}` : '';
  return `${client ? 'connected to intervals.icu' : `demo mode (no intervals.icu key)${demo}`} · storage: ${storageKind()}`;
}
