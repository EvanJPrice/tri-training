// Keeps the next three weeks of workouts on the intervals.icu calendar (and so on your Garmin) up to date,
// with your edits applied, and brings changes you make in intervals.icu back into the plan.
//
// Rules, so syncing never fights you:
// - New workouts are added.
// - Edits from the dashboard (move, time, duration, easy, note, skip) are sent right away, wherever the workout is.
// - If you move a workout in intervals.icu, the dashboard and Google Calendar follow it.
// - If you delete one in intervals.icu, it's marked skipped (restore it from the dashboard).
// - Existing workouts are rewritten when your thresholds (CSS, FTP, LTHR, bike target) or the plan change.
// - Only workouts this tool created are ever touched.

import { createHash } from 'node:crypto';
import { addDays, todayLocal, DEFAULT_TIME_ZONE } from '../src/shared/dates.ts';
import { effectivePlan, inRange, type EffectivePlan } from '../src/shared/edits.ts';
import { PLAN_START, PROFILE, RACE_DATE } from '../src/shared/plan.ts';
import { PRESET, SAMPLE } from '../src/shared/profiles/preset.ts';
import { profileHash } from './profile.ts';
import { withWeights, type LiftBaseline } from '../src/shared/lifts.ts';
import type { PlanEdits, PlannedSession, Thresholds, Trip } from '../src/shared/types.ts';
import { raceEvent, sessionEvent, type IntervalsEvent } from '../src/shared/workouts.ts';
import { loadEdits, saveEdits } from './edits.ts';
import { ourId, type CalendarEvent, type IntervalsClient } from './intervals.ts';
import { getJSON, setJSON } from './kv.ts';
import { Store } from './store.ts';

/** Bump when workout generation changes, so already-pushed workouts get rewritten. */
export const PLAN_VERSION = 16;
export const HORIZON_DAYS = 21;
/** How far around the window to look for workouts you moved in intervals.icu. */
const LOOK_BACK = 30;
const LOOK_AHEAD = 120;

export interface SyncState {
  lastRun?: string;
  ok?: boolean;
  message?: string;
  fingerprint?: string;
  /** PLAN_VERSION at the last sync. */
  planVersion?: number;
  /** The profile the plan was built from at the last sync (see profileHash); none: the preset's plan. */
  profile?: string;
  pushed: string[];
}

export interface SyncResult {
  dryRun: boolean;
  window: { from: string; to: string } | null;
  created: number;
  updated: number;
  removed: number;
  /** Moves and deletions made in intervals.icu, now reflected in the plan. */
  adopted: number;
  message: string;
}

export async function loadSyncState(): Promise<SyncState> {
  return { pushed: [], ...((await getJSON<Partial<SyncState>>('sync-state')) ?? {}) };
}

async function saveSyncState(state: SyncState): Promise<void> {
  await setJSON('sync-state', state);
}

/** What the workouts are built from: when it changes, already-sent ones are rewritten. `lifts` stamps the Hevy log their weights came from. */
export function fingerprint(th: Thresholds, lifts?: string): string {
  return createHash('sha256').update(JSON.stringify({ th, v: PLAN_VERSION, ...(lifts ? { lifts } : {}) })).digest('hex').slice(0, 16);
}

/** A workout as sent to intervals.icu: strength ones with your suggested weights written in. */
const toEvent = (base: LiftBaseline | null) => (s: PlannedSession) => sessionEvent(s.lifts ? { ...s, description: withWeights(s.description, s.lifts, base) } : s);

export function syncWindow(today: string, horizon = HORIZON_DAYS): { from: string; to: string } | null {
  const from = today < PLAN_START ? PLAN_START : today;
  const to = addDays(today, horizon) < RACE_DATE ? addDays(today, horizon) : RACE_DATE;
  return from > to ? null : { from, to };
}

/** The workouts (and race) that belong on the intervals.icu calendar in [from, to], edits applied and trips taken out. */
export function upcomingEvents(th: Thresholds, edits: PlanEdits, win: { from: string; to: string }, trips: Trip[] = []): IntervalsEvent[] {
  const plan = effectivePlan(th, edits, undefined, trips);
  return [...plan.sessions.filter((s) => inRange(s, win.from, win.to)).map(sessionEvent), ...plan.races.filter((r) => inRange(r, win.from, win.to)).map(raceEvent)];
}

