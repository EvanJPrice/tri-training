import { useEffect, useState, type ReactNode } from 'react';
import { sportOf } from '../../shared/compliance.ts';
import { fmtClock } from '../../shared/schedule.ts';
import type { ActivitySummary } from '../../shared/types.ts';
import type { RecordingDetail, ZoneTimes } from '../../shared/recording.ts';
import { formatPace } from '../../shared/zones.ts';
import { api } from '../api.ts';
import { ActivityCharts } from './ActivityCharts.tsx';
import { fmtDuration } from './format.ts';
import { GlossaryLink } from './GlossaryView.tsx';

// One request per recording per page load.
const cache = new Map<string, Promise<RecordingDetail>>();
const load = (id: string) => {
  let p = cache.get(id);
  if (!p) {
    p = api.recording(id);
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
};

/** Z1 cool to Z7 hot. */
const ZONE_COLOR = ['#94a3b8', '#0ea5e9', '#22c55e', '#eab308', '#f97316', '#ef4444', '#a855f7'];

/** 1:02:05 or 4:05 */
function clock(secs: number): string {
  const s = Math.round(secs);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

const startOf = (r: { start: string }) => fmtClock(r.start.slice(11, 16));

function speed(mps: number | null, sport: string | null): string | null {
  if (!mps) return null;
  if (sport === 'Run') return `${formatPace(1000 / mps)} /km`;
  if (sport === 'Swim') return `${formatPace(100 / mps)} /100m`;
  return `${(mps * 3.6).toFixed(1)} km/h`;
}

function distance(m: number | null, sport: string | null): string | null {
  if (!m) return null;
  return sport === 'Swim' ? `${Math.round(m).toLocaleString()} m` : `${(m / 1000).toFixed(1)} km`;
}

const FEEL = ['', 'Strong', 'Good', 'Normal', 'Poor', 'Weak'];

/** The rows of the comparison table: label, then one value per recording (null = not recorded). */
function rows(list: RecordingDetail[]): Array<[ReactNode, Array<string | null>]> {
  const sport = sportOf(list[0]!.type);
  const all: Array<[ReactNode, (r: RecordingDetail) => string | null]> = [
    ['Start', startOf],
    ['Moving time', (r) => (r.movingSecs ? clock(r.movingSecs) : null)],
    ['Elapsed', (r) => (r.elapsedSecs && r.movingSecs && r.elapsedSecs - r.movingSecs >= 60 ? clock(r.elapsedSecs) : null)],
    ['Distance', (r) => distance(r.distanceM, sport)],
    [sport === 'Ride' ? 'Avg speed' : 'Avg pace', (r) => speed(r.avgSpeed, sport)],
    ['Pool', (r) => (r.poolLength ? `${r.poolLength} m${r.lengths ? ` · ${r.lengths} lengths` : ''}` : null)],
    ['Avg power', (r) => (r.avgWatts != null ? `${r.avgWatts} W` : null)],
    [<GlossaryLink id="np">NP</GlossaryLink>, (r) => (r.np != null ? `${r.np} W` : null)],
    [<GlossaryLink id="if">IF</GlossaryLink>, (r) => (r.ifactor != null ? r.ifactor.toFixed(2) : null)],
    [<GlossaryLink id="vi">VI</GlossaryLink>, (r) => (r.vi != null ? r.vi.toFixed(2) : null)],
    ['Cadence', (r) => (r.cadence ? `${r.cadence} ${sport === 'Run' ? 'spm' : 'rpm'}` : null)],
    ['Avg HR', (r) => (r.avgHr ? `${r.avgHr} bpm` : null)],
    ['Max HR', (r) => (r.maxHr ? `${r.maxHr} bpm` : null)],
    [<GlossaryLink id="decoupling">Decoupling</GlossaryLink>, (r) => (r.decoupling != null ? `${r.decoupling > 0 ? '+' : ''}${r.decoupling}%` : null)],
    [<GlossaryLink id="ef">EF</GlossaryLink>, (r) => (r.ef != null ? r.ef.toFixed(2) : null)],
    ['Elevation', (r) => (r.elevationM ? `${r.elevationM} m` : null)],
    ['TSS', (r) => (r.tss != null ? `${Math.round(r.tss)}${r.tssFrom ? ` · ${r.tssFrom}` : ''}` : null)],
    ['Calories', (r) => (r.calories ? `${Math.round(r.calories)}` : null)],
    ['Effort / feel', (r) => [r.rpe ? `RPE ${r.rpe}` : '', r.feel ? FEEL[r.feel] ?? '' : ''].filter(Boolean).join(' · ') || null],
    ['Recorded on', (r) => [r.device, r.indoor ? 'indoor' : ''].filter(Boolean).join(' · ') || null],
  ];
  return all.map(([label, f]): [ReactNode, Array<string | null>] => [label, list.map(f)]).filter(([, v]) => v.some((x) => x));
}

/** Time in each zone as one stacked bar, with the zones you spent time in listed under it. */
function ZoneBar({ title, z, unit }: { title: string; z: ZoneTimes; unit: string }) {
  const total = z.secs.reduce((a, b) => a + b, 0);
  const range = (i: number) => {
    const lo = i === 0 ? 0 : z.tops[i - 1]!;
    const hi = z.tops[i]!;
    return i === 0 ? `< ${hi}${unit}` : hi >= 999 || i === z.tops.length - 1 ? `> ${lo}${unit}` : `${lo}–${hi}${unit}`;
  };
  return (
    <div className="zone-bar">
      <div className="zb-title">{title}</div>
      <div className="zb-track" role="img" aria-label={`${title}: ${z.secs.map((s, i) => `Z${i + 1} ${Math.round((s / total) * 100)}%`).join(', ')}`}>
        {z.secs.map((s, i) => (s > 0 ? <i key={i} style={{ width: `${(s / total) * 100}%`, background: ZONE_COLOR[i] }} title={`Z${i + 1} (${range(i)}): ${clock(s)}`} /> : null))}
      </div>
      <div className="zb-legend">
        {z.secs.map((s, i) =>
          s / total >= 0.01 ? (
            <span key={i}><i style={{ background: ZONE_COLOR[i] }} />Z{i + 1} {clock(s)} <span className="muted">{Math.round((s / total) * 100)}%</span></span>
          ) : null,
        )}
      </div>
    </div>
  );
}

function Laps({ r }: { r: RecordingDetail }) {
  const sport = sportOf(r.type);
  const has = (k: 'avgWatts' | 'avgHr' | 'cadence' | 'speed' | 'distanceM') => r.laps.some((l) => l[k] != null);
  return (
    <div className="table-scroll">
      <table className="mini laps">
        <thead>
          <tr>
            <th>#</th><th>Time</th>
            {has('distanceM') && <th>Dist</th>}
            {has('avgWatts') && <th>Power</th>}
            {has('avgHr') && <th>HR</th>}
            {has('cadence') && <th>Cad</th>}
            {has('speed') && <th>{sport === 'Ride' ? 'Speed' : 'Pace'}</th>}
          </tr>
        </thead>
        <tbody>
          {r.laps.map((l, i) => (
            <tr key={i} className={l.type === 'WORK' ? 'work' : undefined}>
              <td>{l.label}</td>
              <td>{clock(l.secs)}</td>
              {has('distanceM') && <td>{distance(l.distanceM, sport) ?? ''}</td>}
              {has('avgWatts') && <td>{l.avgWatts != null ? `${l.avgWatts} W` : ''}</td>}
              {has('avgHr') && <td>{l.avgHr ?? ''}{l.maxHr ? <span className="muted"> / {l.maxHr}</span> : null}</td>}
              {has('cadence') && <td>{l.cadence ?? ''}</td>}
              {has('speed') && <td>{speed(l.speed, sport) ?? ''}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The recordings behind a workout, from intervals.icu: one, or each part of a workout recorded in parts. First the
 * map and charts (ActivityCharts), then the numbers side by side in a table, each one's time in zones and intervals.
 */
export function Recordings({ a }: { a: ActivitySummary }) {
  const parts = a.parts ?? [a];
  const [list, setList] = useState<RecordingDetail[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const manual = a.source === 'MANUAL';
  const ids = parts.map((p) => String(p.id)).join(',');
  useEffect(() => {
    if (manual) return;
    let gone = false;
    Promise.all(ids.split(',').map(load)).then((l) => !gone && setList(l), (e: Error) => !gone && setErr(e.message));
    return () => {
      gone = true;
    };
  }, [ids, manual]);
  if (manual) return null;

  const multi = parts.length > 1;
  const label = (i: number) => `Part ${i + 1}`;

  return (
    <>
      <h3>How it went</h3>
      {parts.map((p, i) => (
        <div key={p.id} className="rec-part">
          {multi && <h4>{label(i)}</h4>}
          <ActivityCharts id={String(p.id)} type={p.type} />
        </div>
      ))}
      <details className="more recordings" open>
        <summary>{multi ? `The ${parts.length} recordings` : 'Recording details'}</summary>
        {err ? (
          <p className="hint">{err}</p>
        ) : !list ? (
          <p className="hint">Loading from intervals.icu…</p>
        ) : (
          <>
            <div className="table-scroll">
              <table className="mini rec-table">
                {multi && (
                  <thead>
                    <tr><th />{list.map((r, i) => <th key={r.id}>{label(i)}<div className="muted rec-name">{r.name ?? r.type}</div></th>)}</tr>
                  </thead>
                )}
                <tbody>
                  {rows(list).map(([k, v], i) => (
                    <tr key={i}><td className="muted">{k}</td>{v.map((x, j) => <td key={j}>{x ?? '—'}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
            {list.map((r, i) => (
              <div key={r.id} className="rec-part">
                {multi && <h4>{label(i)} · {startOf(r)} · {fmtDuration(r.movingSecs ?? 0)}</h4>}
                {r.powerZones && <ZoneBar title={`Power zones (FTP ${r.ftp ?? '?'} W)`} z={r.powerZones} unit="%" />}
                {r.hrZones && <ZoneBar title="Heart rate zones" z={r.hrZones} unit=" bpm" />}
                {r.laps.length > 0 && <Laps r={r} />}
                <a className="hint" href={`https://intervals.icu/activities/${encodeURIComponent(r.id)}`} target="_blank" rel="noreferrer">Open in intervals.icu ↗</a>
              </div>
            ))}
          </>
        )}
      </details>
    </>
  );
}
