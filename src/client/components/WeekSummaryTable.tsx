import type { WeekSummary } from '../api.ts';
import { fmtHours, SPORT_COLOR, SPORT_LABEL } from './format.ts';

const SPORTS = ['Swim', 'Ride', 'Run', 'WeightTraining'] as const;

/** Planned vs completed duration and TSS by sport, plus completed distance. */
/** `outline`: planned only (a share link that hides what you've done). */
export function WeekSummaryTable({ summary, outline = false }: { summary: WeekSummary; outline?: boolean }) {
  return (
    <table className="mini summary">
      <thead>
        <tr>
          <th>Sport</th>
          <th>Duration</th>
          <th>TSS</th>
          <th>Distance</th>
        </tr>
      </thead>
      <tbody>
        {[...SPORTS, 'total' as const].map((k) => {
          const p = summary.planned[k];
          const c = summary.completed[k];
          if (k !== 'total' && p.hours === 0 && c.hours === 0) return null;
          return (
            <tr key={k} className={k === 'total' ? 'total' : undefined}>
              <td>{k !== 'total' && <i className="dot" style={{ background: SPORT_COLOR[k] }} />}{SPORT_LABEL[k]}</td>
              <td>{outline ? fmtHours(p.hours) : <>{fmtHours(c.hours)} <span className="of">/ {fmtHours(p.hours)}</span></>}</td>
              <td>{outline ? p.tss : <>{c.tss} <span className="of">/ {p.tss}</span></>}</td>
              <td>{outline ? (p.km ? `${p.km} km` : '—') : c.km ? `${c.km} km` : '—'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** One progress bar per sport: completed hours against planned. */
export function SportBars({ summary }: { summary: WeekSummary }) {
  return (
    <div className="sport-bars">
      {SPORTS.filter((k) => summary.planned[k].hours > 0 || summary.completed[k].hours > 0).map((k) => {
        const p = summary.planned[k].hours;
        const c = summary.completed[k].hours;
        const pct = p > 0 ? Math.min(100, (c / p) * 100) : 100;
        return (
          <div key={k} className="sport-bar">
            <span className="sb-label">{SPORT_LABEL[k]}</span>
            <span className="sb-track"><span style={{ width: `${pct}%`, background: SPORT_COLOR[k] }} /></span>
            <span className="sb-value">{fmtHours(c)} <span className="of">/ {fmtHours(p)}</span></span>
          </div>
        );
      })}
    </div>
  );
}
