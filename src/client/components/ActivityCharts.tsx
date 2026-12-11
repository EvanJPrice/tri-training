import { useEffect, useMemo, useRef, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Map as LeafletMap, CircleMarker } from 'leaflet';
import { sportOf } from '../../shared/compliance.ts';
import type { Track } from '../../shared/track.ts';
import { formatPace } from '../../shared/zones.ts';
import { api } from '../api.ts';

// One request per recording per page load.
const cache = new Map<string, Promise<Track>>();
const load = (id: string) => {
  let p = cache.get(id);
  if (!p) {
    p = api.track(id);
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
};

/** 1:02:05 or 4:05 */
function clock(secs: number): string {
  const s = Math.round(secs);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
/** 1:05 or 0:45, for the time axis. */
const axisClock = (secs: number) => `${Math.floor(secs / 3600)}:${String(Math.floor((secs % 3600) / 60)).padStart(2, '0')}`;

type Row = { t: number; hr: number | null; pace: number | null; watts: number | null; cad: number | null; alt: number | null; dist: number | null };
type Key = Exclude<keyof Row, 't' | 'dist'>;
interface Panel {
  key: Key;
  title: string;
  color: string;
  fmt: (x: number) => string;
  /** Pace: faster is up. */
  reversed?: boolean;
  domain?: [number, number];
  /** When the plain average of the line would mislead (pace: average the speed, then convert). */
  avg?: number | null;
}

const avgOf = (xs: Array<number | null>) => {
  const v = xs.filter((x): x is number => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
/** The p-th fraction of the values, for keeping a stop or a GPS glitch from flattening a chart. */
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))]!;

function panels(track: Track, sport: string | null, rows: Row[]): Panel[] {
  const list: Panel[] = [];
  if (track.hr) list.push({ key: 'hr', title: 'Heart rate', color: '#dc2626', fmt: (x) => `${Math.round(x)} bpm` });
  if (track.speed) {
    const paces = rows.map((r) => r.pace).filter((x): x is number => x != null);
    if (paces.length > 10) {
      if (sport === 'Ride') list.push({ key: 'pace', title: 'Speed', color: '#0ea5e9', fmt: (x) => `${x.toFixed(1)} km/h` });
      else {
        const per = sport === 'Swim' ? 100 : 1000;
        const v = avgOf(paces.map((x) => per / x));
        list.push({ key: 'pace', title: 'Pace', color: '#0ea5e9', fmt: (x) => `${formatPace(x)} /${sport === 'Swim' ? '100m' : 'km'}`, reversed: true, domain: [Math.floor(pct(paces, 0.02) * 0.95), Math.ceil(pct(paces, 0.95) * 1.08)], avg: v ? per / v : null });
      }
    }
  }
  if (track.watts) list.push({ key: 'watts', title: 'Power', color: '#a855f7', fmt: (x) => `${Math.round(x)} W` });
  const cads = rows.map((r) => r.cad).filter((x): x is number => x != null && x > 0);
  // Stops read as zero cadence; zoom in on the moving part so the changes show.
  if (cads.length > 10) list.push({ key: 'cad', title: 'Cadence', color: '#f97316', fmt: (x) => `${Math.round(x)} ${sport === 'Ride' ? 'rpm' : 'spm'}`, domain: [Math.floor(pct(cads, 0.05) * 0.9), Math.ceil(pct(cads, 0.99) * 1.05)], avg: avgOf(cads) });
  const alts = rows.map((r) => r.alt).filter((x): x is number => x != null);
  if (alts.length && Math.max(...alts) - Math.min(...alts) >= 5) list.push({ key: 'alt', title: 'Elevation', color: '#22c55e', fmt: (x) => `${Math.round(x)} m` });
  return list;
}

/** The route on an OpenStreetMap map, with a dot that follows the cursor on the charts. */
function RouteMap({ track, at }: { track: Track; at: number | null }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const cursor = useRef<CircleMarker | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let gone = false;
    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')])
      .then(([mod]) => {
        const L = mod.default ?? mod;
        if (gone || !el.current || !track.route) return;
        const m = L.map(el.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
        // Leaflet wants real colours, so the theme's tokens are read off the page.
        const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        const line = L.polyline(track.route, { color: token('--accent'), weight: 4, opacity: 0.9 }).addTo(m);
        L.circleMarker(track.route[0]!, { radius: 6, color: '#fff', weight: 2, fillColor: '#16a34a', fillOpacity: 1 }).addTo(m).bindTooltip('Start');
        L.circleMarker(track.route.at(-1)!, { radius: 6, color: '#fff', weight: 2, fillColor: '#dc2626', fillOpacity: 1 }).addTo(m).bindTooltip('Finish');
        cursor.current = L.circleMarker(track.route[0]!, { radius: 7, color: '#fff', weight: 2, fillColor: token('--ink'), fillOpacity: 0, opacity: 0 }).addTo(m);
        m.fitBounds(line.getBounds(), { padding: [16, 16] });
        map.current = m;
      })
      .catch(() => setFailed(true));
    return () => {
      gone = true;
      map.current?.remove();
      map.current = null;
      cursor.current = null;
    };
  }, [track]);

  useEffect(() => {
    const c = cursor.current;
    if (!c) return;
    const p = at != null ? track.pos?.[at] : null;
    if (p) c.setLatLng(p).setStyle({ opacity: 1, fillOpacity: 1 });
    else c.setStyle({ opacity: 0, fillOpacity: 0 });
  }, [at, track]);

  if (failed) return null;
  return <div ref={el} className="route-map" role="img" aria-label="Map of the route" />;
}