export async function syncUpcoming(client: IntervalsClient | null, th: Thresholds, today = todayLocal(new Date(), process.env.APP_TIMEZONE ?? PROFILE.timeZone ?? DEFAULT_TIME_ZONE)): Promise<SyncResult> {
  const state = await loadSyncState();
  const finish = async (r: SyncResult, ok = true) => {
    if (!r.dryRun) await saveSyncState({ ...state, lastRun: new Date().toISOString(), ok, message: r.message });
    return r;
  };
  const idle = (message: string): SyncResult => ({ dryRun: !client, window: null, created: 0, updated: 0, removed: 0, adopted: 0, message });

  if (today > RACE_DATE) return finish(idle('Nothing to sync: the race is over.'));
  const win = syncWindow(today);
  if (!win) return finish(idle(`The plan starts ${PLAN_START}; workouts are sent ${HORIZON_DAYS} days ahead.`));
  const edits = await loadEdits();
  const trips = await new Store().trips();
  if (!client) {
    const n = upcomingEvents(th, edits, win, trips).length;
    return { dryRun: true, window: win, created: n, updated: 0, removed: 0, adopted: 0, message: `Demo mode: would send ${n} workouts (${win.from} to ${win.to}).` };
  }

  const lifts = await getJSON<LiftBaseline>('lifts');
  const print = fingerprint(th, lifts?.importedAt);
  let changed = state.fingerprint !== print;
  const pushed = new Set(state.pushed);
  const now = new Date().toISOString();
  let plan = effectivePlan(th, edits, undefined, trips);
  const remote = matchRemote(await client.events(addDays(win.from, -LOOK_BACK), addDays(win.to, LOOK_AHEAD)), plan);
  // Workouts sent before ids were kept in external_id get rewritten once, so they carry it from now on.
  if (remote.claimed) changed = true;

  // 1. Bring in what you changed in intervals.icu, unless a dashboard edit is still on its way there.
  //    Not right after the plan itself changed: then intervals.icu still shows the old layout, which
  //    isn't something you did, so it's rewritten to the new plan instead.
  const planKey = profileHash(PROFILE);
  const planChanged = state.planVersion !== PLAN_VERSION || (state.profile ?? profileHash(PRESET ?? SAMPLE)) !== planKey;
  if (planChanged) changed = true;
  let adopted = 0;
  for (const s of planChanged ? [] : [...plan.sessions, ...plan.skipped]) {
    const e = edits[s.uid];
    if (e?.pending || s.skipped) continue;
    const r = remote.get(s.uid);
    if (r) {
      const remoteDate = r.start_date_local.slice(0, 10);
      if (remoteDate === s.date) continue;
      const { date: _d, ...rest } = e ?? {};
      edits[s.uid] = { ...rest, ...(remoteDate !== (s.planDate ?? s.date) ? { date: remoteDate } : {}), source: 'intervals', updatedAt: now };
      adopted++;
    } else if (pushed.has(s.uid) && inRange(s, win.from, win.to)) {
      edits[s.uid] = { ...e, skip: true, source: 'intervals', updatedAt: now };
      adopted++;
    }
  }
  if (adopted) plan = effectivePlan(th, edits, undefined, trips);

  // 2. Send new and changed workouts; remove skipped ones.
  const toSend: IntervalsEvent[] = [];
  const toDelete: number[] = [];
  const handled = new Set<string>();
  let created = 0;
  let updated = 0;
  for (const s of plan.sessions) {
    const pending = edits[s.uid]?.pending;
    if (remote.has(s.uid)) {
      if (!pending && !changed) continue;
      updated++;
    } else {
      // Not there yet: add it once it's within the window (a dashboard edit waits until then).
      if (!inRange(s, win.from, win.to) || (pushed.has(s.uid) && !pending)) continue;
      created++;
    }
    toSend.push(withRemoteUid(toEvent(lifts)(s), remote));
    handled.add(s.uid);
  }
  for (const r of plan.races.filter((x) => inRange(x, win.from, win.to))) {
    if (remote.has(r.uid) ? changed : !pushed.has(r.uid)) {
      toSend.push(withRemoteUid(raceEvent(r), remote));
      handled.add(r.uid);
    }
  }
  for (const s of plan.skipped) {
    const r = remote.get(s.uid);
    if (r) toDelete.push(r.id);
    handled.add(s.uid);
    // Taken out by a trip, not by you: forgotten as sent, so it goes out again once the trip is removed instead
    // of being read as a workout you deleted in intervals.icu.
    if (s.away) pushed.delete(s.uid);
  }
  // Workouts this tool made earlier that are no longer in the plan at all (after a plan change).
  const known = new Set([...plan.sessions, ...plan.skipped, ...plan.races].map((s) => s.uid));
  for (const [id, r] of remote) {
    if (!known.has(id) && inRange({ date: r.start_date_local.slice(0, 10) }, win.from, win.to)) toDelete.push(r.id);
  }

  if (toSend.length) await client.upsertEvents(toSend);
  if (toDelete.length) await client.deleteEvents(toDelete);

  // 3. Save: adopted changes, and which dashboard edits have now reached intervals.icu.
  //    Re-read first so an edit made while this ran isn't lost.
  if (adopted || [...handled].some((uid) => edits[uid]?.pending)) {
    const latest = await loadEdits();
    for (const [uid, e] of Object.entries(edits)) {
      const cur = latest[uid];
      if (cur && cur.updatedAt !== e.updatedAt && cur.source === 'dashboard') continue; // newer dashboard edit wins
      latest[uid] = handled.has(uid) ? { ...e, pending: false } : e;
      if (!latest[uid]!.pending) delete latest[uid]!.pending;
    }
    await saveEdits(latest);
  }

  for (const ev of toSend) pushed.add(ev.external_id);
  state.pushed = [...pushed];
  state.fingerprint = print;
  state.planVersion = PLAN_VERSION;
  state.profile = planKey;
  const parts = [`${created} added`, `${updated} updated`, toDelete.length ? `${toDelete.length} removed` : '', adopted ? `${adopted} change${adopted === 1 ? '' : 's'} from intervals.icu brought in` : ''].filter(Boolean);
  const message = `Synced ${win.from} to ${win.to}: ${parts.join(', ')}.`;
  return finish({ dryRun: false, window: win, created, updated, removed: toDelete.length, adopted, message });
}

