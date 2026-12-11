import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatShortDate } from '../../shared/dates.ts';
import type { LoadRow } from '../../shared/load.ts';
import type { Dashboard } from '../api.ts';
import { fmtDuration, SPORT_COLOR, SPORT_LABEL } from './format.ts';

const ZONE_NAMES = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5a', 'Z5b', 'Z5c'];

/** Hours in each heart-rate zone over the last 28 days, stacked by sport. */
export function TimeInZones({ d }: { d: Dashboard }) {
  const sports = Object.keys(d.timeInZones);
  const n = Math.max(0, ...sports.map((s) => d.timeInZones[s]!.length));
  if (n === 0) return <p className="hint">No heart-rate data in the last 28 days.</p>;
  const rows = Array.from({ length: n }, (_, i) => {
    const row: Record<string, string | number> = { zone: ZONE_NAMES[i] ?? `Z${i + 1}` };
    for (const s of sports) row[s] = Math.round(((d.timeInZones[s]![i] ?? 0) / 3600) * 10) / 10;
    return row;
  });
  const total = rows.reduce((a, r) => a + sports.reduce((b, s) => b + Number(r[s]), 0), 0);
  const easy = rows.slice(0, 2).reduce((a, r) => a + sports.reduce((b, s) => b + Number(r[s]), 0), 0);
  return (
    <>
      {total > 0 && <p>Z1–2 {Math.round((easy / total) * 100)}% / 80%</p>}
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--track)" vertical={false} />
          <XAxis dataKey="zone" tick={{ fontSize: 12, fill: 'var(--muted)' }} />
          <YAxis tick={{ fontSize: 12, fill: 'var(--muted)' }} width={36} unit="h" />
          <Tooltip formatter={(v, name) => [`${v} h`, SPORT_LABEL[name as 'Swim'] ?? name]} />
          <Legend formatter={(v) => SPORT_LABEL[v as 'Swim'] ?? v} wrapperStyle={{ fontSize: 12 }} />
          {sports.map((s) => <Bar key={s} isAnimationActive={false} dataKey={s} stackId="z" fill={SPORT_COLOR[s as 'Swim'] ?? SPORT_COLOR.Other} />)}
        </BarChart>
      </ResponsiveContainer>
    </>
  );
}

/** True when the watch records HRV (many Garmin models don't). HRV is shown and checked only then. */
export const hasHrv = (d: Dashboard) => d.wellness.some((w) => w.hrv != null);

/** Resting HR, sleep and (if your watch records it) HRV over the last 60 days (TrainingPeaks "Metrics"). */
export function HealthMetrics({ d }: { d: Dashboard }) {
  const rows = d.wellness.map((w) => ({ date: w.id, rhr: w.restingHR ?? null, hrv: w.hrv ?? null, sleep: w.sleepSecs ? Math.round((w.sleepSecs / 3600) * 10) / 10 : null }));
  if (!rows.some((r) => r.rhr || r.hrv || r.sleep)) return <p className="hint">No resting HR or sleep data yet.</p>;
  return (
    <ResponsiveContainer width="100%" height={240}>
      <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid stroke="var(--track)" vertical={false} />
        <XAxis dataKey="date" tickFormatter={formatShortDate} minTickGap={40} tick={{ fontSize: 12 }} />
        <YAxis yAxisId="hr" tick={{ fontSize: 12 }} width={36} domain={['dataMin - 5', 'dataMax + 5']} />
        <YAxis yAxisId="sleep" orientation="right" tick={{ fontSize: 12 }} width={36} unit="h" domain={[4, (max: number) => Math.max(10, Math.ceil(max))]} />
        <Tooltip labelFormatter={(x) => formatShortDate(String(x))} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar isAnimationActive={false} yAxisId="sleep" dataKey="sleep" name="Sleep (h)" fill="var(--line-strong)" barSize={4} />
        <Line isAnimationActive={false} yAxisId="hr" dataKey="rhr" name="Resting HR (bpm)" stroke="#dc2626" dot={false} strokeWidth={1.5} />
        {hasHrv(d) && <Line isAnimationActive={false} yAxisId="hr" dataKey="hrv" name="HRV (ms)" stroke="#16a34a" dot={false} strokeWidth={1.5} />}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/** Every readiness check, with today's result. */
export function ReadinessChecks({ d }: { d: Dashboard }) {
  return (
    <>
      <ul className="flags">
        {d.readiness.flags.map((f) => (
          <li key={f.title} className={`flag ${f.level}`}>
            <strong>{f.title}</strong>
          </li>
        ))}
      </ul>
      {d.load && <LoadTable rows={d.load} />}
    </>
  );
}

const fmtLoad = (r: LoadRow, x: number) => (r.unit === 'TSS' ? `${x}` : fmtDuration(x * 60));

/** This week's load (done plus still planned) next to the 4 weeks before, overall and per sport. */
function LoadTable({ rows }: { rows: LoadRow[] }) {
  return (
    <>
      <h4 className="sub-h">Load this week vs. the last 4</h4>
      <div className="table-scroll">
        <table className="mini load-table">
          <thead>
            <tr><th /><th>This week</th><th>Biggest</th><th>Average</th><th>vs. biggest</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={r.level ?? undefined}>
                <td className="muted">{r.label}{r.unit === 'TSS' ? ' (TSS)' : ''}</td>
                <td>{fmtLoad(r, r.week)}{r.done !== r.week && <div className="muted">{fmtLoad(r, r.done)} done</div>}</td>
                <td>{fmtLoad(r, r.peak)}</td>
                <td>{r.key === 'LongRun' ? '' : fmtLoad(r, r.base)}</td>
                <td>{r.key === 'LongRun' ? (r.week - r.peak > 0 ? `+${r.week - r.peak} min` : '—') : r.vsPeak != null ? `${Math.round(r.vsPeak * 100)}%` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
