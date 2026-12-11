import { useState, type FormEvent } from 'react';
import { formatShortDate, todayLocal } from '../../shared/dates.ts';
import { describeChange, METRICS, progress, rounds } from '../../shared/progress.ts';
import type { NewTestResult, TestKind, TestResult } from '../../shared/types.ts';
import { bikeLthrOf, formatPace, parseDuration, testMeasures, type ZoneRow } from '../../shared/zones.ts';
import { api, type Athlete } from '../api.ts';
import { SPORT_COLOR } from './format.ts';
import { HealthTests } from './HealthTests.tsx';
import { ProgressChart } from './ProgressChart.tsx';

const KIND_LABEL: Record<TestKind, string> = {
  css: 'Swim CSS: 400 m + 200 m time trials',
  'bike-30': 'Bike: 30-min time trial (Friel)',
  'run-30': 'Run: 30-min time trial (Friel)',
  'ftp-20': 'Bike: 20-min power test (Coggan)',
};

function describe(t: TestResult): string {
  switch (t.kind) {
    case 'css':
      return `CSS ${formatPace(testMeasures.css(t)!)} /100m  (400 m ${formatPace(t.t400)}, 200 m ${formatPace(t.t200)})`;
    case 'bike-30':
      return [t.avgHrLast20 && `LTHR ${t.avgHrLast20} bpm`, t.avgPower30 && `FTP ${Math.round(t.avgPower30)} W`].filter(Boolean).join(' · ');
    case 'run-30':
      return [t.avgHrLast20 && `LTHR ${t.avgHrLast20} bpm`, t.distanceKm && `pace ${formatPace(1800 / t.distanceKm)} /km (${t.distanceKm} km)`].filter(Boolean).join(' · ');
    case 'ftp-20':
      return `FTP ${testMeasures.ftp(t)} W  (95% of ${t.avgPower20} W)`;
  }
}

