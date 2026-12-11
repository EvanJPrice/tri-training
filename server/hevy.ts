// Hevy (strength log) → intervals.icu. Hevy's API needs Hevy Pro: the key comes from
// hevy.com → Settings → Developer. Docs: https://api.hevyapp.com/docs
//
// Each sync asks Hevy what changed since the last one (GET /v1/workouts/events), then:
// - workouts from the start of the plan on become strength activities in intervals.icu (upserted on
//   external_id hevy-<id>, so edits in Hevy update them and nothing is duplicated); a workout your watch
//   also recorded is left out;
// - workouts deleted in Hevy are deleted from intervals.icu;
// - your lifting summary (suggested weights) is rebuilt from your whole Hevy history.

import { EDIT_FROM } from '../src/shared/plan.ts';
import { compactHevy, fromKg, hevyExternalId, hevySession, hevyToActivity, overlapsWatch, utcFromLocal, type CompactWorkout, type HevySession, type HevyWorkout } from '../src/shared/logging.ts';
import { summarizeSets, type ExportedWorkout, type LiftBaseline, type LoggedSet } from '../src/shared/lifts.ts';
import { addDays } from '../src/shared/dates.ts';
import type { IntervalsClient } from './intervals.ts';
import { getJSON, setJSON } from './kv.ts';

const BASE = 'https://api.hevyapp.com/v1';
/** Automatic syncs (on opening the dashboard) at most this often. */
const MIN_GAP_MS = 10 * 60_000;

export class HevyError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function hevy<T>(key: string, path: string, query: Record<string, string> = {}): Promise<T> {
  const url = new URL(`${BASE}${path}`);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { 'api-key': key, Accept: 'application/json' } });
  if (res.status === 401 || res.status === 403) throw new HevyError("Hevy didn't accept the API key. Keys need Hevy Pro; make a new one at hevy.com → Settings → Developer.", res.status);
  if (!res.ok) throw new HevyError(`Hevy ${path} failed (${res.status}): ${(await res.text().catch(() => '')).slice(0, 200)}`, res.status);
  return (await res.json()) as T;
}

type HevyEvent = { type: 'updated'; workout: HevyWorkout } | { type: 'deleted'; id: string };

/** Every change since `since`, oldest last (Hevy sends newest first). */
async function eventsSince(key: string, since: string): Promise<HevyEvent[]> {
  const out: HevyEvent[] = [];
  for (let page = 1; page <= 500; page++) {
    const r = await hevy<{ page: number; page_count: number; events: HevyEvent[] }>(key, '/workouts/events', { page: String(page), pageSize: '10', since });
    out.push(...(r.events ?? []));
    if (page >= (r.page_count ?? 0)) break;
  }
  return out;
}

/** Checks a key (and returns your Hevy name) before it's saved. */
export async function checkHevyKey(key: string): Promise<string | null> {
  const r = await hevy<{ data?: { name?: string; username?: string } }>(key, '/user/info');
  return r.data?.name ?? r.data?.username ?? null;
}

export interface HevyState {
  /** Ask Hevy for changes since this time (ISO). */
  cursor?: string;
  lastRun?: string;
  /** When Hevy last called the webhook (you saved a workout). */
  lastWebhook?: string;
  ok?: boolean;
  message?: string;
  /** Hevy workout id → the intervals.icu activity made from it. Workouts from an export are "csv-<local start>". */
  imported: Record<string, { activityId: string; date: string }>;
  /** Workouts from exports already handled (imported, or left to your watch's recording): id → fingerprint, to spot edits. */
  exported?: Record<string, string>;
}

export interface HevyStatus {
  connected: boolean;
  /** "env" when the key is a server setting (HEVY_API_KEY) and can't be removed here. */
  keyFrom: 'env' | 'saved' | null;
  lastRun: string | null;
  ok: boolean | null;
  message: string | null;
  imported: number;
  lastWebhook: string | null;
}

const loadState = async () => (await getJSON<HevyState>('hevy')) ?? { imported: {} };
/** What you lifted in each Hevy workout from the start of the plan, by Hevy id: shown on the session, including ones your watch recorded. */
export const loadSessions = async () => (await getJSON<Record<string, HevySession>>('hevy-sessions')) ?? {};
export const savedKey = async () => (await getJSON<{ key: string }>('hevy-key'))?.key ?? null;
export const hevyKey = async () => process.env.HEVY_API_KEY || (await savedKey());

