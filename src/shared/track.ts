// One recording's samples, cut down for charts and a map, like the activity page on a Garmin.
// intervals.icu sends one sample a second (GET /activity/{id}/streams.json): about 15,000 for a 4-hour ride. Charts
// don't need more points than the screen has pixels, so samples are averaged into at most MAX_POINTS buckets.

export const TRACK_TYPES = 'time,heartrate,distance,watts,cadence,velocity_smooth,altitude,latlng';
const MAX_POINTS = 600;
const MAX_ROUTE = 1500;

/** As intervals.icu sends it. latlng carries latitude in `data` and longitude in `data2`. */
export type RawStream = { type: string; data?: (number | null)[]; data2?: (number | null)[]; allNull?: boolean };

export interface Track {
  /** Seconds from the start, one per point. */
  t: number[];
  /** Metres from the start. */
  dist: (number | null)[] | null;
  hr: (number | null)[] | null;
  watts: (number | null)[] | null;
  /** Running: steps a minute (both feet). Cycling: rpm. Swimming: strokes a minute. */
  cadence: (number | null)[] | null;
  /** m/s */
  speed: (number | null)[] | null;
  /** Metres above sea level. */
  alt: (number | null)[] | null;
  /** [lat, lng], one per point (for the chart cursor on the map). */
  pos: Array<[number, number] | null> | null;
  /** The whole route for the map line, at more detail than `pos`. */
  route: Array<[number, number]> | null;
}

const useful = (xs: (number | null)[] | undefined) => !!xs && xs.some((x) => x != null && x !== 0);
const round = (x: number, dp: number) => Math.round(x * 10 ** dp) / 10 ** dp;

/** Averages each bucket of samples (ignoring gaps); null where a bucket has none. */
function bucket(xs: (number | null)[], n: number, size: number, dp: number): (number | null)[] {
  const out: (number | null)[] = [];
  for (let b = 0; b < n; b++) {
    let sum = 0;
    let count = 0;
    for (let i = Math.floor(b * size); i < Math.min(xs.length, Math.floor((b + 1) * size)); i++) {
      const x = xs[i];
      if (x != null) {
        sum += x;
        count++;
      }
    }
    out.push(count ? round(sum / count, dp) : null);
  }
  return out;
}

/** `type` is the activity type (Run, Ride, VirtualRide, Swim…): watches record running cadence one foot at a time. */
export function trackOf(streams: RawStream[], type: string): Track {
  const get = (k: string) => streams.find((s) => s.type === k && !s.allNull);
  const time = (get('time')?.data ?? []).map((x) => x ?? 0);
  const len = time.length;
  const n = Math.min(len, MAX_POINTS);
  const size = len / Math.max(1, n);
  const series = (k: string, dp = 0, scale = 1) => {
    const xs = get(k)?.data;
    return useful(xs) ? bucket(scale === 1 ? xs! : xs!.map((x) => (x == null ? null : x * scale)), n, size, dp) : null;
  };
  const isRun = /run/i.test(type);

  const ll = get('latlng');
  const lat = ll?.data;
  const lng = ll?.data2;
  const at = (i: number): [number, number] | null => {
    const a = lat?.[i];
    const b = lng?.[i];
    return a != null && b != null && (a !== 0 || b !== 0) ? [round(a, 5), round(b, 5)] : null;
  };
  let pos: Track['pos'] = null;
  let route: Track['route'] = null;
  if (lat && lng && lat.some((x) => x != null && x !== 0)) {
    pos = Array.from({ length: n }, (_, b) => {
      for (let i = Math.floor(b * size); i < Math.min(len, Math.floor((b + 1) * size)); i++) {
        const p = at(i);
        if (p) return p;
      }
      return null;
    });
    const step = Math.max(1, Math.ceil(len / MAX_ROUTE));
    route = [];
    for (let i = 0; i < len; i += step) {
      const p = at(i);
      if (p) route.push(p);
    }
  }

  return {
    t: Array.from({ length: n }, (_, b) => time[Math.min(len - 1, Math.floor(b * size))]! - (time[0] ?? 0)),
    dist: series('distance', 0),
    hr: series('heartrate'),
    watts: series('watts'),
    cadence: series('cadence', 0, isRun ? 2 : 1),
    speed: series('velocity_smooth', 2),
    alt: series('altitude', 1),
    pos,
    route: route && route.length > 1 ? route : null,
  };
}
