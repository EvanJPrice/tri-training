// Minimal intervals.icu API client. Docs: https://intervals.icu/api/v1/docs
// Auth is HTTP Basic with the literal username "API_KEY" and your API key as the password.

import type { ActivitySummary, WellnessDay } from '../src/shared/types.ts';
import type { IntervalsEvent } from '../src/shared/workouts.ts';
import type { ManualActivity } from '../src/shared/logging.ts';
import type { Interval, Streams } from '../src/shared/detect.ts';
import { TRACK_TYPES, type RawStream } from '../src/shared/track.ts';

const BASE = 'https://intervals.icu/api/v1';

export class IntervalsError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface CalendarEvent {
  id: number;
  /** intervals.icu's own id (it ignores the one we send). */
  uid?: string;
  /** Our id, e.g. imca27-w05-d1-swim. */
  external_id?: string;
  name?: string;
  category: string;
  start_date_local: string;
}

export class IntervalsClient {
  private readonly auth: string;

  constructor(
    apiKey: string,
    private readonly athleteId = '0',
    /** Only read: a local copy of the dashboard mustn't change the real calendar, sport settings or activities. */
    readonly readOnly = false,
  ) {
    this.auth = 'Basic ' + Buffer.from(`API_KEY:${apiKey}`).toString('base64');
  }

  private async request<T>(method: string, path: string, query: Record<string, string> = {}, body?: unknown): Promise<T> {
    // Paths starting with /activity/ are not under the athlete.
    if (this.readOnly && method !== 'GET') {
      throw new IntervalsError('This copy of the dashboard only reads from intervals.icu (set INTERVALS_WRITE=1 to let it send).', 409);
    }
    const url = new URL(path.startsWith('/activity/') ? `${BASE}${path}` : `${BASE}/athlete/${this.athleteId}${path}`);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    const res = await fetch(url, {
      method,
      headers: { Authorization: this.auth, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new IntervalsError(`intervals.icu ${method} ${path} failed (${res.status}): ${text.slice(0, 300)}`, res.status);
    }
    const text = await res.text();
    return (text ? JSON.parse(text) : null) as T;
  }

  athlete() {
    return this.request<{ id: string; name?: string }>('GET', '');
  }

  wellness(oldest: string, newest: string) {
    return this.request<WellnessDay[]>('GET', '/wellness', {
      oldest,
      newest,
      fields: 'id,ctl,atl,rampRate,restingHR,hrv,sleepSecs,weight',
    });
  }

  /** Set fields of one day's wellness record (weight in kg; null clears it). */
  updateWellness(date: string, fields: Partial<Omit<WellnessDay, 'id'>>) {
    return this.request<WellnessDay>('PUT', `/wellness/${date}`, {}, { id: date, ...fields });
  }

  activities(oldest: string, newest: string) {
    return this.request<ActivitySummary[]>('GET', '/activities', {
      oldest,
      newest,
      fields: 'id,start_date_local,type,name,moving_time,elapsed_time,distance,icu_training_load,icu_hr_zone_times,source,external_id,description,icu_rpe,pool_length,lengths,calories',
    });
  }

  /** A workout you did without the watch. */
  createActivity(a: ManualActivity) {
    return this.request<ActivitySummary>('POST', '/activities/manual', {}, a);
  }

  /** Create or update activities, matched on external_id (used for Hevy imports). */
  upsertActivities(list: ManualActivity[]) {
    return this.request<ActivitySummary[]>('POST', '/activities/manual/bulk', {}, list);
  }

  activity(id: string) {
    return this.request<ActivitySummary>('GET', `/activity/${encodeURIComponent(id)}`);
  }

  /** Everything intervals.icu worked out from a recording, with its intervals. */
  activityDetail(id: string) {
    return this.request<Record<string, unknown>>('GET', `/activity/${encodeURIComponent(id)}`, { intervals: 'true' });
  }

  /** The recording's laps/intervals as intervals.icu splits them. */
  async intervals(id: string) {
    const a = await this.request<{ icu_intervals?: Array<Interval & { start_time?: number }> }>('GET', `/activity/${encodeURIComponent(id)}`, { intervals: 'true' });
    return a.icu_intervals ?? [];
  }

  /** A recording's samples (time, heart rate, distance, power), as plain arrays. */
  async streams(id: string): Promise<Streams> {
    const list = await this.request<Array<{ type: string; data: (number | null)[] }>>('GET', `/activity/${encodeURIComponent(id)}/streams.json`, { types: 'time,heartrate,distance,watts' });
    const get = (t: string) => list?.find((x) => x.type === t)?.data;
    return { time: (get('time') ?? []) as number[], heartrate: get('heartrate'), distance: get('distance'), watts: get('watts') };
  }

  /** Every sample the dashboard charts (heart rate, pace, power, cadence, elevation, GPS), as intervals.icu sends them. */
  rawStreams(id: string) {
    return this.request<RawStream[]>('GET', `/activity/${encodeURIComponent(id)}/streams.json`, { types: TRACK_TYPES });
  }

  /** Changes what can be changed in place: sport, name, notes, effort, load (not duration or distance). */
  updateActivity(id: string, patch: Partial<Pick<ManualActivity, 'type' | 'name' | 'description' | 'icu_rpe' | 'icu_training_load'>>) {
    return this.request<ActivitySummary>('PUT', `/activity/${encodeURIComponent(id)}`, {}, patch);
  }

  deleteActivity(id: string) {
    return this.request<unknown>('DELETE', `/activity/${encodeURIComponent(id)}`);
  }

  events(oldest: string, newest: string) {
    return this.request<CalendarEvent[]>('GET', '/events', { oldest, newest });
  }

  /**
   * Create events, or update existing ones in place: intervals.icu matches on its own `uid`, so updates must
   * carry the uid it assigned (see ourId / sync.ts). Our id travels in `external_id`.
   */
  upsertEvents(events: IntervalsEvent[]) {
    return this.request<CalendarEvent[]>('POST', '/events/bulk', { upsertOnUid: 'true' }, events);
  }

  deleteEvents(ids: number[]) {
    return this.request<unknown>('PUT', '/events/bulk-delete', {}, ids.map((id) => ({ id })));
  }

  /** Sport settings are addressed by activity type, e.g. "Run" or "Ride". */
  updateSportSettings(type: 'Run' | 'Ride' | 'Swim', patch: { lthr?: number; ftp?: number; threshold_pace?: number; pace_load_type?: 'SWIM' | 'RUN'; load_order?: string }) {
    return this.request<unknown>('PUT', `/sport-settings/${type}`, { recalcHrZones: 'true' }, patch);
  }
}

/** Our id for an event this tool created (kept in external_id), or undefined for anything else. */
export function ourId(e: Pick<CalendarEvent, 'uid' | 'external_id'>): string | undefined {
  if (OUR_ID.test(e.external_id ?? '')) return e.external_id;
  if (OUR_ID.test(e.uid ?? '')) return e.uid;
  return undefined;
}

/**
 * Ids this tool makes, for this race or an earlier one ("imca27-w05-d2-run", "plan-add-2027-03-01-ride"): each race
 * has its own prefix, so a new race's sync recognises the last race's upcoming workouts and clears them.
 */
const OUR_ID = /^[a-z0-9]{1,24}-(w\d\d-|add-)/;
