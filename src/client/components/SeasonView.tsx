import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { addDays, formatShortDate } from '../../shared/dates.ts';
import { api, type SeasonWeek } from '../api.ts';
import { useNarrow } from '../media.ts';
import { fmtHours, SPORT_COLOR } from './format.ts';

/** A run of consecutive weeks in the same phase (Base 3 and Build 1 come round twice). */
interface Block {
  phase: string;
  from: number;
  to: number;
  rows: SeasonWeek[];
}

function blocksOf(rows: SeasonWeek[]): Block[] {
  const out: Block[] = [];
  for (const r of rows) {
    const last = out.at(-1);
    if (last && last.phase === r.phase) {
      last.to = r.week;
      last.rows.push(r);
    } else out.push({ phase: r.phase, from: r.week, to: r.week, rows: [r] });
  }
  return out;
}

/** Each phase's colour family: deeper as training gets more race-specific, terracotta at the end. */
const family = (phase: string) => (phase === 'Transition' ? 'transition' : phase.split(' ')[0]!.toLowerCase());
const SHORT: Record<string, string> = { Prep: 'P', 'Base 1': 'B1', 'Base 2': 'B2', 'Base 3': 'B3', 'Build 1': 'Bu1', 'Build 2': 'Bu2', Peak: 'Pk', Race: 'R', Transition: 'T' };

const weeksAway = (n: number) => (n <= 0 ? 'this week' : n === 1 ? 'next week' : `in ${n} weeks`);
const openWeek = (week: number) => { window.location.hash = `#calendar:week-${week}`; };

/** Annual Training Plan: where you are in the season, what's next, weekly volume, and every week in a table. */
export function SeasonView({ currentWeek, raceDate, refreshKey }: { currentWeek: number; raceDate: string; refreshKey: string }) {
  const [rows, setRows] = useState<SeasonWeek[] | null>(null);
  useEffect(() => {
    api.season().then(setRows).catch(() => setRows([]));
  }, [refreshKey]);
  if (!rows) return <section className="card"><p className="hint">Loading…</p></section>;
  if (!rows.length) return <section className="card"><p className="hint">Couldn't load the season. Pull down or come back to try again.</p></section>;
  return (
    <>
      <WhereYouAre rows={rows} currentWeek={currentWeek} raceDate={raceDate} />
      <VolumeChart rows={rows} currentWeek={currentWeek} />
      <SeasonTable rows={rows} currentWeek={currentWeek} />
    </>
  );
}