export async function hevyStatus(): Promise<HevyStatus> {
  const s = await loadState();
  const keyFrom = process.env.HEVY_API_KEY ? 'env' : (await savedKey()) ? 'saved' : null;
  return { connected: keyFrom != null, keyFrom, lastRun: s.lastRun ?? null, ok: s.ok ?? null, message: s.message ?? null, imported: Object.keys(s.imported).length, lastWebhook: s.lastWebhook ?? null };
}

export async function saveHevyKey(key: string | null): Promise<void> {
  await setJSON('hevy-key', key ? { key } : null);
  // A new account starts over: fetch its whole history next time.
  await setJSON('hevy', { ...(await loadState()), cursor: undefined, lastRun: undefined });
}

export interface HevySyncResult {
  skipped?: boolean;
  added: number;
  updated: number;
  removed: number;
  /** Workouts your watch had already recorded. */
  onWatch: number;
  message: string;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

type Counts = Pick<HevySyncResult, 'added' | 'updated' | 'removed' | 'onWatch'>;
const counted = ({ added, updated, removed, onWatch }: Counts) =>
  [added && `added ${plural(added, 'workout')}`, updated && `updated ${updated}`, removed && `removed ${removed}`, onWatch && `skipped ${onWatch} your watch recorded`].filter(Boolean).join(', ') || null;

/**
 * Hevy workouts → strength activities in intervals.icu (upserted on external_id; from the start of the plan; not ones
 * your watch also recorded), and deleted ones removed. Records what it imported in `state.imported`.
 */
async function toIntervals(client: IntervalsClient | null, changed: HevyWorkout[], deleted: Iterable<string>, state: HevyState, timeZone: string, unit: 'lb' | 'kg'): Promise<Counts> {
  let added = 0;
  let updated = 0;
  let removed = 0;
  let onWatch = 0;
  if (!client) return { added, updated, removed, onWatch };
  const toImport = changed.map((w) => ({ w, a: hevyToActivity(w, timeZone, unit) })).filter(({ a }) => a.start_date_local.slice(0, 10) >= EDIT_FROM);
  if (toImport.length) {
    const dates = toImport.map(({ a }) => a.start_date_local.slice(0, 10)).sort();
    const existing = await client.activities(dates[0]!, addDays(dates.at(-1)!, 1));
    const fresh = toImport.filter(({ a }) => {
      if (!overlapsWatch(a, existing)) return true;
      onWatch++;
      return false;
    });
    if (fresh.length) {
      let saved = await client.upsertActivities(fresh.map(({ a }) => a));
      // Need the new ids (to delete them if you delete the workout in Hevy).
      if (!Array.isArray(saved) || saved.some((s) => !s.external_id)) saved = await client.activities(dates[0]!, addDays(dates.at(-1)!, 1));
      for (const { w, a } of fresh) {
        const got = saved.find((s) => s.external_id === hevyExternalId(w.id));
        if (state.imported[w.id]) updated++;
        else added++;
        if (got?.id) state.imported[w.id] = { activityId: String(got.id), date: a.start_date_local.slice(0, 10) };
      }
    }
  }
  for (const id of deleted) {
    const was = state.imported[id];
    if (!was) continue;
    await client.deleteActivity(was.activityId).catch((err: { status?: number }) => {
      if (err.status !== 404) throw err;
    });
    delete state.imported[id];
    removed++;
  }
  return { added, updated, removed, onWatch };
}

/** Pull changes from Hevy. Without `force`, does nothing if it ran in the last 10 minutes. */
export async function syncHevy(client: IntervalsClient | null, opts: { timeZone: string; force?: boolean; webhook?: boolean }): Promise<HevySyncResult | null> {
  const key = await hevyKey();
  if (!key) return null;
  const state = await loadState();
  if (!opts.force && state.lastRun && Date.now() - Date.parse(state.lastRun) < MIN_GAP_MS) {
    return { skipped: true, added: 0, updated: 0, removed: 0, onWatch: 0, message: state.message ?? '' };
  }
  const startedAt = new Date();
  if (opts.webhook) state.lastWebhook = startedAt.toISOString();
  try {
    const events = await eventsSince(key, state.cursor ?? '1970-01-01T00:00:00Z');
    const history = (await getJSON<Record<string, CompactWorkout>>('hevy-workouts')) ?? {};
    const changed = new Map<string, HevyWorkout>();
    const deleted = new Set<string>();
    // Oldest first, so the latest version of a workout wins.
    for (const e of [...events].reverse()) {
      if (e.type === 'updated' && e.workout?.id) {
        changed.set(e.workout.id, e.workout);
        deleted.delete(e.workout.id);
        history[e.workout.id] = compactHevy(e.workout, opts.timeZone);
      } else if (e.type === 'deleted' && e.id) {
        changed.delete(e.id);
        deleted.add(e.id);
        delete history[e.id];
      }
    }

    // Lifting summary from the whole history, in the unit you already use (lb unless an export said kg).
    // Also rebuilt once for a summary saved before it kept week-by-week history.
    const prev = await getJSON<LiftBaseline>('lifts');
    const unit = prev?.unit ?? 'lb';
    const noWeeks = Object.keys(history).length > 0 && !Object.values(prev?.exercises ?? {}).some((r) => r.weeks);
    if (changed.size || deleted.size || noWeeks) {
      const sets: LoggedSet[] = Object.entries(history).flatMap(([id, w]) =>
        w.sets.map(([exercise, kg, reps, warmup]) => ({ date: w.date, session: id, exercise, warmup: warmup === 1, weight: fromKg(kg, unit), reps })),
      );
      await setJSON('hevy-workouts', history);
      if (sets.length) await setJSON('lifts', summarizeSets(sets, unit, startedAt));
    }

    const { added, updated, removed, onWatch } = await toIntervals(client, [...changed.values()], deleted, state, opts.timeZone, unit);
    if (changed.size || deleted.size) {
      const sessions = await loadSessions();
      for (const w of changed.values()) {
        const h = hevySession(w, opts.timeZone, unit);
        if (h.start.slice(0, 10) >= EDIT_FROM) sessions[w.id] = h;
      }
      for (const id of deleted) delete sessions[id];
      await setJSON('hevy-sessions', sessions);
    }

    const message = `Hevy: ${counted({ added, updated, removed, onWatch }) ?? 'up to date'}.`;
    // Overlap a little, in case a workout was saved while this ran.
    await setJSON('hevy', { ...state, cursor: new Date(startedAt.getTime() - 5 * 60_000).toISOString(), lastRun: startedAt.toISOString(), ok: true, message });
    return { added, updated, removed, onWatch, message };
  } catch (err) {
    await setJSON('hevy', { ...state, lastRun: startedAt.toISOString(), ok: false, message: (err as Error).message });
    throw err;
  }
}

/** Short fingerprint of a workout, to tell whether it changed since the last export. */
function fingerprint(w: ExportedWorkout): string {
  let h = 5381;
  for (const c of JSON.stringify(w)) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36);
}

