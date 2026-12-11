import { useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { addDays, formatShortDate } from '../../shared/dates.ts';
import type { Dashboard } from '../api.ts';
import { PMC_COLOR, signed } from './format.ts';
import { useNarrow } from '../media.ts';

type Back = 28 | 90 | 365 | 'custom';
type Ahead = 0 | 28 | 90 | 'race' | 'custom';
/** How far the chart looks back and ahead: two separate choices. `from` and `to` are the custom dates. */
type Window = { back: Back; ahead: Ahead; from?: string; to?: string };
const BACK: Array<[Back, string]> = [[28, '4 wk'], [90, '3 mo'], [365, '1 yr'], ['custom', 'Custom']];
const AHEAD: Array<[Ahead, string]> = [[0, 'None'], [28, '4 wk'], [90, '3 mo'], ['race', 'To race'], ['custom', 'Custom']];
const KEY = 'pmc-window-2';

function savedWindow(): Window {
  try {
    const w = JSON.parse(localStorage.getItem(KEY) ?? '') as Window;
    if (BACK.some(([b]) => b === w.back) && AHEAD.some(([a]) => a === w.ahead)) return w;
  } catch {
    // nothing saved yet
  }
  return { back: 28, ahead: 28 };
}

/**
 * Performance Management Chart. Default: four weeks back and four weeks ahead (dashed = the plan ahead).
 * Fitness, fatigue and form as lines, daily TSS as thin bars along the bottom. Past and future are
 * chosen separately, each with its own custom date, and the choice is remembered.
 */
export function PmcChart({ d, raceDate }: { d: Dashboard; raceDate: string }) {
  const [win, setWinState] = useState<Window>(savedWindow);
  const setWin = (w: Window) => {
    setWinState(w);
    localStorage.setItem(KEY, JSON.stringify(w));
  };
  const narrow = useNarrow();
  const first = d.pmc[0]?.date ?? d.today;
  const lastDate = d.pmc[d.pmc.length - 1]?.date ?? raceDate;
  const clamp = (x: string, lo: string, hi: string) => (x < lo ? lo : x > hi ? hi : x);
  const from = win.back === 'custom' ? clamp(win.from ?? addDays(d.today, -28), first, d.today) : clamp(addDays(d.today, -win.back), first, d.today);
  const to =
    win.ahead === 'custom' ? clamp(win.to ?? addDays(d.today, 28), d.today, lastDate)
    : win.ahead === 'race' ? clamp(raceDate, d.today, lastDate)
    : clamp(addDays(d.today, win.ahead), d.today, lastDate);
  const rows = d.pmc
    .map((x, i) => {
      // The last done day also starts the dashed lines, so solid and dashed meet with no gap.
      const proj = x.projected || d.pmc[i + 1]?.projected === true;
      return {
        date: x.date,
        tss: x.tss > 0 ? Math.round(x.tss) : null,
        projected: x.projected,
        ctl: x.projected ? null : x.ctl,
        atl: x.projected ? null : x.atl,
        tsb: x.projected ? null : x.tsb,
        ctlP: proj ? x.ctl : null,
        atlP: proj ? x.atl : null,
        tsbP: proj ? x.tsb : null,
      };
    })
    .filter((x) => x.date >= from && x.date <= to);
  const ahead = to > d.today;
  const showToday = d.today >= from && d.today <= to;
  const showRace = raceDate >= from && raceDate <= to;
  const maxTss = Math.max(100, ...rows.map((r) => r.tss ?? 0));
  const last = d.pmc.find((x) => x.date === d.today);

  return (
    <div className="chart">
      <div className="row space chart-controls">
        <div className="legend inline">
          <span><i style={{ background: PMC_COLOR.ctl }} />Fitness {last?.ctl ?? ''}</span>
          <span><i style={{ background: PMC_COLOR.atl }} />Fatigue {last?.atl ?? ''}</span>
          <span><i style={{ background: PMC_COLOR.tsb }} />Form {last ? signed(last.tsb) : ''}</span>
          <span><i style={{ background: 'var(--track-strong)' }} />Daily TSS</span>
        </div>
      </div>
      <div className="pmc-windows">
        <div className="pmc-side">
          <span className="pmc-label">Past</span>
          <Segmented value={win.back} onChange={(back) => setWin({ ...win, back, from: back === 'custom' ? from : win.from })} options={BACK} />
          {win.back === 'custom' && (
            <input type="date" aria-label="Show from" value={from} min={first} max={d.today} onChange={(e) => e.target.value && setWin({ ...win, from: e.target.value })} />
          )}
        </div>
        <div className="pmc-side">
          <span className="pmc-label">Ahead</span>
          <Segmented value={win.ahead} onChange={(ahead) => setWin({ ...win, ahead, to: ahead === 'custom' ? to : win.to })} options={AHEAD} />
          {win.ahead === 'custom' && (
            <input type="date" aria-label="Show until" value={to} min={d.today} max={lastDate} onChange={(e) => e.target.value && setWin({ ...win, to: e.target.value })} />
          )}
        </div>
      </div>
      <ResponsiveContainer width="100%" height={narrow ? 240 : 300}>
        <ComposedChart data={rows} margin={{ top: 18, right: 8, bottom: 0, left: 0 }} barCategoryGap={1}>
          <CartesianGrid stroke="var(--track)" vertical={false} />
          <XAxis dataKey="date" tickFormatter={formatShortDate} minTickGap={48} tick={{ fontSize: 12, fill: 'var(--muted)' }} axisLine={false} tickLine={false} />
          <YAxis yAxisId="load" tick={{ fontSize: 12, fill: 'var(--muted)' }} width={36} axisLine={false} tickLine={false} />
          <YAxis yAxisId="tss" hide domain={[0, maxTss * 3.5]} />
          <Tooltip
            labelFormatter={(x) => formatShortDate(String(x))}
            formatter={(v, name) => [v, String(name)]}
            itemSorter={(i) => ['Fitness', 'Fatigue', 'Form', 'TSS'].findIndex((n) => String(i.name).startsWith(n))}
          />
          <ReferenceLine yAxisId="load" y={0} stroke="var(--line-strong)" />
          <ReferenceLine yAxisId="load" y={-30} stroke="var(--bad-line)" strokeDasharray="4 4" label={{ value: 'Form −30', fontSize: 11, fill: 'var(--bad-ink)', position: 'insideBottomLeft' }} />
          {showToday && <ReferenceLine yAxisId="load" x={d.today} stroke="var(--faint)" strokeDasharray="3 3" label={{ value: 'Today', fontSize: 11, fill: 'var(--muted)', position: 'top' }} />}
          {showRace && <ReferenceLine yAxisId="load" x={raceDate} stroke="var(--ink)" label={{ value: 'Race', fontSize: 11, fill: 'var(--ink)', position: 'insideTopLeft' }} />}
          <Bar isAnimationActive={false} yAxisId="tss" dataKey="tss" name="TSS" fill="var(--track-strong)" />
          <Line isAnimationActive={false} yAxisId="load" dataKey="ctl" name="Fitness" stroke={PMC_COLOR.ctl} strokeWidth={2.5} dot={false} />
          <Line isAnimationActive={false} yAxisId="load" dataKey="atl" name="Fatigue" stroke={PMC_COLOR.atl} strokeWidth={1.25} dot={false} />
          <Line isAnimationActive={false} yAxisId="load" dataKey="tsb" name="Form" stroke={PMC_COLOR.tsb} strokeWidth={1.25} dot={false} />
          {ahead && <Line isAnimationActive={false} yAxisId="load" dataKey="ctlP" name="Fitness (plan)" stroke={PMC_COLOR.ctl} strokeDasharray="5 4" strokeWidth={2} dot={false} />}
          {ahead && <Line isAnimationActive={false} yAxisId="load" dataKey="atlP" name="Fatigue (plan)" stroke={PMC_COLOR.atl} strokeOpacity={0.6} strokeDasharray="5 4" strokeWidth={1} dot={false} />}
          {ahead && <Line isAnimationActive={false} yAxisId="load" dataKey="tsbP" name="Form (plan)" stroke={PMC_COLOR.tsb} strokeOpacity={0.6} strokeDasharray="5 4" strokeWidth={1} dot={false} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function Segmented<T extends string | number>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<[T, string]> }) {
  return (
    <div className="segmented" role="group">
      {options.map(([v, label]) => (
        <button key={String(v)} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  );
}
