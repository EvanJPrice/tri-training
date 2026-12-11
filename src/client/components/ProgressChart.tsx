import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatShortDate, parseISODate, toISODate } from '../../shared/dates.ts';
import { PLAN_START, RACE_DATE } from '../../shared/plan.ts';
import { rounds } from '../../shared/progress.ts';

/**
 * One measure across the season, as a small chart: plan start (or `from`, a little before it) to race day,
 * with ticks at each test week. Used for field tests, lifts and body weight.
 */
export function ProgressChart({
  label,
  unit,
  fmt,
  points,
  sub,
  from = PLAN_START,
  pad = 5,
  lowerIsBetter = false,
}: {
  label: string;
  unit: string;
  fmt: (v: number) => string;
  /** Oldest first. */
  points: Array<{ date: string; value: number }>;
  /** The line under the latest value: change, or where it came from. */
  sub: string;
  from?: string;
  /** Room above and below the data on the y axis, in its units. */
  pad?: number;
  /** Pace: faster (lower) is drawn higher. */
  lowerIsBetter?: boolean;
}) {
  const shown = points.filter((p) => p.date >= from);
  const latest = shown.at(-1);
  if (!latest) return null;
  const data = shown.map((p) => ({ t: parseISODate(p.date), v: p.value }));
  const domain = [parseISODate(from), parseISODate(RACE_DATE)];
  const ticks = [...(from < PLAN_START ? [from] : []), ...rounds().map((r) => r.start), RACE_DATE].map(parseISODate);
  const tickLabel = (v: number) => (v === parseISODate(RACE_DATE) ? 'Race' : formatShortDate(toISODate(v)));
  return (
    <figure>
      <figcaption>
        <span>{label}</span>
        <strong>{fmt(latest.value)} <span className="muted">{unit}</span></strong>
        <span className="muted">{sub}</span>
      </figcaption>
      <ResponsiveContainer width="100%" height={130}>
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--track)" vertical={false} />
          <XAxis dataKey="t" type="number" scale="time" domain={domain} ticks={ticks} interval={0} tickFormatter={(v) => tickLabel(Number(v))} tick={{ fontSize: 11, fill: 'var(--muted)' }} stroke="var(--line)" />
          <YAxis reversed={lowerIsBetter} domain={[`dataMin - ${pad}`, `dataMax + ${pad}`]} tickFormatter={(v) => fmt(Number(v))} tick={{ fontSize: 11, fill: 'var(--muted)' }} width={44} tickCount={3} stroke="var(--line)" />
          <Tooltip labelFormatter={(v) => formatShortDate(toISODate(Number(v)))} formatter={(v) => [`${fmt(Number(v))} ${unit}`, label]} />
          <Line
            isAnimationActive={false}
            type="linear"
            dataKey="v"
            stroke="var(--accent)"
            strokeWidth={2}
            dot={data.length > 30 ? false : { r: data.length > 12 ? 2.5 : 4, fill: 'var(--accent)', stroke: 'var(--card)', strokeWidth: data.length > 12 ? 1 : 2 }}
            activeDot={{ r: 5 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </figure>
  );
}
