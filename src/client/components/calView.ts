// Which calendar view is open, and how it's written in the URL after the # ("week-12", "month-2027-03").

import { TOTAL_WEEKS } from '../../shared/plan.ts';

export type CalView = { mode: 'week'; week: number } | { mode: 'month'; month: string };

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (ym: string) => `${MONTH_NAMES[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

/** The month `n` months after "YYYY-MM". */
export function nextMonth(ym: string, n: number): string {
  const m = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n;
  return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`;
}

export const viewHash = (v: CalView) => (v.mode === 'week' ? `week-${v.week}` : `month-${v.month}`);
export const viewLabel = (v: CalView) => (v.mode === 'week' ? `week ${v.week}` : monthName(v.month));

export function parseView(hash: string): CalView | null {
  const w = /^week-(\d+)$/.exec(hash);
  if (w) return { mode: 'week', week: Math.min(TOTAL_WEEKS, Number(w[1])) };
  const m = /^month-(\d{4}-\d{2})$/.exec(hash);
  return m ? { mode: 'month', month: m[1]! } : null;
}