/** Your tests round by round (weeks 1, 9, 21, 31) as a table, and each measure across the season as a chart. */
function Progress({ tests, showFtp }: { tests: TestResult[]; showFtp: boolean }) {
  const t = todayLocal();
  const rows = progress(tests).filter((r) => r.points.length || (r.metric === 'ftp' ? showFtp : true));
  const charted = rows.filter((r) => r.points.length);
  const testRounds = rounds();
  return (
    <section className="card">
      <h2>Progress</h2>
      <div className="table-scroll">
        <table className="mini progress">
          <thead>
            <tr>
              <th>Measure</th>
              {testRounds.map((r) => <th key={r.week}>Week {r.week}<span className="muted"> · {formatShortDate(r.start)}</span></th>)}
              <th>Change</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const m = METRICS[r.metric];
              return (
                <tr key={r.metric}>
                  <td>{m.label} <span className="muted">{m.unit}</span></td>
                  {r.byRound.map((c, i) => (
                    <td key={testRounds[i]!.week} className="num">
                      {c ? m.fmt(c.value) : <span className="muted">{testRounds[i]!.start > t ? 'to come' : '—'}</span>}
                    </td>
                  ))}
                  <td className="num">{r.change != null ? describeChange(r.metric, r.change) : <span className="muted">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {charted.length > 0 && (
        <div className="progress-charts">
          {charted.map((r) => {
            const m = METRICS[r.metric];
            const latest = r.points.at(-1)!;
            return (
              <ProgressChart
                key={r.metric}
                label={m.label}
                unit={m.unit}
                fmt={m.fmt}
                points={r.points}
                pad={m.lowerIsBetter ? 4 : 5}
                lowerIsBetter={m.lowerIsBetter}
                sub={r.change != null ? `${describeChange(r.metric, r.change)} since ${formatShortDate(r.points[0]!.date)}` : `first test ${formatShortDate(latest.date)}`}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}

function ZoneTable({ title, rows }: { title: string; rows: ZoneRow[] }) {
  return (
    <div>
      <h3>{title}</h3>
      <table className="mini">
        <thead><tr><th>Zone</th><th>Name</th><th>Range</th><th>Yours</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.zone}><td>{r.zone}</td><td>{r.name}</td><td>{r.range}</td><td>{r.value}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

/** One sport's thresholds on a line: the sport, then each value with its unit. */
function ThRow({ sport, label = sport, cells }: { sport: 'Swim' | 'Ride' | 'Run'; label?: string; cells: Array<[string, string | null, string]> }) {
  return (
    <div className="th-row">
      <span className="th-sport"><i style={{ background: SPORT_COLOR[sport] }} />{label}</span>
      {cells.map(([name, value, unit]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value ?? '—'}{value && <small> {unit}</small>}</dd>
        </div>
      ))}
    </div>
  );
}

export function ZonesTestsView({ athlete, onChange }: { athlete: Athlete | null; onChange: () => Promise<unknown> }) {
  const [kind, setKind] = useState<TestKind>('css');
  const [date, setDate] = useState(todayLocal());
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  if (!athlete) return <section className="card"><p className="hint">Loading…</p></section>;
  const th = athlete.thresholds;
  const bikeLthr = bikeLthrOf(th);
  const tests = [...athlete.tests].sort((x, y) => y.date.localeCompare(x.date));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    let test: NewTestResult;
    const n = (x: string) => (x.trim() === '' ? undefined : Number(x));
    if (kind === 'css') {
      const t400 = parseDuration(a);
      const t200 = parseDuration(b);
      if (!(t400 > t200 && t200 > 0)) return setMsg('Enter both times as m:ss, with the 400 m slower than the 200 m.');
      test = { kind, date, t400, t200 };
    } else if (kind === 'bike-30') test = { kind, date, avgHrLast20: n(a), avgPower30: n(b) };
    else if (kind === 'run-30') test = { kind, date, avgHrLast20: n(a), distanceKm: n(b) };
    else test = { kind, date, avgPower20: Number(a) };
    try {
      const saved = await api.addTest(test);
      setA('');
      setB('');
      setMsg(saved.sync ? `Saved. ${saved.sync}` : 'Saved. Your zones and upcoming workouts now use it.');
      await onChange();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const fields: Record<TestKind, Array<{ label: string; placeholder: string; required: boolean; type?: string }>> = {
    css: [{ label: '400 m time (m:ss)', placeholder: '8:10', required: true }, { label: '200 m time (m:ss)', placeholder: '3:52', required: true }],
    'bike-30': [{ label: 'Avg HR, last 20 min (bpm) → LTHR', placeholder: '158', required: false, type: 'number' }, { label: 'Avg power, full 30 min (W) → FTP', placeholder: 'optional', required: false, type: 'number' }],
    'run-30': [{ label: 'Avg HR, last 20 min (bpm) → LTHR', placeholder: '168', required: false, type: 'number' }, { label: 'Distance in 30 min (km) → threshold pace', placeholder: '6.0', required: false, type: 'number' }],
    'ftp-20': [{ label: 'Avg power, 20 min (W) → FTP = 95%', placeholder: '230', required: true, type: 'number' }],
  };

  return (
    <>
      <section className="card">
        <h2>Thresholds</h2>
        <div className="th-grid">
          <ThRow sport="Swim" cells={[['CSS', th.cssSecPer100 ? formatPace(th.cssSecPer100) : null, '/100m']]} />
          <ThRow sport="Ride" label="Bike" cells={[['FTP', th.ftp ? String(th.ftp) : null, 'W'], ['LTHR', bikeLthr ? `${bikeLthr.estimated ? '~' : ''}${bikeLthr.bpm}` : null, 'bpm']]} />
          <ThRow sport="Run" cells={[['Pace', th.runPaceSecPerKm ? formatPace(th.runPaceSecPerKm) : null, '/km'], ['LTHR', th.runLthr ? String(th.runLthr) : null, 'bpm']]} />
        </div>
        <div className="th-foot">
          <span className="muted">Bike targets</span>
          <div className="segmented">
            {([['power', 'Power'], ['hr', 'Heart rate']] as const).map(([v, l]) => (
              <button key={v} className={th.bikeTarget === v ? 'on' : ''} onClick={async () => { if (th.bikeTarget === v) return; const r = await api.updateSettings({ bikeTarget: v }); setMsg(r.sync ?? null); await onChange(); }}>{l}</button>
            ))}
          </div>
          <button className="secondary th-send" onClick={async () => { const r = await api.syncThresholds(); setMsg(r.dryRun ? 'Demo mode: nothing sent. Add your API key to sync.' : r.updated?.length ? `Updated in intervals.icu: ${r.updated.join('; ')}` : 'No test results to send yet.'); }}>
            Send to intervals.icu
          </button>
        </div>
        {msg && <p className="hint">{msg}</p>}
      </section>

      <Progress tests={athlete.tests} showFtp={th.bikeTarget === 'power'} />

      <section className="card">
        <h2>All results</h2>
        {tests.length ? (
          <ul className="tests">
            {tests.map((t) => (
              <li key={t.id}>
                <span className="date">{formatShortDate(t.date)} {t.date.slice(0, 4)}</span>
                <span title={t.source === 'recording' ? 'From recording' : undefined}>{KIND_LABEL[t.kind].split(':')[0]}</span>
                <span className="value">{describe(t)}{t.hrLeftOut && <span className="muted" title={t.hrLeftOut}> · heart rate left out</span>}</span>
                <button className="link" aria-label="Delete test" onClick={async () => { await api.deleteTest(t.id); await onChange(); }}>✕</button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">No results yet.</p>
        )}
        <details className="add-test">
          <summary>Add a result by hand</summary>
          <form className="test-form" onSubmit={submit}>
            <label>Test<select value={kind} onChange={(e) => { setKind(e.target.value as TestKind); setA(''); setB(''); }}>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
            {fields[kind].map((f, i) => (
              <label key={f.label}>{f.label}<input type={f.type ?? 'text'} step="any" placeholder={f.placeholder} required={f.required} value={i === 0 ? a : b} onChange={(e) => (i === 0 ? setA : setB)(e.target.value)} /></label>
            ))}
            <button type="submit">Save test</button>
          </form>
        </details>
      </section>

      <HealthTests thresholds={th} />

      <section className="card">
        <h2>Training zones</h2>
        <div className="zone-grid">
          <ZoneTable title="Run heart rate (% LTHR)" rows={athlete.zones.runHr} />
          <ZoneTable title="Bike heart rate (% LTHR)" rows={athlete.zones.bikeHr} />
          <ZoneTable title="Bike power (% FTP)" rows={athlete.zones.bikePower} />
          <ZoneTable title="Run pace (% of threshold pace time)" rows={athlete.zones.runPace} />
          <ZoneTable title="Swim pace (vs CSS)" rows={athlete.zones.swim} />
        </div>
      </section>
    </>
  );
}