/**
 * How a recording went, like the activity page on a Garmin: the route on a map, then heart rate, pace or speed,
 * power, cadence and elevation over time. Touch or hover a chart to read every line at that moment.
 */
export function ActivityCharts({ id, type }: { id: string; type: string }) {
  const [track, setTrack] = useState<Track | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const sport = sportOf(type);

  useEffect(() => {
    let gone = false;
    load(id).then((t) => !gone && setTrack(t), (e: Error) => !gone && setErr(e.message));
    return () => {
      gone = true;
    };
  }, [id]);

  const rows = useMemo<Row[]>(() => {
    if (!track) return [];
    return track.t.map((t, i) => {
      const v = track.speed?.[i] ?? null;
      const pace =
        v == null ? null
        : sport === 'Ride' ? Math.round(v * 36) / 10
        : sport === 'Swim' ? (v > 0.3 ? Math.round(100 / v) : null)
        : v > 0.8 ? Math.round(1000 / v) : null;
      return { t, hr: track.hr?.[i] ?? null, pace, watts: track.watts?.[i] ?? null, cad: track.cadence?.[i] || null, alt: track.alt?.[i] ?? null, dist: track.dist?.[i] ?? null };
    });
  }, [track, sport]);

  if (err) return <p className="hint">Charts: {err}</p>;
  if (!track) return <p className="hint">Loading the recording…</p>;
  if (rows.length < 10) return null;
  const list = panels(track, sport, rows);
  const cur = at != null ? rows[at] : null;
  const distText = (m: number) => (sport === 'Swim' ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`);

  return (
    <div className="activity-charts">
      {track.route && <RouteMap track={track} at={at} />}
      <div className="ac-readout" aria-live="off">
        {cur ? (
          <>
            <span><b>{clock(cur.t)}</b></span>
            {cur.dist != null && <span>{distText(cur.dist)}</span>}
            {list.map((p) => (cur[p.key] != null ? <span key={p.key}><i style={{ background: p.color }} />{p.fmt(cur[p.key]!)}</span> : null))}
          </>
        ) : null}
      </div>
      {list.map((p) => {
        const avg = p.avg !== undefined ? p.avg : avgOf(rows.map((r) => r[p.key]));
        return (
          <div key={p.key} className="ac-panel">
            <div className="ac-title">
              <span>{p.title}</span>
              {avg != null && <span className="muted">avg {p.fmt(avg)}</span>}
            </div>
            <ResponsiveContainer width="100%" height={96}>
              <AreaChart
                data={rows}
                syncId={`act-${id}`}
                syncMethod="index"
                margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
                onMouseMove={(s) => (s.activeTooltipIndex != null ? setAt(Number(s.activeTooltipIndex)) : undefined)}
                onMouseLeave={() => setAt(null)}
              >
                <CartesianGrid stroke="var(--track)" vertical={false} />
                <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={axisClock} minTickGap={40} tick={{ fontSize: 11, fill: 'var(--muted)' }} axisLine={false} tickLine={false} />
                <YAxis
                  reversed={p.reversed}
                  domain={p.domain ?? ['auto', 'auto']}
                  allowDataOverflow={!!p.domain}
                  tickFormatter={(x: number) => (p.key === 'pace' && p.reversed ? formatPace(x) : String(Math.round(x)))}
                  tick={{ fontSize: 11, fill: 'var(--muted)' }}
                  width={40}
                  axisLine={false}
                  tickLine={false}
                  tickCount={3}
                />
                <Tooltip content={() => null} cursor={{ stroke: 'var(--ink)', strokeWidth: 1 }} />
                {avg != null && <ReferenceLine y={avg} stroke={p.color} strokeDasharray="4 3" strokeOpacity={0.7} />}
                <Area isAnimationActive={false} type="monotone" dataKey={p.key} stroke={p.color} strokeWidth={1.5} fill={p.color} fillOpacity={0.18} baseValue={p.reversed ? p.domain![1] : p.domain ? p.domain[0] : 'dataMin'} connectNulls={false} dot={false} activeDot={{ r: 3 }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        );
      })}
    </div>
  );
}