/** Sets intervals.icu's own uid on an event that already exists there, so it's updated in place. */
export function withRemoteUid(ev: IntervalsEvent, remote: Map<string, CalendarEvent>): IntervalsEvent {
  const r = remote.get(ev.external_id);
  return r?.uid ? { ...ev, uid: r.uid } : ev;
}

/**
 * intervals.icu events this tool made, by our id. Events from before ids were kept in external_id are
 * recognised by the plan's date and name (only workouts we'd have written match), and reported as `claimed`.
 */
export function matchRemote(events: CalendarEvent[], plan: EffectivePlan): Map<string, CalendarEvent> & { claimed: number } {
  const out = Object.assign(new Map<string, CalendarEvent>(), { claimed: 0 });
  const legacy: CalendarEvent[] = [];
  for (const e of events) {
    const id = ourId(e);
    if (id) out.set(id, e);
    else if (e.category === 'WORKOUT' || e.category?.startsWith('RACE')) legacy.push(e);
  }
  for (const s of [...plan.sessions, ...plan.skipped, ...plan.races]) {
    if (out.has(s.uid)) continue;
    const date = 'planDate' in s && s.planDate ? s.planDate : s.date;
    const i = legacy.findIndex((e) => e.start_date_local.slice(0, 10) === date && e.name === s.name);
    if (i >= 0) {
      out.set(s.uid, legacy.splice(i, 1)[0]!);
      out.claimed++;
    }
  }
  return out;
}

export async function recordSyncError(err: unknown): Promise<void> {
  const state = await loadSyncState();
  await saveSyncState({ ...state, lastRun: new Date().toISOString(), ok: false, message: err instanceof Error ? err.message : String(err) });
}