/** A workout from an export, as the API would send it. Exports have no ids: it's "csv-<local start>". */
const fromExport = (w: ExportedWorkout, timeZone: string): HevyWorkout => ({
  id: `csv-${w.start}`,
  title: w.title,
  description: w.description,
  start_time: utcFromLocal(w.start, timeZone),
  end_time: utcFromLocal(w.end, timeZone),
  exercises: w.exercises,
});

/**
 * Workouts from a Hevy export (read in the browser) → intervals.icu, for when Hevy isn't connected with an API key:
 * new and edited ones are added or updated, and ones gone from the export (deleted in Hevy) are removed. `through` is the
 * export's last workout date: nothing after it is removed, in case an older file was picked.
 */
export async function importHevyExport(client: IntervalsClient | null, workouts: ExportedWorkout[], through: string, timeZone: string): Promise<{ message: string }> {
  if (await hevyKey()) return { message: 'Hevy is connected, so its workouts reach intervals.icu through the sync.' };
  if (!client) return { message: 'Connect intervals.icu to add these workouts to it.' };
  const state = await loadState();
  const seen = { ...state.exported };
  const unit = (await getJSON<LiftBaseline>('lifts'))?.unit ?? 'lb';
  const ids = new Set<string>();
  const changed: HevyWorkout[] = [];
  for (const w of workouts) {
    const id = `csv-${w.start}`;
    ids.add(id);
    const fp = fingerprint(w);
    if (seen[id] === fp) continue;
    seen[id] = fp;
    changed.push(fromExport(w, timeZone));
  }
  const deleted = Object.keys(seen).filter((id) => !ids.has(id) && id.slice(4, 14) <= through);
  for (const id of deleted) delete seen[id];
  const counts = await toIntervals(client, changed, deleted, state, timeZone, unit);
  await setJSON('hevy', { ...state, exported: seen });
  // Every workout in the export, not just changed ones, so sessions from before this was kept get their details too.
  const sessions = Object.fromEntries(Object.entries(await loadSessions()).filter(([id]) => !id.startsWith('csv-') || id.slice(4, 14) > through));
  for (const w of workouts) {
    const h = fromExport(w, timeZone);
    sessions[h.id] = hevySession(h, timeZone, unit);
  }
  await setJSON('hevy-sessions', sessions);
  const done = counted(counts);
  return { message: done ? `intervals.icu: ${done}.` : 'intervals.icu already had them all.' };
}