function WhereYouAre({ rows, currentWeek, raceDate }: { rows: SeasonWeek[]; currentWeek: number; raceDate: string }) {
  const narrow = useNarrow();
  const blocks = blocksOf(rows);
  const total = rows.length;
  // As much of the name as fits: full, short ("B2"), or on a phone nothing for a two-week block (tap it to see).
  const label = (x: Block) => {
    const weeks = x.to - x.from + 1;
    if (weeks >= (x.phase.length <= 4 ? 4 : narrow ? 7 : 3)) return x.phase;
    const short = SHORT[x.phase] ?? x.phase;
    return narrow && weeks <= 2 && short.length > 1 ? '' : short;
  };
  const nowBlock = blocks.find((b) => currentWeek >= b.from && currentWeek <= b.to) ?? blocks[0]!;
  const [picked, setPicked] = useState<Block>(nowBlock);
  const b = blocks.find((x) => x.from === picked.from) ?? nowBlock;
  const isNow = b === nowBlock && currentWeek > 0;
  const planned = (list: SeasonWeek[]) => list.reduce((a, r) => a + r.plannedHours, 0);
  const done = (list: SeasonWeek[]) => list.reduce((a, r) => a + r.completedHours, 0);
  const race = rows.at(-1)!;

  // What's coming: the next rest week, field tests, each event, and race day.
  const ahead = rows.filter((r) => r.week > currentWeek);
  const nextRest = ahead.find((r) => r.kind === 'easy');
  const nextTests = ahead.find((r) => r.event === 'Field tests');
  const events = ahead.filter((r) => r.event && r.event !== 'Field tests' && r.week !== race.week).slice(0, 2);
  const upcoming = [
    nextRest && { week: nextRest.week, what: 'Rest week', note: `about ${Math.round(nextRest.plannedHours)} h` },
    nextTests && { week: nextTests.week, what: 'Field tests', note: '' },
    ...events.map((r) => ({ week: r.week, what: r.event!, note: r.phase })),
    { week: race.week, what: race.event ?? 'Race day', note: 'Race day', date: raceDate },
  ]
    .filter((x): x is { week: number; what: string; note: string; date?: string } => Boolean(x))
    .sort((x, y) => x.week - y.week);

  return (
    <section className="card season-now">
      <div className="row space">
        <h2>
          {currentWeek > 0 ? <>Week {currentWeek} <span className="muted">of {total}</span></> : 'Before the plan'}
        </h2>
        <span className="muted">{Math.max(0, total - Math.max(currentWeek, 0))} weeks to race day</span>
      </div>

      <div className="phase-strip" role="tablist" aria-label="Season phases">
        {blocks.map((x) => (
          <button
            key={x.from}
            role="tab"
            aria-selected={x === b}
            className={`phase-block ph-${family(x.phase)}${x === b ? ' on' : ''}`}
            style={{ flexGrow: x.to - x.from + 1 }}
            onClick={() => setPicked(x)}
            title={`${x.phase} · weeks ${x.from}–${x.to}`}
          >
            <span className="phase-label">{label(x)}</span>
          </button>
        ))}
        {currentWeek > 0 && <i className="phase-now" style={{ left: `${((currentWeek - 0.5) / total) * 100}%` }} aria-hidden />}
      </div>
      <div className="phase-axis" aria-hidden>
        <span>{formatShortDate(rows[0]!.start)}</span>
        <span>Race · {formatShortDate(raceDate)}</span>
      </div>

      <div className="phase-detail">
        <h3>
          {b.phase}
          <span className="muted"> · weeks {b.from}–{b.to} · {formatShortDate(b.rows[0]!.start)} – {formatShortDate(addDays(b.rows.at(-1)!.start, 6))}</span>
          {isNow && <span className="pill now">You're here</span>}
        </h3>
        <div className="stat-row">
          <div><dt>This phase</dt><dd>{fmtHours(done(b.rows))} <span className="of">/ {fmtHours(planned(b.rows))} h</span></dd></div>
          <div><dt>Season</dt><dd>{Math.round(done(rows))} <span className="of">/ {Math.round(planned(rows))} h</span></dd></div>
          <div><dt>Rest weeks in phase</dt><dd>{b.rows.filter((r) => r.kind === 'easy').length}</dd></div>
        </div>
      </div>

      <h3 className="sub-h">Coming up</h3>
      <ul className="upcoming">
        {upcoming.map((u) => (
          <li key={`${u.week}-${u.what}`}>
            <button onClick={() => openWeek(u.week)}>
              <span className="up-what">{u.what}</span>
              {u.note && <span className="up-note">{u.note}</span>}
              <span className="up-when">{weeksAway(u.week - currentWeek)}<small>{u.date ? formatShortDate(u.date) : `week of ${formatShortDate(rows[u.week - 1]!.start)}`}</small></span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

type Measure = 'hours' | 'load';

function VolumeChart({ rows, currentWeek }: { rows: SeasonWeek[]; currentWeek: number }) {
  const narrow = useNarrow();
  const [measure, setMeasure] = useState<Measure>(() => (localStorage.getItem('season-measure') === 'load' ? 'load' : 'hours'));
  const pick = (m: Measure) => { setMeasure(m); localStorage.setItem('season-measure', m); };
  const blocks = blocksOf(rows);
  const data = rows.map((r) => ({ ...r, doneHours: r.week < currentWeek || (r.week === currentWeek && r.completedHours > 0) ? r.completedHours : null, doneTss: r.week < currentWeek || (r.week === currentWeek && r.completedTss > 0) ? r.completedTss : null }));
  const gap = { stroke: 'var(--card)', strokeWidth: 1 };

  return (
    <section className="card">
      <div className="row space">
        <h2>Weekly {measure === 'hours' ? 'hours' : 'training load'}</h2>
        <div className="segmented">
          <button className={measure === 'hours' ? 'on' : ''} onClick={() => pick('hours')}>Hours</button>
          <button className={measure === 'load' ? 'on' : ''} onClick={() => pick('load')}>Load (TSS)</button>
        </div>
      </div>
      <ResponsiveContainer width="100%" height={narrow ? 240 : 300}>
        <ComposedChart
          data={data}
          margin={{ top: 18, right: 4, bottom: 0, left: -12 }}
          barCategoryGap={1}
          onClick={(e) => { const w = Number((e as { activeLabel?: string | number } | null)?.activeLabel); if (w) openWeek(w); }}
          style={{ cursor: 'pointer' }}
        >
          {blocks.map((x, i) => i % 2 === 1 && <ReferenceArea key={x.from} x1={x.from} x2={x.to} fill="var(--fill)" fillOpacity={0.7} ifOverflow="extendDomain" />)}
          <CartesianGrid stroke="var(--track)" vertical={false} />
          <XAxis dataKey="week" tick={{ fontSize: 11, fill: 'var(--muted)' }} interval={narrow ? 7 : 3} tickLine={false} axisLine={{ stroke: 'var(--line)' }} />
          <YAxis tick={{ fontSize: 11, fill: 'var(--muted)' }} width={40} tickLine={false} axisLine={false} unit={measure === 'hours' ? ' h' : ''} />
          <Tooltip content={<WeekTip measure={measure} />} cursor={{ fill: 'var(--accent-tint)' }} />
          {currentWeek > 0 && <ReferenceLine x={currentWeek} stroke="var(--ink)" strokeDasharray="3 3" label={{ value: 'Now', fontSize: 11, position: 'top', fill: 'var(--ink)' }} />}
          {measure === 'hours' ? (
            <>
              <Bar isAnimationActive={false} dataKey="plan.swim" stackId="p" name="Swim" fill={SPORT_COLOR.Swim} {...gap} />
              <Bar isAnimationActive={false} dataKey="plan.bike" stackId="p" name="Bike" fill={SPORT_COLOR.Ride} {...gap} />
              <Bar isAnimationActive={false} dataKey="plan.run" stackId="p" name="Run" fill={SPORT_COLOR.Run} radius={[3, 3, 0, 0]} {...gap} />
              <Line isAnimationActive={false} dataKey="doneHours" name="You did" stroke="var(--ink)" strokeWidth={2} dot={{ r: 3, fill: 'var(--ink)', stroke: 'var(--card)', strokeWidth: 2 }} connectNulls={false} />
            </>
          ) : (
            <>
              <Bar isAnimationActive={false} dataKey="plannedTss" name="Planned" fill="var(--line-strong)" radius={[3, 3, 0, 0]} />
              <Bar isAnimationActive={false} dataKey="doneTss" name="You did" fill="var(--accent)" radius={[3, 3, 0, 0]} />
            </>
          )}
        </ComposedChart>
      </ResponsiveContainer>
      <ul className="chart-legend">
        {measure === 'hours' ? (
          <>
            <li><i style={{ background: SPORT_COLOR.Swim }} />Swim</li>
            <li><i style={{ background: SPORT_COLOR.Ride }} />Bike</li>
            <li><i style={{ background: SPORT_COLOR.Run }} />Run</li>
            <li><i className="line" />You did</li>
          </>
        ) : (
          <>
            <li><i style={{ background: 'var(--line-strong)' }} />Planned</li>
            <li><i style={{ background: 'var(--accent)' }} />You did</li>
          </>
        )}
      </ul>
    </section>
  );
}

function WeekTip({ measure, active, payload }: { measure: Measure; active?: boolean; payload?: Array<{ payload: SeasonWeek }> }) {
  const r = payload?.[0]?.payload;
  if (!active || !r) return null;
  return (
    <div className="chart-tip">
      <b>Week {r.week} · {formatShortDate(r.start)}</b>
      <div className="muted">{r.phase}{r.kind === 'easy' ? ' · rest week' : ''}{r.event ? ` · ${r.event}` : ''}</div>
      {measure === 'hours' ? (
        <table>
          <tbody>
            <tr><td /><td>Plan</td><td>Done</td></tr>
            <tr><td><i style={{ background: SPORT_COLOR.Swim }} />Swim</td><td>{fmtHours(r.plan.swim)}</td><td>{r.swim ? fmtHours(r.swim) : '—'}</td></tr>
            <tr><td><i style={{ background: SPORT_COLOR.Ride }} />Bike</td><td>{fmtHours(r.plan.bike)}</td><td>{r.bike ? fmtHours(r.bike) : '—'}</td></tr>
            <tr><td><i style={{ background: SPORT_COLOR.Run }} />Run</td><td>{fmtHours(r.plan.run)}</td><td>{r.run ? fmtHours(r.run) : '—'}</td></tr>
            <tr className="total"><td>Total</td><td>{fmtHours(r.plannedHours)}</td><td>{r.completedHours ? fmtHours(r.completedHours) : '—'}</td></tr>
          </tbody>
        </table>
      ) : (
        <div>Planned {r.plannedTss} TSS · done {r.completedTss || '—'}</div>
      )}
    </div>
  );
}

function SeasonTable({ rows, currentWeek }: { rows: SeasonWeek[]; currentWeek: number }) {
  const box = useRef<HTMLDivElement>(null);
  // On a phone the swim/bike/run split is left out so the table fits the width and only scrolls up and down.
  const split = !useNarrow();
  const cols = split ? 10 : 7;
  // Opens on this week (a few rows above it showing), without moving the page.
  useLayoutEffect(() => {
    const el = box.current;
    const row = el?.querySelector<HTMLElement>('tr.current');
    if (el && row) el.scrollTop = Math.max(0, row.offsetTop - 4 * row.offsetHeight - 40);
  }, [rows, currentWeek]);

  return (
    <section className="card">
      <h2>All {rows.length} weeks</h2>
      <div className="table-scroll season-scroll" ref={box}>
        <table className="mini season">
          <thead>
            <tr className="group">
              <th colSpan={3} />
              <th colSpan={2}>Planned</th>
              <th colSpan={split ? 5 : 2}>Done</th>
            </tr>
            <tr>
              <th>Wk</th><th>Starts</th><th>Event</th>
              <th>Hours</th><th>TSS</th>
              <th>Hours</th>{split && <><th>Swim</th><th>Bike</th><th>Run</th></>}<th>TSS</th>
            </tr>
          </thead>
          {blocksOf(rows).map((b) => (
            <tbody key={b.from}>
              <tr className={`phase-row ph-${family(b.phase)}`}>
                <td colSpan={cols}><i />{b.phase} <span className="muted">· weeks {b.from}–{b.to}</span></td>
              </tr>
              {b.rows.map((r) => (
                <tr
                  key={r.week}
                  className={[r.week === currentWeek ? 'current' : '', r.kind === 'easy' ? 'rest' : '', r.week > currentWeek ? 'future' : ''].join(' ').trim() || undefined}
                  onClick={() => openWeek(r.week)}
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter') openWeek(r.week); }}
                >
                  <td>{r.week}</td>
                  <td>{formatShortDate(r.start)}</td>
                  <td className="ev">{r.event ?? (r.kind === 'easy' ? <span className="muted">Rest week</span> : '')}</td>
                  <td>{fmtHours(r.plannedHours)}</td>
                  <td>{r.plannedTss}</td>
                  <td>{r.completedHours ? fmtHours(r.completedHours) : '—'}</td>
                  {split && (
                    <>
                      <td>{r.swim ? fmtHours(r.swim) : ''}</td>
                      <td>{r.bike ? fmtHours(r.bike) : ''}</td>
                      <td>{r.run ? fmtHours(r.run) : ''}</td>
                    </>
                  )}
                  <td>{r.completedTss || '—'}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  );
}
