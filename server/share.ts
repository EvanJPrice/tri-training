// A read-only link to your plan for friends, family or a coach: /share/<token>.
// Anyone with the link sees your workouts and (unless it's outline only) whether you did them, week by week or month by month.
// They don't see your notes, health data or fitness numbers, and can't change anything.
// One link at a time; making a new one or turning sharing off stops the old link working.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { DayItem } from '../src/shared/compliance.ts';
import type { ActivitySummary, PlannedSession, ShareSettings } from '../src/shared/types.ts';
import { getJSON, setJSON } from './kv.ts';

const KEY = 'share';

export async function loadShare(): Promise<ShareSettings | null> {
  const s = await getJSON<ShareSettings | { token: null }>(KEY);
  return s && s.token ? (s as ShareSettings) : null;
}

export async function saveShare(s: ShareSettings | null): Promise<void> {
  await setJSON(KEY, s ?? { token: null });
}

export const newShareToken = () => randomBytes(18).toString('base64url');

/** The share settings when `token` is the live link, otherwise null. */
export async function sharedBy(token: unknown): Promise<ShareSettings | null> {
  const s = await loadShare();
  if (!s || typeof token !== 'string') return null;
  const a = Buffer.from(token);
  const b = Buffer.from(s.token);
  return a.length === b.length && timingSafeEqual(a, b) ? s : null;
}

/** What a viewer sees of a planned workout: no notes, no hints about your working hours, times only if you allow it. */
export function publicSession(p: PlannedSession, showTimes: boolean): PlannedSession {
  const { note, timeNote: _t, pinnedStart: _p, planDate: _d, planMovingTimeSec: _m, canEasy: _c, skipped: _s, start, end, fixedStart, fixedEnd, ...rest } = p;
  // Your note is also at the top of the description (so it shows on your watch); take it out there too.
  let description = note && rest.description.startsWith(`Your note: ${note}\n\n`) ? rest.description.slice(`Your note: ${note}\n\n`.length) : rest.description;
  // Hidden times: also drop clock ranges written into the description ("Your Tuesday evening class, 6:40–8:00 pm.").
  if (!showTimes) description = description.replace(/,?\s*\d{1,2}:\d{2}\s*[–-]\s*\d{1,2}:\d{2}(\s*[ap]m)?/g, '');
  return showTimes ? { ...rest, description, start, end, fixedStart, fixedEnd } : { ...rest, description };
}

/** What a viewer sees of a completed activity: sport, length and load. Not its name (often a place) or heart rate. */
export function publicActivity(a: ActivitySummary, showTimes: boolean): ActivitySummary {
  return {
    id: a.id,
    type: a.type,
    start_date_local: showTimes ? a.start_date_local : a.start_date_local.slice(0, 10),
    moving_time: a.moving_time,
    distance: a.distance,
    icu_training_load: a.icu_training_load,
  };
}

/** Outline only (`showDone` off): the planned workouts, as if none were done yet. */
export function publicItems(items: DayItem[], s: Pick<ShareSettings, 'showTimes' | 'showDone'>): DayItem[] {
  if (s.showDone !== false) return items.map((it) => publicItem(it, s.showTimes));
  return items.filter((it) => it.planned).map((it) => ({ compliance: 'planned', planned: publicSession(it.planned!, s.showTimes) }));
}

export function publicItem(it: DayItem, showTimes: boolean): DayItem {
  return {
    compliance: it.compliance,
    ...(it.planned ? { planned: publicSession(it.planned, showTimes) } : {}),
    ...(it.activity ? { activity: publicActivity(it.activity, showTimes) } : {}),
    ...(it.extras ? { extras: it.extras.map((x) => publicActivity(x, showTimes)) } : {}),
  };
}
