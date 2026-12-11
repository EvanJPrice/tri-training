// Date helpers that work on plain 'YYYY-MM-DD' strings in UTC, so time zones never shift a day.

const DAY_MS = 86_400_000;

export function parseISODate(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

export function toISODate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return toISODate(parseISODate(iso) + days * DAY_MS);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((parseISODate(toIso) - parseISODate(fromIso)) / DAY_MS);
}

/** Where you live and train. Server-side dates and calendar times use this zone unless APP_TIMEZONE says otherwise. */
export const DEFAULT_TIME_ZONE = 'UTC';

// BC stopped changing its clocks: from Nov 1, 2026 it stays on UTC−7 all year.
// Older time zone data (Node's bundled copy, for one) still falls back to UTC−8, so the rule is applied here.
const BC_ON_UTC7_FROM = Date.UTC(2026, 10, 1, 9);

/** Offset of a time zone from UTC, in minutes, at a given instant (e.g. −420 for Vancouver from Nov 2026). */
export function tzOffsetMin(utcMs: number, timeZone: string): number {
  if (timeZone === 'America/Vancouver' && utcMs >= BC_ON_UTC7_FROM) return -420;
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(new Date(utcMs)).find((p) => p.type === 'timeZoneName')!.value;
  const m = name.match(/GMT([+-])(\d{2}):?(\d{2})?/);
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}

/**
 * Today's date as YYYY-MM-DD. With a time zone (e.g. "America/Vancouver") it's that zone's date,
 * which matters on servers that run in UTC; without one, the machine's local date.
 */
export function todayLocal(now: Date = new Date(), timeZone?: string): string {
  if (timeZone) return new Date(now.getTime() + tzOffsetMin(now.getTime(), timeZone) * 60_000).toISOString().slice(0, 10);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function formatShortDate(iso: string): string {
  return `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
}

/** 0 = Monday … 6 = Sunday */
export function weekdayIndex(iso: string): number {
  return (new Date(parseISODate(iso)).getUTCDay() + 6) % 7;
}

export function weekdayName(dow: number): string {
  return WEEKDAYS[dow] ?? '';
}
