import type { Compliance } from '../../shared/compliance.ts';
import type { Sport } from '../../shared/types.ts';

export const SPORT_COLOR: Record<Sport | 'Other', string> = {
  Swim: '#0891b2',
  Ride: '#f59e0b',
  Run: '#8b5cf6',
  WeightTraining: '#94a3b8',
  Other: '#cbd5e1',
};

export const SPORT_LABEL: Record<Sport | 'total', string> = { Swim: 'Swim', Ride: 'Bike', Run: 'Run', WeightTraining: 'Strength', total: 'Total' };

/** TrainingPeaks-style PMC colours in the race palette: fitness the M-dot blue, fatigue pink, form the logo terracotta. */
export const PMC_COLOR = { ctl: 'var(--accent)', atl: '#db2777', tsb: 'var(--orange)', tss: '#ef4444' };

export const COMPLIANCE: Record<Compliance, { color: string; label: string }> = {
  green: { color: '#16a34a', label: 'Done' },
  yellow: { color: '#eab308', label: 'Partly off' },
  orange: { color: '#f97316', label: 'Well off' },
  red: { color: '#dc2626', label: 'Missed' },
  grey: { color: '#94a3b8', label: 'Unplanned' },
  planned: { color: 'var(--line-strong)', label: 'Planned' },
};

export function fmtDuration(secs: number): string {
  const m = Math.round(secs / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

export function fmtHours(h: number): string {
  const m = Math.round(h * 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

export const signed = (x: number | null | undefined) => (x == null ? '—' : `${x > 0 ? '+' : ''}${x}`);
