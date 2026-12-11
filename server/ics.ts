// iCalendar (RFC 5545) feed of the training plan, for subscribing from Google Calendar, Apple Calendar or Outlook.
// One all-day event per workout, plus the race. Stable UIDs, so a refreshed feed updates events instead of duplicating them.

import { addDays, DEFAULT_TIME_ZONE, tzOffsetMin } from '../src/shared/dates.ts';
import type { EffectivePlan } from '../src/shared/edits.ts';
import { PROFILE, RACE_DATE, RACE_NAME, weekForDate } from '../src/shared/plan.ts';
import type { PlannedSession, Thresholds } from '../src/shared/types.ts';
import { DISTANCES } from '../src/shared/profile.ts';
import { estimatedRaceTss, raceDescription, raceDistance } from '../src/shared/workouts.ts';

const domain = () => PROFILE.feedDomain ?? 'tri-training.plan';

/** Escape TEXT values: backslash, semicolon, comma, newline. */
export function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Fold lines longer than 75 octets (UTF-8), continuing with a single space. */
export function fold(line: string): string {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch, 'utf8');
    const limit = parts.length === 0 ? 75 : 74; // continuation lines start with a space
    if (size + n > limit) {
      parts.push(current);
      current = '';
      size = 0;
    }
    current += ch;
    size += n;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

const ymd = (iso: string) => iso.replaceAll('-', '');

/** Wall-clock date + "HH:MM" in a time zone → UTC timestamp, DST-correct. */
export function zonedToUtc(date: string, hhmm: string, timeZone: string): Date {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y!, mo! - 1, d!, h!, mi!);
  const first = guess - tzOffsetMin(guess, timeZone) * 60_000;
  return new Date(guess - tzOffsetMin(first, timeZone) * 60_000);
}
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

function duration(secs: number): string {
  const m = Math.round(secs / 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : `${m} min`;
}

interface Timing {
  start: string;
  end: string;
  timeZone: string;
}

function event(uid: string, date: string, summary: string, description: string, categories: string, now: Date, timing?: Timing): string[] {
  const when = timing
    ? [`DTSTART:${stamp(zonedToUtc(date, timing.start, timing.timeZone))}`, `DTEND:${stamp(zonedToUtc(date, timing.end, timing.timeZone))}`, 'TRANSP:OPAQUE']
    : [`DTSTART;VALUE=DATE:${ymd(date)}`, `DTEND;VALUE=DATE:${ymd(addDays(date, 1))}`, 'TRANSP:TRANSPARENT'];
  return [
    'BEGIN:VEVENT',
    `UID:${uid}@${domain()}`,
    `DTSTAMP:${stamp(now)}`,
    ...when,
    `SUMMARY:${escapeText(summary)}`,
    `DESCRIPTION:${escapeText(description)}`,
    `CATEGORIES:${escapeText(categories)}`,
    'END:VEVENT',
  ];
}

const SPORT_TAG: Record<PlannedSession['sport'], string> = { Swim: 'Swim', Ride: 'Bike', Run: 'Run', WeightTraining: 'Strength' };

function sessionSummary(s: PlannedSession): string {
  const name = s.name.replace(/^(Swim|Bike|Run|Strength) · /, '');
  return `${SPORT_TAG[s.sport]}: ${name} (${duration(s.movingTimeSec)})`;
}

function sessionDescription(s: PlannedSession, siteUrl: string): string {
  const changes = [s.planDate && `Moved from ${s.planDate}`, s.planMovingTimeSec && `planned ${duration(s.planMovingTimeSec)}`, s.easy && 'swapped for an easy version'].filter(Boolean).join(' · ');
  const facts = [`Duration ${duration(s.movingTimeSec)}`, s.distanceM ? `${(s.distanceM / 1000).toFixed(1)} km` : '', s.tss ? `${s.tss} TSS` : '', s.if ? `IF ${s.if}` : '']
    .filter(Boolean)
    .join(' · ');
  return `${facts}${changes ? `\nYour change: ${changes}` : ''}${s.timeNote ? `\n${s.timeNote}` : ''}\n\n${s.description}\n\nEdit: ${siteUrl}/#calendar`;
}

/** The feed: `plan` is the season with your edits applied and times set (see effectivePlan). Skipped workouts are left out. */
export function buildIcs(th: Thresholds, plan: EffectivePlan, opts: { siteUrl: string; now?: Date; timeZone?: string }): string {
  const timeZone = opts.timeZone ?? DEFAULT_TIME_ZONE;
  const now = opts.now ?? new Date();
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//tri-training//Training plan//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(`${RACE_NAME} training`)}`,
    `X-WR-CALDESC:${escapeText(`Training plan for ${RACE_NAME}, ${new Date(`${RACE_DATE}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}`)}`,
    `X-WR-TIMEZONE:${timeZone}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
  ];
  for (const s of plan.sessions) {
    const w = weekForDate(s.date);
    const timing = s.start && s.end ? { start: s.start, end: s.end, timeZone } : undefined;
    lines.push(...event(s.uid, s.date, sessionSummary(s), sessionDescription(s, opts.siteUrl), [SPORT_TAG[s.sport], w ? `Week ${w.week}` : '', w?.phase ?? ''].filter(Boolean).join(','), now, timing));
  }
  for (const r of plan.races) {
    lines.push(...event(r.uid, r.date, `RACE: ${r.name}`, [r.priority === 'A' ? raceDescription() : `${DISTANCES.half.legs}.`, `Estimated ${estimatedRaceTss(raceDistance(r.priority), th)} TSS.`, `Dashboard: ${opts.siteUrl}`].join('\n\n'), 'Race', now));
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
