// One recording in detail, for the workout drawer: what intervals.icu worked out from the file
// (GET /activity/{id}?intervals=true), cut down to what the dashboard shows.

export interface ZoneTimes {
  /** Seconds in each zone, Z1 first. */
  secs: number[];
  /** Each zone's top: bpm for heart rate, % of FTP for power (the last is open-ended). */
  tops: number[];
}

export interface Lap {
  label: string;
  /** WORK or RECOVERY, as intervals.icu tells them apart. */
  type: string | null;
  secs: number;
  distanceM: number | null;
  avgWatts: number | null;
  np: number | null;
  avgHr: number | null;
  maxHr: number | null;
  cadence: number | null;
  /** m/s */
  speed: number | null;
}

export interface RecordingDetail {
  id: string;
  name: string | null;
  type: string;
  start: string;
  device: string | null;
  indoor: boolean;
  movingSecs: number | null;
  elapsedSecs: number | null;
  distanceM: number | null;
  /** m/s */
  avgSpeed: number | null;
  elevationM: number | null;
  avgWatts: number | null;
  /** Normalized power. */
  np: number | null;
  /** Intensity factor: NP / FTP. */
  ifactor: number | null;
  /** Variability index: NP / average power. */
  vi: number | null;
  ftp: number | null;
  cadence: number | null;
  avgHr: number | null;
  maxHr: number | null;
  /** Aerobic decoupling, %: how far heart rate drifted against power or pace, first half to second. */
  decoupling: number | null;
  /** Efficiency factor: NP (or speed) per heartbeat. */
  ef: number | null;
  tss: number | null;
  /** What the load was worked out from. */
  tssFrom: 'power' | 'heart rate' | 'pace' | null;
  calories: number | null;
  rpe: number | null;
  /** 1 (strong) … 5 (weak), intervals.icu's scale. */
  feel: number | null;
  poolLength: number | null;
  lengths: number | null;
  hrZones: ZoneTimes | null;
  powerZones: ZoneTimes | null;
  /** The intervals intervals.icu found (or your laps), when there's more than one. */
  laps: Lap[];
}

type Raw = Record<string, unknown>;
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const str = (x: unknown): string | null => (typeof x === 'string' && x ? x : null);
const round = (x: number | null, dp = 0) => (x == null ? null : Math.round(x * 10 ** dp) / 10 ** dp);

function zones(secs: unknown, tops: unknown): ZoneTimes | null {
  const s = Array.isArray(secs) ? secs.map((z) => num(typeof z === 'object' && z ? (z as Raw).secs : z)) : [];
  const t = Array.isArray(tops) ? tops.map(num) : [];
  // Power zone times come as {id: 'Z1', secs}, plus a sweet-spot entry that overlaps them: keep Z1… only.
  const ids = Array.isArray(secs) ? secs.map((z) => (typeof z === 'object' && z ? String((z as Raw).id ?? '') : '')) : [];
  const keep = s.map((_, i) => !ids[i] || /^Z\d$/.test(ids[i]!));
  const out = s.filter((_, i) => keep[i]).map((v) => v ?? 0);
  if (!out.length || !out.some((v) => v > 0) || t.length < out.length || t.some((v) => v == null)) return null;
  return { secs: out, tops: (t as number[]).slice(0, out.length) };
}

export function recordingDetail(a: Raw): RecordingDetail {
  const tss = num(a.icu_training_load);
  const power = num(a.icu_average_watts) != null && a.device_watts !== false;
  const np = power ? num(a.icu_weighted_avg_watts) : null;
  const intensity = num(a.icu_intensity);
  // Watches record running cadence one foot at a time; double it for steps a minute, as Garmin shows it.
  const steps = (x: number | null) => (x != null && /run/i.test(str(a.type) ?? '') ? x * 2 : x);
  const laps = (Array.isArray(a.icu_intervals) ? (a.icu_intervals as Raw[]) : []).map((x, i) => ({
    label: str(x.label) ?? `${i + 1}`,
    type: str(x.type),
    secs: num(x.moving_time) ?? num(x.elapsed_time) ?? 0,
    distanceM: num(x.distance),
    avgWatts: power ? round(num(x.average_watts)) : null,
    np: power ? round(num(x.weighted_average_watts)) : null,
    avgHr: round(num(x.average_heartrate)),
    maxHr: round(num(x.max_heartrate)),
    cadence: round(steps(num(x.average_cadence))),
    speed: num(x.average_speed),
  }));
  return {
    id: String(a.id),
    name: str(a.name),
    type: str(a.type) ?? 'Workout',
    start: str(a.start_date_local) ?? '',
    device: str(a.device_name),
    indoor: a.trainer === true,
    movingSecs: num(a.moving_time),
    elapsedSecs: num(a.elapsed_time),
    distanceM: num(a.distance),
    avgSpeed: num(a.average_speed),
    elevationM: a.trainer === true ? null : round(num(a.total_elevation_gain)),
    avgWatts: power ? round(num(a.icu_average_watts)) : null,
    np,
    ifactor: power && intensity != null ? round(intensity / 100, 2) : null,
    vi: power ? round(num(a.icu_variability_index), 2) : null,
    ftp: num(a.icu_ftp),
    cadence: round(steps(num(a.average_cadence))),
    avgHr: round(num(a.average_heartrate)),
    maxHr: round(num(a.max_heartrate)),
    decoupling: round(num(a.decoupling), 1),
    ef: round(num(a.icu_efficiency_factor), 2),
    tss,
    tssFrom: tss == null ? null : tss === num(a.power_load) ? 'power' : tss === num(a.hr_load) ? 'heart rate' : tss === num(a.pace_load) ? 'pace' : null,
    calories: num(a.calories),
    rpe: num(a.icu_rpe),
    feel: num(a.feel),
    poolLength: num(a.pool_length),
    lengths: num(a.lengths),
    hrZones: zones(a.icu_hr_zone_times, a.icu_hr_zones),
    powerZones: power ? zones(a.icu_zone_times, a.icu_power_zones) : null,
    laps: laps.length > 1 ? laps : [],
  };
}
