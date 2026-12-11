// Turns a plan week into concrete workouts written in intervals.icu workout syntax,
// using the athlete's current CSS, FTP and LTHR. intervals.icu then sends them to Garmin.
//
// Weekly structure follows Joe Friel's iron-distance guidance for first-timers (70.3 plans are the same shape, shorter):
// - Time by sport starts from Friel's split: swim 20%, bike 50%, run 30%. Three rides a week (the long ride,
//   a quality ride, an easy aerobic ride), as in his first-timer plan and 80/20 Triathlon's Level 1.
// - Saturday long run (run-walk 9:1 from the start), Sunday long ride — never the long run the day after the long ride.
// - A second key run of 60–90 min on hills, at least 72 h from the long run; other runs under an hour, easy.
// - Build: one brick only — 15 min at goal effort straight off the long ride.
// - A "Big Day" rehearsal: 1 h swim, 5 h ride, 2 h run at race effort (40 min, 2.5 h and 1 h before a 70.3).
// - The profile's extras (profile.ts): notes on the race course and heat in the last weeks, a weekly run club,
//   a swim class that takes the plan's swim on its day while it runs, a knee to look after, cadence notes.

import { addDays, daysBetween } from './dates.ts';
import { getWeek, PROFILE, RACE_DATE, RACE_DISTANCE, UID_PREFIX, weekForDate } from './plan.ts';
import { DISTANCES, goalNote, type Distance } from './profile.ts';
import type { Block, Phase, PlanEdits, PlanWeek, PlannedRace, PlannedSession, Sport, Step, Thresholds } from './types.ts';
import { buildStrength, strengthDays, type StrengthSessionKind } from './strength.ts';
import { plannedTss } from './tss.ts';
import { formatPace } from './zones.ts';

export type SessionKind =
  | 'swim_technique'
  | 'swim_css'
  | 'swim_endurance'
  | 'swim_ow'
  | 'swim_css_test'
  | 'swim_club'
  | 'swim_club_easy'
  | 'bike_cadence'
  | 'bike_endurance'
  | 'bike_tempo'
  | 'bike_me'
  | 'bike_race_intervals'
  | 'bike_long'
  | 'bike_race_long'
  | 'bike_test'
  | 'run_easy'
  | 'run_club'
  | 'run_hills'
  | 'run_long'
  | 'run_long_race'
  | 'run_test'
  | 'brick_run'
  | 'bigday_swim'
  | 'bigday_bike'
  | 'bigday_run'
  | 'half_swim'
  | 'half_bike'
  | 'half_run';

type Role = 'longRide' | 'longRun' | 'keyRun' | 'club' | 'brick' | 'absorb' | 'easyRide';

interface TemplateEntry {
  dow: number; // 0 = Monday
  kind: SessionKind;
  share: number; // share of the week's endurance minutes
  role?: Role;
}

// Mon club run (if you have one) · Tue swim + quality bike · Wed key run · Thu swim + easy bike · Fri swim · Sat long run · Sun long ride
// Shares are of the week's minutes after the club run (a fixed length). They put about half the
// week on the bike, a fifth to a quarter in the pool and the rest running (Friel: 20 / 50 / 30).
function template(
  k: { swimA: SessionKind; bike: SessionKind; keyRun: SessionKind; swimB: SessionKind; swimC: SessionKind; longRun: SessionKind; longRide: SessionKind },
  s: { swimA: number; bike: number; keyRun: number; swimB: number; easyRide: number; swimC: number; longRun: number; longRide: number; brick?: number },
): TemplateEntry[] {
  const t: TemplateEntry[] = [
    { dow: 0, kind: 'run_club', share: 0, role: 'club' },
    { dow: 1, kind: k.swimA, share: s.swimA },
    { dow: 1, kind: k.bike, share: s.bike, role: 'absorb' },
    { dow: 2, kind: k.keyRun, share: s.keyRun, role: 'keyRun' },
    { dow: 3, kind: k.swimB, share: s.swimB },
    { dow: 3, kind: 'bike_endurance', share: s.easyRide, role: 'easyRide' },
    { dow: 4, kind: k.swimC, share: s.swimC },
    { dow: 5, kind: k.longRun, share: s.longRun, role: 'longRun' },
    { dow: 6, kind: k.longRide, share: s.longRide, role: 'longRide' },
  ];
  if (s.brick) t.push({ dow: 6, kind: 'brick_run', share: s.brick, role: 'brick' });
  const total = t.reduce((a, e) => a + e.share, 0);
  if (Math.abs(total - 1) > 1e-6) throw new Error(`Template shares sum to ${total}`);
  return t;
}

const PREP_SHARES = { swimA: 0.11, bike: 0.15, keyRun: 0.09, swimB: 0.1, easyRide: 0.11, swimC: 0.09, longRun: 0.11, longRide: 0.24 };
const BASE_SHARES = { swimA: 0.08, bike: 0.15, keyRun: 0.1, swimB: 0.08, easyRide: 0.11, swimC: 0.075, longRun: 0.135, longRide: 0.27 };
const BASE3_SHARES = { swimA: 0.075, bike: 0.14, keyRun: 0.1, swimB: 0.07, easyRide: 0.1, swimC: 0.07, longRun: 0.145, longRide: 0.3 };
const BUILD_SHARES = { swimA: 0.07, bike: 0.12, keyRun: 0.08, swimB: 0.065, easyRide: 0.085, swimC: 0.065, longRun: 0.17, longRide: 0.33, brick: 0.015 };

type TrainingPhase = Exclude<Phase, 'Race' | 'Transition'>;

const TEMPLATES: Record<TrainingPhase, TemplateEntry[]> = {
  Prep: template(
    { swimA: 'swim_technique', bike: 'bike_cadence', keyRun: 'run_easy', swimB: 'swim_endurance', swimC: 'swim_technique', longRun: 'run_long', longRide: 'bike_long' },
    PREP_SHARES,
  ),
  'Base 1': template(
    { swimA: 'swim_technique', bike: 'bike_cadence', keyRun: 'run_easy', swimB: 'swim_endurance', swimC: 'swim_endurance', longRun: 'run_long', longRide: 'bike_long' },
    BASE_SHARES,
  ),
  'Base 2': template(
    { swimA: 'swim_css', bike: 'bike_tempo', keyRun: 'run_hills', swimB: 'swim_endurance', swimC: 'swim_technique', longRun: 'run_long', longRide: 'bike_long' },
    BASE_SHARES,
  ),
  'Base 3': template(
    { swimA: 'swim_css', bike: 'bike_tempo', keyRun: 'run_hills', swimB: 'swim_endurance', swimC: 'swim_ow', longRun: 'run_long', longRide: 'bike_long' },
    BASE3_SHARES,
  ),
  'Build 1': template(
    { swimA: 'swim_css', bike: 'bike_me', keyRun: 'run_hills', swimB: 'swim_endurance', swimC: 'swim_ow', longRun: 'run_long', longRide: 'bike_race_long' },
    BUILD_SHARES,
  ),
  'Build 2': template(
    { swimA: 'swim_css', bike: 'bike_me', keyRun: 'run_hills', swimB: 'swim_endurance', swimC: 'swim_ow', longRun: 'run_long_race', longRide: 'bike_race_long' },
    BUILD_SHARES,
  ),
  Peak: template(
    { swimA: 'swim_css', bike: 'bike_race_intervals', keyRun: 'run_hills', swimB: 'swim_endurance', swimC: 'swim_ow', longRun: 'run_long_race', longRide: 'bike_race_long' },
    BUILD_SHARES,
  ),
};

// Rest weeks drop the intensity as well as the volume.
const EASY_SWAP: Partial<Record<SessionKind, SessionKind>> = {
  bike_tempo: 'bike_endurance',
  bike_me: 'bike_endurance',
  bike_race_intervals: 'bike_endurance',
  bike_race_long: 'bike_long',
  run_hills: 'run_easy',
  run_long_race: 'run_long',
  swim_css: 'swim_endurance',
  swim_club: 'swim_club_easy',
};

/** "Make it easy" in the dashboard: the hard session's easy counterpart. */
const MAKE_EASY: Partial<Record<SessionKind, SessionKind>> = {
  ...EASY_SWAP,
  swim_css_test: 'swim_technique',
  bike_test: 'bike_endurance',
  run_test: 'run_easy',
  brick_run: 'run_easy',
};

type Caps = Record<TrainingPhase, { longRide: number; longRun: number; keyRun: number; brick: number; swimM: number }>;

// Caps in minutes (swims in metres). Long run tops out at 2.5 h (Friel: "no more than three hours").
const CAPS_FULL: Caps = {
  Prep: { longRide: 120, longRun: 60, keyRun: 50, brick: 0, swimM: 2000 },
  'Base 1': { longRide: 150, longRun: 75, keyRun: 60, brick: 0, swimM: 2500 },
  'Base 2': { longRide: 210, longRun: 105, keyRun: 75, brick: 0, swimM: 3000 },
  'Base 3': { longRide: 300, longRun: 150, keyRun: 90, brick: 0, swimM: 3500 },
  'Build 1': { longRide: 330, longRun: 150, keyRun: 90, brick: 15, swimM: 4000 },
  'Build 2': { longRide: 330, longRun: 150, keyRun: 90, brick: 15, swimM: 4000 },
  Peak: { longRide: 240, longRun: 90, keyRun: 60, brick: 15, swimM: 3000 },
};
// 70.3: the long ride tops out at 3.5 h and the long run at 1:45, about race length for each.
const CAPS_HALF: Caps = {
  Prep: { longRide: 90, longRun: 50, keyRun: 45, brick: 0, swimM: 1800 },
  'Base 1': { longRide: 120, longRun: 60, keyRun: 50, brick: 0, swimM: 2200 },
  'Base 2': { longRide: 150, longRun: 75, keyRun: 60, brick: 0, swimM: 2500 },
  'Base 3': { longRide: 180, longRun: 90, keyRun: 70, brick: 0, swimM: 2800 },
  'Build 1': { longRide: 195, longRun: 105, keyRun: 75, brick: 20, swimM: 3000 },
  'Build 2': { longRide: 210, longRun: 105, keyRun: 75, brick: 20, swimM: 3000 },
  Peak: { longRide: 150, longRun: 75, keyRun: 60, brick: 20, swimM: 2500 },
};
const capsFor = (phase: string) => (RACE_DISTANCE === 'half' ? CAPS_HALF : CAPS_FULL)[(phase in CAPS_FULL ? phase : 'Peak') as TrainingPhase];

// ---------- targets ----------

type Intensity = 'recovery' | 'endurance' | 'race' | 'tempo' | 'threshold';

// Targets sit inside Friel's zones (see zones.ts): run HR, bike HR, and bike power (Coggan levels).
const RUN_HR: Record<Intensity, string> = {
  recovery: '75-84% LTHR', // Z1 (< 85%)
  endurance: '85-89% LTHR', // Z2
  race: '87-89% LTHR', // upper Z2: Friel's IRONMAN run effort
  tempo: '90-94% LTHR', // Z3
  threshold: '95-99% LTHR', // Z4
};
const BIKE_POWER: Record<Intensity, string> = {
  recovery: '45-54%', // Z1 (< 55%)
  endurance: '60-72%', // Z2 (55–74%)
  race: '68-72%', // conservative IRONMAN power: the bike sets up the run
  tempo: '80-89%', // upper Z3 (75–89%)
  threshold: '95-100%', // Z4 (90–104%)
};
const BIKE_HR: Record<Intensity, string> = {
  recovery: '70-80% LTHR', // Z1 (< 81%)
  endurance: '81-89% LTHR', // Z2
  race: '84-88% LTHR', // mid–upper Z2
  tempo: '90-93% LTHR', // Z3
  threshold: '94-99% LTHR', // Z4
};

const DEFAULT_CSS = 120; // s/100m, used only to estimate swim durations before the first CSS test

function swimPace(th: Thresholds, intensity: Intensity): string {
  const css = th.cssSecPer100;
  if (css == null) {
    const rel: Record<Intensity, string> = { recovery: 'Z1 Pace', endurance: 'Z2 Pace', race: 'Z2 Pace', tempo: 'Z3 Pace', threshold: '98-102% Pace' };
    return rel[intensity];
  }
  const offsets: Record<Intensity, [number, number]> = { recovery: [10, 15], endurance: [6, 10], race: [5, 8], tempo: [3, 5], threshold: [-1, 2] };
  const [lo, hi] = offsets[intensity];
  return `${formatPace(css + lo)}/100m-${formatPace(css + hi)}/100m Pace`;
}

// ---------- rendering ----------

function fmtDuration(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${h ? `${h}h` : ''}${m ? `${m}m` : ''}${r ? `${r}s` : ''}` || '0s';
}

function renderStep(st: Step): string {
  const dur = st.meters != null ? `${st.meters}mtr` : fmtDuration(st.secs ?? 0);
  return ['-', st.cue, dur, st.target, st.cadence].filter(Boolean).join(' ');
}

export function renderBlocks(blocks: Block[]): string {
  return blocks
    .filter((b) => b.steps.length > 0)
    .map((b) => {
      const header = [b.title, b.reps && b.reps > 1 ? `${b.reps}x` : ''].filter(Boolean).join(' ');
      return [header, ...b.steps.map(renderStep)].filter(Boolean).join('\n');
    })
    .join('\n\n');
}

export function blocksSeconds(blocks: Block[], swimSecPer100 = DEFAULT_CSS + 8): number {
  return blocks.reduce((sum, b) => {
    const one = b.steps.reduce((s, st) => s + (st.secs ?? ((st.meters ?? 0) / 100) * swimSecPer100), 0);
    return sum + one * (b.reps ?? 1);
  }, 0);
}

export function blocksMeters(blocks: Block[]): number {
  return blocks.reduce((sum, b) => sum + b.steps.reduce((s, st) => s + (st.meters ?? 0), 0) * (b.reps ?? 1), 0);
}

// ---------- session builders ----------

interface Built {
  sport: Sport;
  name: string;
  blocks: Block[];
  note?: string;
  target?: PlannedSession['target'];
}

const MIN = 60;
const round5 = (min: number) => Math.max(5, Math.round(min / 5) * 5);
const round100 = (m: number) => Math.max(100, Math.round(m / 100) * 100);
const rest = (secs: number): Step => ({ cue: 'Rest', secs });

function bikeTarget(th: Thresholds, i: Intensity): string {
  return th.bikeTarget === 'power' ? BIKE_POWER[i] : BIKE_HR[i];
}

function bikeSession(th: Thresholds, name: string, mins: number, middle: Block[], note?: string, steady: Intensity = 'endurance'): Built {
  const wu = 15;
  const cd = 10;
  const used = blocksSeconds(middle) / MIN;
  const remaining = Math.max(0, mins - wu - cd - used);
  const blocks: Block[] = [
    { title: 'Warmup', steps: [{ secs: wu * MIN, target: bikeTarget(th, 'recovery') }] },
    ...middle,
    ...(remaining >= 5
      ? [{ title: steady === 'race' ? 'Race effort' : 'Endurance', steps: [{ secs: round5(remaining) * MIN, target: bikeTarget(th, steady), ...(steady === 'endurance' ? { cadence: '85-95rpm' } : {}) }] }]
      : []),
    { title: 'Cooldown', steps: [{ secs: cd * MIN, target: bikeTarget(th, 'recovery') }] },
  ];
  return { sport: 'Ride', name, blocks, note, target: th.bikeTarget === 'power' ? 'POWER' : 'HR' };
}

function runSession(name: string, mins: number, middle: Block[], note?: string, steadyIntensity: Intensity = 'endurance'): Built {
  const used = blocksSeconds(middle) / MIN;
  const steady = Math.max(0, mins - 10 - used);
  // Under 5 minutes of steady running isn't worth its own step: fold it into the warmup.
  const wu = steady >= 5 ? 10 : Math.max(10, Math.round(mins - used));
  const blocks: Block[] = [
    { title: 'Warmup', steps: [{ secs: wu * MIN, target: RUN_HR.recovery }] },
    ...(steady >= 5 ? [{ title: steadyIntensity === 'recovery' ? 'Easy' : 'Steady', steps: [{ secs: round5(steady) * MIN, target: RUN_HR[steadyIntensity] }] }] : []),
    ...middle,
  ];
  return { sport: 'Run', name, blocks, note, target: 'HR' };
}

/** Friel's novice long run: run 9 minutes, walk 1, from the very start. */
function runWalk(mins: number, target: string, title = 'Run-walk'): Block {
  return { title, reps: Math.max(1, Math.round(mins / 10)), steps: [{ cue: 'Run', secs: 9 * MIN, target }, { cue: 'Walk', secs: MIN }] };
}

function swimSession(th: Thresholds, name: string, totalM: number, main: (mainM: number) => Block[], note?: string): Built {
  const wu = totalM >= 2000 ? 400 : 300;
  const cd = 200;
  const mainM = Math.max(200, totalM - wu - cd);
  const blocks: Block[] = [
    { title: 'Warmup', steps: [{ meters: wu, target: swimPace(th, 'recovery') }] },
    ...main(mainM),
    { title: 'Cooldown', steps: [{ meters: cd, target: swimPace(th, 'recovery') }] },
  ];
  return { sport: 'Swim', name, blocks, note, target: 'PACE' };
}

/** Your swim class (the profile's extras), if you have one. A new term = new dates there. */
const swimClass = () => PROFILE.extras?.swimClass;

/** Whether your class meets in plan week `w`. */
export function hasSwimClub(w: PlanWeek): boolean {
  const c = swimClass();
  if (!c) return false;
  const day = addDays(w.start, c.dow);
  return !w.race && day >= c.from && day <= c.until;
}

function swimClub(th: Thresholds, easy: boolean): Built {
  const fast = (i: Intensity) => swimPace(th, easy ? 'endurance' : i);
  const bodyweight: Step = { cue: 'Bodyweight exercise', secs: 45 };
  return {
    sport: 'Swim',
    name: easy ? 'Swim · class (easy)' : 'Swim · class',
    blocks: [
      { title: 'Warmup', steps: [{ meters: 150, target: swimPace(th, 'recovery') }] },
      // 3×50, 2×50, 1×50, getting faster as the reps drop; twice. Then strokes with bodyweight work, then 2 × 6×50.
      { title: 'Round 1 · steady', reps: 3, steps: [{ meters: 50, target: swimPace(th, 'endurance') }, rest(15)] },
      { title: 'Round 1 · faster', reps: 2, steps: [{ meters: 50, target: fast('tempo') }, rest(15)] },
      { title: 'Round 1 · fast', steps: [{ meters: 50, target: fast('threshold') }, rest(30)] },
      { title: 'Round 2 · steady', reps: 3, steps: [{ meters: 50, target: swimPace(th, 'endurance') }, rest(15)] },
      { title: 'Round 2 · faster', reps: 2, steps: [{ meters: 50, target: fast('tempo') }, rest(15)] },
      { title: 'Round 2 · fast', steps: [{ meters: 50, target: fast('threshold') }, rest(30)] },
      {
        title: 'Strokes + bodyweight',
        reps: 2,
        steps: [
          { cue: 'Breaststroke', meters: 50, target: swimPace(th, 'endurance') }, bodyweight,
          { cue: 'Backstroke', meters: 50, target: swimPace(th, 'endurance') }, bodyweight,
          { cue: 'Butterfly', meters: 50, target: swimPace(th, 'endurance') }, bodyweight,
          { cue: 'Freestyle', meters: 50, target: swimPace(th, 'endurance') }, bodyweight,
        ],
      },
      { title: '50s', reps: 6, steps: [{ meters: 50, target: fast('tempo') }, rest(20)] },
      { title: '50s again', reps: 6, steps: [{ meters: 50, target: fast('tempo') }, rest(20)] },
    ],
    note: easy
      ? 'Your Tuesday evening class, 6:40–8:00 pm. Rest week: do the sets, but keep every 50 relaxed (Zone 1–2).'
      : 'Your Tuesday evening class, 6:40–8:00 pm. The paces are a guide; follow the coach. Fly can be kick or drill if your stroke falls apart.',
    target: 'PACE',
  };
}

const RACE_FUEL = 'Race-day fueling: 60–90 g carbs and 500–750 ml fluid per hour.';

// A knee to look after (patellar tendon, in the profile's extras): every run starts by loading it.
const kneePreRun = (side: string) => `Before you run: 5 × 30–45 s wall sit or Spanish squat, about 5 minutes, for your ${side} knee.`;
const KNEE_PAIN =
  'Knee pain up to 3/10 while running is OK if it settles within 24 h. If stairs or a single-leg squat feel worse the next morning, shorten your next run or ride instead.';
const cadence = () => PROFILE.extras?.cadence;
const runCadence = () =>
  `Cadence: about ${cadence() ? '172–176' : '170–180'} steps a minute${cadence() ? ` (you run at about ${cadence()!.run})` : ''}. Shorter, quicker steps at the same pace.`;
const bikeCadence = () => `Spin 85–95 rpm${cadence() ? ` (you ride at about ${cadence()!.bike})` : ''}: an easier gear, quicker legs.`;
/** Runs straight off the bike: no time for the wall sits. */
const OFF_THE_BIKE = new Set<SessionKind>(['brick_run', 'bigday_run', 'half_run']);

// The race course (the profile's course notes): on the long rides and open-water swims.
const courseBike = () => PROFILE.course?.bike;
const courseSwim = () => PROFILE.course?.swim;
const withNote = (text: string, extra: string | undefined) => (extra ? `${text} ${extra}` : text);
/** The last two Peak weeks: the long and key sessions carry the heat acclimation, timed so it's fresh on race day. */
const HEAT_KINDS = new Set<SessionKind>(['bike_race_long', 'run_long_race', 'run_hills']);

function withRaceNotes(w: PlanWeek, kind: SessionKind, built: Built): Built {
  const heat = PROFILE.course?.heat;
  if (!heat || w.phase !== 'Peak' || daysBetween(w.start, RACE_DATE) > 21 || !HEAT_KINDS.has(kind)) return built;
  return { ...built, note: [built.note, heat].filter(Boolean).join('\n\n') };
}

/** Every run's notes, with a knee to look after: the knee routine first (unless it's straight off the bike), the pain rules last. */
function withKneeNotes(kind: SessionKind, built: Built): Built {
  const knee = PROFILE.extras?.knee;
  if (!knee || built.sport !== 'Run') return built;
  const parts = [OFF_THE_BIKE.has(kind) ? null : kneePreRun(knee.side), built.note, KNEE_PAIN].filter(Boolean);
  return { ...built, note: parts.join('\n\n') };
}

function build(kind: SessionKind, mins: number, swimM: number, th: Thresholds): Built {
  switch (kind) {
    case 'swim_technique':
      return swimSession(
        th,
        'Swim · technique',
        swimM,
        (mainM) => {
          // A round is one 50 of each drill: 2–3 rounds, about 40% of the main set.
          const rounds = Math.min(3, Math.max(2, Math.round((mainM * 0.4) / 150)));
          const reps = Math.max(2, Math.round((mainM - rounds * 150) / 100));
          const drill = (cue: string): Step[] => [{ cue, meters: 50, target: swimPace(th, 'recovery') }, rest(20)];
          return [
            { title: 'Drills', reps: rounds, steps: [...drill('Catch-up'), ...drill('Six-kick switch'), ...drill('Fingertip drag')] },
            { title: 'Main set', reps, steps: [{ meters: 100, target: swimPace(th, 'endurance') }, rest(15)] },
          ];
        },
        'Each drill 50: drill the first length, swim the second normally. Count strokes per length; fewer at the same effort = better.',
      );
    case 'swim_css':
      return swimSession(th, 'Swim · CSS set', swimM, (mainM) => {
        const reps = Math.min(20, Math.max(6, Math.floor((mainM - 200) / 100)));
        const extra = mainM - 200 - reps * 100;
        return [
          { title: 'Build', reps: 4, steps: [{ meters: 50, target: swimPace(th, 'tempo') }, rest(15)] },
          { title: 'CSS', reps, steps: [{ meters: 100, target: swimPace(th, 'threshold') }, rest(15)] },
          ...(extra >= 100 ? [{ title: 'Pull', steps: [{ meters: round100(extra), target: swimPace(th, 'endurance') }] }] : []),
        ];
      });
    case 'swim_endurance':
      return swimSession(th, 'Swim · endurance ladder', swimM, (mainM) => {
        const ladder = [400, 600, 800, 600, 400];
        const scale = mainM / ladder.reduce((a, b) => a + b, 0);
        return ladder.map((m, i) => ({
          title: i === 0 ? 'Ladder' : undefined,
          steps: [{ meters: round100(m * scale), target: swimPace(th, 'endurance') }, rest(30)],
        }));
      });
    case 'swim_ow':
      return swimSession(
        th,
        'Swim · open water (or pool continuous)',
        swimM,
        (mainM) => [{ title: 'Continuous', steps: [{ meters: round100(mainM), target: swimPace(th, 'race') }] }],
        withNote('Wetsuit on. Sight every 6–8 strokes. Never swim open water alone.', courseSwim()),
      );
    case 'swim_club':
    case 'swim_club_easy':
      return swimClub(th, kind === 'swim_club_easy');
    case 'swim_css_test':
      return {
        sport: 'Swim',
        name: 'Swim · CSS test',
        blocks: [
          { title: 'Warmup', steps: [{ meters: 400, target: swimPace(th, 'recovery') }] },
          { title: 'Build', reps: 4, steps: [{ meters: 50, target: swimPace(th, 'tempo') }, rest(15)] },
          { steps: [{ cue: 'Easy', meters: 200, target: swimPace(th, 'recovery') }] },
          { title: 'Test', steps: [{ cue: 'Time trial', meters: 400 }, { cue: 'Rest at the wall or swim very easy', secs: 5 * MIN }, { cue: 'Time trial', meters: 200 }] },
          { title: 'Cooldown', steps: [{ meters: 200, target: swimPace(th, 'recovery') }] },
        ],
        note: "CSS test: 400 m then 200 m, each all-out but evenly paced. 400: the fastest pace you can only just hold; the last 100 is the hardest, and you finish with nothing left. 200: clearly faster per 100 than the 400, hard from the first stroke. The dashboard reads both times from your recording.",
        target: 'PACE',
      };
    case 'bike_cadence':
      return bikeSession(
        th,
        'Bike · endurance + cadence drills',
        mins,
        [{ title: 'Cadence drills', reps: 6, steps: [{ secs: MIN, target: bikeTarget(th, 'endurance'), cadence: '100-110rpm' }, { secs: MIN, target: bikeTarget(th, 'recovery') }] }],
        `Smooth pedaling, quiet upper body. Between the drills: ${bikeCadence().toLowerCase()}`,
      );
    case 'bike_endurance':
      return bikeSession(th, 'Bike · endurance', mins, [], bikeCadence());
    case 'bike_tempo': {
      // Base 2–3: Friel adds Zone 3 to the bike.
      const reps = mins >= 70 ? 3 : 2;
      const len = mins >= 90 ? 20 : 15;
      return bikeSession(th, 'Bike · tempo', mins, [
        { title: 'Tempo', reps, steps: [{ secs: len * MIN, target: bikeTarget(th, 'tempo') }, { secs: 5 * MIN, target: bikeTarget(th, 'recovery') }] },
      ]);
    }
    case 'bike_me': {
      // Build: muscular endurance — Zone 3–4 intervals of 6–20 min, recoveries a quarter as long, 30–60 min of work.
      const len = mins >= 100 ? 20 : mins >= 75 ? 15 : 10;
      const reps = Math.min(4, Math.max(2, Math.floor(Math.min(60, Math.max(30, mins * 0.4)) / len)));
      return bikeSession(th, 'Bike · muscular endurance', mins, [
        { title: 'ME', reps, steps: [{ secs: len * MIN, target: bikeTarget(th, 'tempo') }, { secs: (len / 4) * MIN, target: bikeTarget(th, 'recovery') }] },
      ], 'Muscular endurance is what holds your pace late in the race. Stay seated, steady cadence.');
    }
    case 'bike_race_intervals':
      return bikeSession(th, 'Bike · race-effort intervals', mins, [
        { title: 'Race effort', reps: 3, steps: [{ secs: (mins >= 80 ? 15 : 8) * MIN, target: bikeTarget(th, 'race') }, { secs: 5 * MIN, target: bikeTarget(th, 'endurance') }] },
      ], 'Ride the race-effort blocks in your aero position.');
    case 'bike_long':
      return bikeSession(th, 'Bike · long ride', mins, [], `Eat and drink every 20 minutes. See the fueling section of the plan. ${bikeCadence()}`);
    case 'bike_race_long': {
      const len = mins >= 270 ? 60 : 45;
      const reps = mins >= 210 ? 3 : 2;
      return bikeSession(th, 'Bike · long ride with race-effort blocks', mins, [
        { title: 'Endurance', steps: [{ secs: 20 * MIN, target: bikeTarget(th, 'endurance') }] },
        { title: 'Race effort', reps, steps: [{ secs: len * MIN, target: bikeTarget(th, 'race') }, { secs: 10 * MIN, target: bikeTarget(th, 'endurance') }] },
      ], withNote(`${RACE_FUEL} Aero position for the race blocks. The more you hold back on the bike, the better you run.`, courseBike()));
    }
    case 'bike_test':
      return {
        sport: 'Ride',
        name: 'Bike · 30-min test',
        blocks: [
          { title: 'Warmup', steps: [{ secs: 15 * MIN, target: bikeTarget(th, 'recovery') }] },
          { title: 'Openers', reps: 3, steps: [{ secs: MIN, target: bikeTarget(th, 'threshold') }, { secs: MIN, target: bikeTarget(th, 'recovery') }] },
          { steps: [{ cue: 'Easy', secs: 5 * MIN, target: bikeTarget(th, 'recovery') }] },
          { title: 'Test', steps: [{ cue: 'Time trial first 10 min', secs: 10 * MIN }, { cue: 'Time trial last 20 min', secs: 20 * MIN }] },
          { title: 'Cooldown', steps: [{ secs: 15 * MIN, target: bikeTarget(th, 'recovery') }] },
        ],
        note: `Friel's 30-min solo time trial, paced evenly. LTHR = average HR of the last 20 min (its own step). Threshold power (FTP) = average power of the full 30 min. Go as hard as you can hold for the full 30 min: you finish with nothing left. ${th.ftp ? `Start at about your FTP (${th.ftp} W) and hold it; only push harder in the last 10 minutes.` : 'Start at a power you are sure you can hold, and only push harder in the last 10 minutes.'} A much harder last 5 minutes means you started too easy: the power still counts, but your heart rate won't have reached threshold. The dashboard reads the results from your recording.`,
        target: th.bikeTarget === 'power' ? 'POWER' : 'HR',
      };
    case 'run_easy':
      return runSession('Run · easy + strides', mins, [
        { title: 'Strides', reps: 6, steps: [{ cue: 'Stride', secs: 20 }, { cue: 'Walk', secs: 40, target: RUN_HR.recovery }] },
      ], `Easy (Zone 1). Focus on form: quick, light steps. ${runCadence()} Strides: relaxed, not a sprint.`, 'recovery');
    case 'run_club': {
      const club = runClub();
      return {
        sport: 'Run',
        name: `Run · ${club?.name ?? 'run club'}`,
        blocks: [{ title: club?.km ? `Easy ${club.km} km` : 'Easy', steps: [{ secs: (club?.mins ?? mins) * MIN, target: '75-89% LTHR' }] }],
        note: `${DAY_NAMES[club?.dow ?? 0]} social run${club?.km ? `, about ${club.km} km` : ''}. Keep it chatty (Zone 1–2); it counts as an easy run, not a workout. If the group goes faster than that, drop back. ${runCadence()}`,
        target: 'HR',
      };
    }
    case 'run_hills':
      return {
        sport: 'Run',
        name: 'Run · hills',
        blocks: [
          { title: 'Warmup', steps: [{ secs: 10 * MIN, target: RUN_HR.recovery }] },
          { title: 'Hilly route', steps: [{ secs: round5(mins - 20) * MIN, target: '85-94% LTHR' }] },
          { title: 'Cooldown', steps: [{ secs: 10 * MIN, target: RUN_HR.recovery }] },
        ],
        note: 'Rolling or hilly route. Run up the hills at a steady, moderately hard effort; run down easily to recover.',
        target: 'HR',
      };
    case 'run_long':
      return { sport: 'Run', name: 'Run · long (run-walk)', blocks: [runWalk(mins, RUN_HR.endurance)], note: `Run 9 min, walk 1 min, from the very start. Practice fueling on runs over 75 minutes. ${runCadence()}`, target: 'HR' };
    case 'run_long_race': {
      const half = Math.round(mins / 20) * 10;
      return {
        sport: 'Run',
        name: 'Run · long, race effort (run-walk)',
        blocks: [runWalk(mins - half, RUN_HR.endurance), runWalk(half, RUN_HR.race, 'Race effort')],
        note: 'Second half at your race effort (upper Zone 2). Your pace should hold steady as fitness comes in.',
        target: 'HR',
      };
    }
    case 'run_test':
      return {
        sport: 'Run',
        name: 'Run · 30-min test',
        blocks: [
          { title: 'Warmup', steps: [{ secs: 15 * MIN, target: RUN_HR.recovery }] },
          { title: 'Test', steps: [{ cue: 'Time trial first 10 min', secs: 10 * MIN }, { cue: 'Time trial last 20 min', secs: 20 * MIN }] },
          { title: 'Cooldown', steps: [{ secs: 10 * MIN, target: RUN_HR.recovery }] },
        ],
        note: "Friel's 30-min solo time trial, paced evenly. LTHR = average HR of the last 20 min (its own step). Threshold pace = average pace of the full 30 min. Go as hard as you can hold for the full 30 min: you finish with nothing left. Run it outdoors on a flat route with GPS. On a treadmill, the watch's distance is a guess: use Save & Calibrate at the end and enter the treadmill's distance. The dashboard reads the results from your recording.",
        target: 'HR',
      };
    case 'brick_run':
      return {
        sport: 'Run',
        name: 'Brick · 15 min off the bike',
        blocks: [{ title: 'Off the bike', steps: [{ secs: 15 * MIN, target: RUN_HR.race }] }],
        note: 'Straight off the long ride, at goal race effort. Keep it to 15 minutes; longer only adds fatigue.',
        target: 'HR',
      };
    case 'bigday_swim':
      return swimSession(
        th,
        bigDayName('swim'),
        swimM,
        (mainM) => [{ title: 'Race effort', steps: [{ meters: round100(mainM), target: swimPace(th, 'race') }] }],
        `Big Day: race breakfast 2–2.5 h before, race kit and wetsuit. After the swim, eat a light meal and stay off your legs for ${RACE_DISTANCE === 'half' ? 'an hour' : '90 minutes'}.`,
      );
    case 'bigday_bike':
      return bikeSession(th, bigDayName('bike'), BIG_DAY[RACE_DISTANCE].bike, [], withNote(`${RACE_FUEL} Race bike, kit and nutrition. Afterwards, ${RACE_DISTANCE === 'half' ? 'half an hour' : 'an hour'} off your legs and a light, mostly liquid meal.`, courseBike()), 'race');
    case 'half_swim':
      return swimSession(
        th,
        'Half rehearsal · 1.2 mi swim at race effort',
        1900,
        (mainM) => [{ title: 'Race effort', steps: [{ meters: round100(mainM), target: swimPace(th, 'race') }] }],
        'Half-distance rehearsal: race breakfast 2–2.5 h before, wetsuit, open water with a buddy. Go straight into the ride, practicing your transition.',
      );
    case 'half_bike':
      return bikeSession(th, 'Half rehearsal · 56 mi ride at race effort', 180, [], `${RACE_FUEL} Race bike, kit and nutrition. Ride 56 miles; the 3 hours is a guide.`, 'race');
    case 'half_run':
      return {
        sport: 'Run',
        name: 'Half rehearsal · 13.1 mi run at race effort',
        blocks: [runWalk(135, RUN_HR.race, 'Race effort')],
        note: 'Straight off the bike, 13.1 miles with walk breaks. Note your total moving time: about 5:45 or better for the whole rehearsal puts under 12 hours in reach.',
        target: 'HR',
      };
    case 'bigday_run':
      return { sport: 'Run', name: bigDayName('run'), blocks: [runWalk(BIG_DAY[RACE_DISTANCE].run, RUN_HR.race, 'Race effort')], note: 'Race shoes and race fueling. Start gently, then settle into race effort. Write down what you learned today.', target: 'HR' };
  }
}

// ---------- week assembly ----------

interface Draft {
  dow: number;
  kind: SessionKind;
  mins: number;
}

const swimSecPer100 = (th: Thresholds) => (th.cssSecPer100 ?? DEFAULT_CSS) + 8 + 6; // easy pace plus rest

function swimMetersFor(mins: number, th: Thresholds): number {
  return round100(((mins * MIN) / swimSecPer100(th)) * 100);
}

function swimMinutesFor(meters: number, th: Thresholds): number {
  return ((meters / 100) * swimSecPer100(th)) / MIN;
}

const month = (iso: string) => Number(iso.slice(5, 7));

/** Shortest run worth putting on the calendar. */
const MIN_RUN = 20;
/** Shortest ride worth setting up for. */
const MIN_RIDE = 30;
/** Below this many hours a week, the Wednesday run is left out: nine sessions of 20 minutes help nobody. */
const SMALL_WEEK_HOURS = 4.5;

/** Longest weekday ride: fits an evening after a 9–5 workday (about 5:30–7:30 pm). */
const WEEKDAY_BIKE_CAP = 120;
/** The Thursday ride stays easy and shorter: it shares the evening with lifting through Base. */
const EASY_RIDE_CAP = 90;
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Your weekly run club (the profile's extras), if you have one. */
const runClub = () => PROFILE.extras?.runClub;

/** The Big Day's swim, ride and run, in minutes. */
export const BIG_DAY: Record<Distance, { swim: number; bike: number; run: number }> = {
  full: { swim: 60, bike: 300, run: 120 },
  half: { swim: 40, bike: 150, run: 60 },
};
const hoursLabel = (mins: number) => (mins < 60 ? `${mins} min` : `${mins / 60} h`);
function bigDayName(leg: 'swim' | 'bike' | 'run'): string {
  return `Big Day · ${hoursLabel(BIG_DAY[RACE_DISTANCE][leg])} ${leg === 'bike' ? 'ride' : leg} at race effort`;
}

function draftWeek(w: PlanWeek, th: Thresholds): Draft[] {
  const phase = w.phase as TrainingPhase;
  const caps = capsFor(phase);
  const club = runClub();
  let entries = TEMPLATES[phase].map((e) => ({ ...e }));
  if (club) for (const e of entries.filter((x) => x.role === 'club')) e.dow = club.dow;
  else entries = entries.filter((e) => e.role !== 'club');

  for (const e of entries) {
    if (w.kind === 'easy') e.kind = EASY_SWAP[e.kind] ?? e.kind;
    // Open water only May–October; earlier in the year it stays in the pool.
    if (e.kind === 'swim_ow' && (month(addDays(w.start, e.dow)) < 5 || month(addDays(w.start, e.dow)) > 10)) e.kind = 'swim_endurance';
  }
  if (w.kind === 'easy' || caps.brick === 0) entries = entries.filter((e) => e.role !== 'brick');
  if (w.hours < SMALL_WEEK_HOURS) entries = entries.filter((e) => e.role !== 'keyRun');

  let total = w.hours * MIN;
  const bigDay: Draft[] = [];
  if (w.bigDay) {
    // Saturday = Big Day (8 h; about 4 h before a 70.3), Sunday off. The rest of the week shares what's left.
    const bd = BIG_DAY[RACE_DISTANCE];
    entries = entries.filter((e) => e.dow <= 4);
    bigDay.push({ dow: 5, kind: 'bigday_swim', mins: bd.swim }, { dow: 5, kind: 'bigday_bike', mins: bd.bike }, { dow: 5, kind: 'bigday_run', mins: bd.run });
    total -= bd.swim + bd.bike + bd.run;
  }

  // The club run is a fixed length; the rest of the week shares what's left.
  if (club) total -= club.mins;
  const shareSum = entries.reduce((a, e) => a + e.share, 0);
  let overflow = 0;
  const drafts = entries.map((e) => {
    if (e.role === 'club') return { dow: e.dow, kind: e.kind, mins: club!.mins, role: e.role };
    let mins = (e.share / shareSum) * total;
    const cap =
      e.role === 'longRide' ? caps.longRide
      : e.role === 'longRun' ? caps.longRun
      : e.role === 'keyRun' ? caps.keyRun
      : e.role === 'easyRide' ? EASY_RIDE_CAP
      : e.role === 'brick' ? caps.brick
      : e.role === 'absorb' ? WEEKDAY_BIKE_CAP
      : e.kind.startsWith('swim_') ? swimMinutesFor(caps.swimM, th)
      : Infinity;
    // Easy runs stay under an hour (Friel: "one to three more runs of less than an hour").
    const capped = e.kind === 'run_easy' ? Math.min(cap, 55) : cap;
    if (mins > capped) {
      overflow += mins - capped;
      mins = capped;
    }
    return { dow: e.dow, kind: e.kind, mins, role: e.role };
  });
  // Spare time goes to the weekend long ride first (it has time; weekdays have work), then the
  // weekday bike up to what fits in an evening. Anything beyond that is left out rather than
  // squeezed into a workday.
  const fill = (d: (typeof drafts)[number] | undefined, cap: number) => {
    if (!d || overflow <= 0) return;
    const add = Math.min(Math.max(0, cap - d.mins), overflow);
    d.mins += add;
    overflow -= add;
  };
  fill(drafts.find((d) => d.role === 'longRide'), caps.longRide);
  fill(drafts.find((d) => d.role === 'absorb'), WEEKDAY_BIKE_CAP);
  fill(drafts.find((d) => d.role === 'easyRide'), EASY_RIDE_CAP);
  // Short weeks: no run under 20 minutes (not worth the warmup); the time comes off the weekday bike.
  const bike = drafts.find((d) => d.role === 'absorb');
  for (const d of drafts.filter((x) => x.kind.startsWith('run_') && x.mins < MIN_RUN)) {
    const need = MIN_RUN - d.mins;
    d.mins = MIN_RUN;
    if (bike) bike.mins = Math.max(MIN_RIDE, bike.mins - need);
  }
  for (const d of drafts.filter((x) => x.kind.startsWith('bike_'))) d.mins = Math.max(MIN_RIDE, d.mins);
  return [...drafts.map(({ dow, kind, mins }) => ({ dow, kind, mins: round5(mins) })), ...bigDay];
}

// Race week keeps short, sharp sessions so form lands around +15 to +25 on race morning, not higher.
const RACE_WEEK_FULL: Draft[] = [
  { dow: 0, kind: 'swim_technique', mins: 30 },
  { dow: 1, kind: 'bike_race_intervals', mins: 100 },
  { dow: 1, kind: 'run_easy', mins: 20 },
  { dow: 2, kind: 'swim_css', mins: 45 },
  { dow: 2, kind: 'run_easy', mins: 40 },
  { dow: 3, kind: 'bike_endurance', mins: 60 },
  { dow: 3, kind: 'swim_ow', mins: 30 },
  { dow: 4, kind: 'run_easy', mins: 25 },
  { dow: 5, kind: 'bike_endurance', mins: 30 },
  { dow: 5, kind: 'swim_ow', mins: 20 },
];

// Before a 70.3: the same shape, shorter.
const RACE_WEEK_HALF: Draft[] = [
  { dow: 0, kind: 'swim_technique', mins: 25 },
  { dow: 1, kind: 'bike_race_intervals', mins: 60 },
  { dow: 1, kind: 'run_easy', mins: 20 },
  { dow: 2, kind: 'swim_css', mins: 35 },
  { dow: 2, kind: 'run_easy', mins: 30 },
  { dow: 3, kind: 'bike_endurance', mins: 45 },
  { dow: 3, kind: 'swim_ow', mins: 20 },
  { dow: 4, kind: 'run_easy', mins: 20 },
  { dow: 5, kind: 'bike_endurance', mins: 30 },
  { dow: 5, kind: 'swim_ow', mins: 15 },
];

// Rehearsal week: a light week, then the solo half on Sunday.
const REHEARSAL_WEEK: Draft[] = [
  { dow: 1, kind: 'swim_css', mins: 40 },
  { dow: 1, kind: 'bike_race_intervals', mins: 60 },
  { dow: 2, kind: 'run_easy', mins: 35 },
  { dow: 3, kind: 'bike_endurance', mins: 45 },
  { dow: 4, kind: 'swim_ow', mins: 25 },
  { dow: 4, kind: 'run_easy', mins: 20 },
  { dow: 6, kind: 'half_swim', mins: 45 },
  { dow: 6, kind: 'half_bike', mins: 180 },
  { dow: 6, kind: 'half_run', mins: 135 },
];

// After the half rehearsal: easy, unstructured, short.
const TRANSITION_WEEK: Draft[] = [
  { dow: 1, kind: 'swim_technique', mins: 45 },
  { dow: 2, kind: 'run_easy', mins: 40 },
  { dow: 3, kind: 'bike_endurance', mins: 75 },
  { dow: 4, kind: 'swim_endurance', mins: 45 },
  { dow: 5, kind: 'run_long', mins: 50 },
  { dow: 6, kind: 'bike_long', mins: 105 },
];

export interface WeekWorkouts {
  week: PlanWeek;
  sessions: PlannedSession[];
  race?: PlannedRace;
  plannedHours: number; // endurance hours actually scheduled
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Test weeks (week 1, then a rest week about every two months): one test per day, 48 hours apart, with only easy training around them,
 * so each test is done fresh. Tue swim CSS test (morning), Thu run test (evening), Sat bike test
 * (weekend morning: daylight, and the longest test). Easy spin Wed, easy swim Fri, easy ride Sun
 * take up the rest of the week's hours.
 */
function testWeekDrafts(w: PlanWeek): Draft[] {
  const club = hasSwimClub(w);
  const run = runClub();
  // In a hand-written plan (the preset's), week 1 was already under way when the club run joined the plan.
  const clubRun = run && (w.week > 1 || !PROFILE.weeks) ? run.mins : 0;
  const fixed = 40 + 55 + 75 + clubRun + (club ? CLUB_SWIM_MINS : 0); // the three tests, the club run (and your swim class), about
  const spare = Math.max(0, w.hours * MIN - fixed);
  const spin = Math.min(90, Math.max(40, round5(spare * 0.25)));
  const swim = Math.min(45, Math.max(30, round5(spare * 0.15)));
  const ride = Math.max(45, round5(spare - spin - swim));
  return [
    // The club run stays easy: it's three days before the run test.
    ...(clubRun ? [{ dow: run!.dow, kind: 'run_club', mins: clubRun } as Draft] : []),
    // In a week with your swim class, the CSS test moves to Monday so Tuesday stays the class.
    ...(club
      ? [{ dow: 0, kind: 'swim_css_test', mins: 40 }, { dow: swimClass()!.dow, kind: w.kind === 'easy' ? 'swim_club_easy' : 'swim_club', mins: CLUB_SWIM_MINS }]
      : [{ dow: 1, kind: 'swim_css_test', mins: 40 }]) as Draft[],
    { dow: 2, kind: 'bike_endurance', mins: spin },
    { dow: 3, kind: 'run_test', mins: 55 },
    { dow: 4, kind: 'swim_technique', mins: swim },
    { dow: 5, kind: 'bike_test', mins: 75 },
    { dow: 6, kind: 'bike_long', mins: Math.min(ride, capsFor(w.phase).longRide) },
  ];
}

function draftsFor(w: PlanWeek, th: Thresholds): Draft[] {
  if (w.race) return RACE_DISTANCE === 'half' ? RACE_WEEK_HALF : RACE_WEEK_FULL;
  if (w.tests) return testWeekDrafts(w);
  const drafts = w.rehearsal ? REHEARSAL_WEEK : w.phase === 'Transition' ? TRANSITION_WEEK : draftWeek(w, th);
  if (!hasSwimClub(w)) return drafts;
  // Your Tuesday class replaces the plan's Tuesday swim. It's usually longer, so the week's other swims
  // give back the difference (down to 25 min each) to keep the week at its planned hours.
  const easy = w.kind === 'easy' || w.phase === 'Transition';
  const classDow = swimClass()!.dow;
  const tue = drafts.find((d) => d.dow === classDow && d.kind.startsWith('swim_'));
  if (!tue) return drafts;
  let extra = CLUB_SWIM_MINS - tue.mins;
  const others = drafts.filter((d) => d !== tue && d.kind.startsWith('swim_') && d.kind !== 'swim_ow' && d.dow !== 6);
  const out = drafts.map((d) => (d === tue ? { ...d, kind: (easy ? 'swim_club_easy' : 'swim_club') as SessionKind, mins: CLUB_SWIM_MINS } : { ...d }));
  // The plan's CSS set was on Tuesday: it moves to Friday's pool swim (in summer Friday stays open water).
  const fri = out.find((d) => d.dow === 4 && d.kind.startsWith('swim_') && d.kind !== 'swim_ow');
  if (tue.kind === 'swim_css' && fri) fri.kind = 'swim_css';
  for (const d of out.filter((x) => others.some((o) => o.dow === x.dow && o.kind === x.kind))) {
    if (extra <= 0) break;
    const give = Math.min(extra, Math.max(0, d.mins - 25));
    d.mins = round5(d.mins - give);
    extra -= give;
  }
  // Long weeks where the class is shorter than the swim it replaced: the others take the time, up to their cap.
  const cap = w.phase in CAPS_FULL ? swimMinutesFor(capsFor(w.phase).swimM, th) : 60;
  for (const d of out.filter((x) => others.some((o) => o.dow === x.dow && o.kind === x.kind))) {
    if (extra >= 0) break;
    const take = Math.min(-extra, Math.max(0, cap - d.mins));
    d.mins = round5(d.mins + take);
    extra += take;
  }
  // Short weeks where the others are already minimal: leave out the shortest one (two swims remain).
  const shortest = out.filter((x) => x.dow !== classDow && x.kind.startsWith('swim_') && x.mins <= 25).sort((a, b) => a.mins - b.mins)[0];
  if (extra >= 15 && shortest && out.filter((x) => x.kind.startsWith('swim_')).length > 2) return out.filter((x) => x !== shortest);
  return out;
}

/** About how long the class's swimming takes (the rest of 6:40–8:00 pm is bodyweight work and rests). */
const CLUB_SWIM_MINS = 50;

/** The workouts you can add on a day: the plan's own kinds (no tests, races or classes), each with its sport. */
export type AddKind =
  | 'swim_technique'
  | 'swim_endurance'
  | 'swim_css'
  | 'swim_ow'
  | 'bike_endurance'
  | 'bike_cadence'
  | 'bike_tempo'
  | 'bike_me'
  | 'bike_long'
  | 'run_easy'
  | 'run_long'
  | 'run_hills'
  | 'strength_upper'
  | 'strength_legs';
/** What sport each one is, and how hard, for picking one to add. */
export const ADD_KINDS: Record<AddKind, { sport: Sport; strength?: StrengthSessionKind; effort: 'Easy' | 'Steady' | 'Hard' }> = {
  swim_technique: { sport: 'Swim', effort: 'Easy' },
  swim_endurance: { sport: 'Swim', effort: 'Steady' },
  swim_css: { sport: 'Swim', effort: 'Hard' },
  swim_ow: { sport: 'Swim', effort: 'Steady' },
  bike_endurance: { sport: 'Ride', effort: 'Easy' },
  bike_cadence: { sport: 'Ride', effort: 'Easy' },
  bike_tempo: { sport: 'Ride', effort: 'Steady' },
  bike_me: { sport: 'Ride', effort: 'Hard' },
  bike_long: { sport: 'Ride', effort: 'Steady' },
  run_easy: { sport: 'Run', effort: 'Easy' },
  run_long: { sport: 'Run', effort: 'Steady' },
  run_hills: { sport: 'Run', effort: 'Hard' },
  strength_upper: { sport: 'WeightTraining', strength: 'Upper body', effort: 'Steady' },
  strength_legs: { sport: 'WeightTraining', strength: 'Legs A', effort: 'Steady' },
};

const isClub = (k: SessionKind) => k === 'swim_club' || k === 'swim_club_easy';

/**
 * One plan week as concrete workouts. `edits` (your changes, by uid) adjust duration and intensity here,
 * since those change the workout itself; dates, times, notes and skips are applied by applyEdits().
 */
export function buildWeek(weekNumber: number, th: Thresholds, edits: PlanEdits = {}): WeekWorkouts {
  const w = getWeek(weekNumber);
  const drafts = draftsFor(w, th);

  const counters = new Map<string, number>();
  const make = (kind: SessionKind, mins: number) => {
    const isSwim = kind.startsWith('swim_') || kind === 'bigday_swim' || kind === 'half_swim';
    const swimM = isSwim ? Math.min(swimMetersFor(mins, th), capsFor(w.phase).swimM) : 0;
    const built = withKneeNotes(kind, withRaceNotes(w, kind, build(kind, mins, swimM, th)));
    const secs = isSwim ? blocksSeconds(built.blocks, (th.cssSecPer100 ?? DEFAULT_CSS) + 8) : blocksSeconds(built.blocks);
    return { built, isSwim, secs };
  };
  // Workouts you added on a day of this week go in with the plan's, under their own ids.
  const added = Object.entries(edits).filter(([, e]) => e.add && daysBetween(w.start, e.add.date) >= 0 && daysBetween(w.start, e.add.date) < 7);
  const addedDrafts = added
    .filter(([, e]) => e.add!.kind in ADD_KINDS && !ADD_KINDS[e.add!.kind as AddKind].strength)
    .map(([uid, e]) => ({ dow: daysBetween(w.start, e.add!.date), kind: e.add!.kind as SessionKind, mins: e.add!.mins, uid }));
  const sessions: PlannedSession[] = [...drafts, ...addedDrafts].map((d: Draft & { uid?: string }) => {
    const first = make(d.kind, d.mins);
    let uid = d.uid;
    if (!uid) {
      const key = `${d.dow}-${first.built.sport}`;
      const n = (counters.get(key) ?? 0) + 1;
      counters.set(key, n);
      uid = `${UID_PREFIX}w${pad(w.week)}-d${d.dow}-${first.built.sport.toLowerCase()}${n > 1 ? `-${n}` : ''}`;
    }
    const edit = edits[uid];
    const easyKind = MAKE_EASY[d.kind];
    const easy = Boolean(edit?.easy && easyKind);
    const planMins = Math.round(first.secs / MIN);
    const resized = edit?.mins != null && edit.mins !== planMins;
    const changed = easy || resized;
    // The builders round to whole sets and lengths and have fixed warmups, so aim, measure, and aim again.
    const fit = (kind: SessionKind, target: number) => {
      const a = make(kind, Math.max(10, Math.round((target * d.mins) / planMins)));
      const b = make(kind, Math.max(10, Math.round((target * d.mins) / planMins) + Math.round(target - a.secs / MIN)));
      return Math.abs(b.secs / MIN - target) < Math.abs(a.secs / MIN - target) ? b : a;
    };
    const { built, isSwim, secs } = changed ? fit(easy ? easyKind! : d.kind, resized ? edit!.mins! : planMins) : first;
    const body = renderBlocks(built.blocks);
    const score = plannedTss(built.blocks, built.sport, th);
    return {
      uid,
      date: addDays(w.start, d.dow),
      week: w.week,
      sport: built.sport,
      name: built.name,
      description: built.note ? `${built.note}\n\n${body}` : body,
      movingTimeSec: Math.round(secs),
      distanceM: isSwim ? blocksMeters(built.blocks) : undefined,
      target: built.target,
      ...(score ? { tss: score.tss, if: score.if } : {}),
      ...(easyKind ? { canEasy: true } : {}),
      ...(easy ? { easy: true } : {}),
      ...(resized ? { planMovingTimeSec: Math.round(first.secs) } : {}),
      ...(isClub(d.kind) ? { fixedStart: swimClass()!.start, fixedEnd: swimClass()!.end } : {}),
      ...(d.uid ? { added: true } : {}),
    };
  });

  const addedStrength = added.filter(([, e]) => ADD_KINDS[e.add!.kind as AddKind]?.strength).map(([uid, e]) => ({ uid, dow: daysBetween(w.start, e.add!.date), only: ADD_KINDS[e.add!.kind as AddKind].strength }));
  for (const { dow, uid, only } of [...strengthDays(w).map((dow) => ({ dow, uid: `${UID_PREFIX}w${pad(w.week)}-d${dow}-strength`, only: undefined })), ...addedStrength]) {
    const st = buildStrength(w, dow, only);
    const mins = edits[uid]?.mins;
    sessions.push({
      uid,
      date: addDays(w.start, dow),
      week: w.week,
      sport: 'WeightTraining',
      name: st.name,
      description: `${st.description}\n\n${renderBlocks(st.blocks)}`,
      movingTimeSec: (mins ?? st.mins) * MIN,
      ...(mins != null && mins !== st.mins ? { planMovingTimeSec: st.mins * MIN } : {}),
      lifts: st.lifts,
      ...(only ? { added: true } : {}),
    });
  }

  sessions.sort((a, b) => a.date.localeCompare(b.date) || sportOrder(a.sport) - sportOrder(b.sport));

  const plannedHours = sessions.filter((s) => s.sport !== 'WeightTraining').reduce((sum, s) => sum + s.movingTimeSec, 0) / 3600;

  const race = w.race ? { uid: `${UID_PREFIX}w${pad(w.week)}-race`, date: w.race.date, name: w.race.name, priority: w.race.priority } : undefined;

  return { week: w, sessions, race, plannedHours: Math.round(plannedHours * 10) / 10 };
}

// ---------- workouts you add yourself ----------


/** The easy one of each sport, always offered. */
const EASY_ADD: Record<Sport, AddKind> = { Swim: 'swim_endurance', Ride: 'bike_endurance', Run: 'run_easy', WeightTraining: 'strength_upper' };
const DEFAULT_ADD_MINS: Record<Sport, number> = { Swim: 45, Ride: 60, Run: 30, WeightTraining: 45 };

export interface AddOption {
  kind: AddKind;
  sport: Sport;
  name: string;
  /** Its length at this week's usual length for the kind; for strength, the session's. */
  mins: number;
  tss?: number;
  effort: 'Easy' | 'Steady' | 'Hard';
}

/**
 * What you can add on a day for one sport: the kinds this phase's plan uses (so nothing harder than the plan
 * is doing yet), plus the easy one, each at the length this week's plan gives it. Open water only May–October.
 */
export function addOptions(date: string, sport: Sport, th: Thresholds): AddOption[] {
  const w = weekForDate(date);
  if (!w) return [];
  if (sport === 'WeightTraining') {
    return (['strength_upper', 'strength_legs'] as const).map((kind) => {
      const st = buildStrength(w, daysBetween(w.start, date), ADD_KINDS[kind].strength);
      return { kind, sport, name: st.name, mins: st.mins, effort: ADD_KINDS[kind].effort };
    });
  }
  const phase = (w.phase in TEMPLATES ? w.phase : 'Prep') as TrainingPhase;
  const drafts = draftsFor(w, th);
  const kinds = new Set<AddKind>([EASY_ADD[sport]]);
  for (const e of TEMPLATES[phase]) if (e.kind in ADD_KINDS && ADD_KINDS[e.kind as AddKind].sport === sport) kinds.add(e.kind as AddKind);
  const summer = month(date) >= 5 && month(date) <= 10;
  if (!summer) kinds.delete('swim_ow');
  const sameSport = drafts.filter((d) => d.kind in ADD_KINDS && ADD_KINDS[d.kind as AddKind].sport === sport).map((d) => d.mins).sort((a, b) => a - b);
  const usual = sameSport[Math.floor(sameSport.length / 2)] ?? DEFAULT_ADD_MINS[sport];
  return [...kinds].map((kind) => {
    const mins = drafts.find((d) => d.kind === kind)?.mins ?? usual;
    const one = buildWeek(w.week, th, { [`${UID_PREFIX}preview`]: { add: { kind, date, mins } } }).sessions.find((s) => s.uid === `${UID_PREFIX}preview`)!;
    return { kind, sport, name: one.name, mins: Math.round(one.movingTimeSec / MIN), ...(one.tss ? { tss: one.tss } : {}), effort: ADD_KINDS[kind].effort };
  });
}

function sportOrder(s: Sport): number {
  return { Swim: 0, Ride: 1, Run: 2, WeightTraining: 3 }[s];
}

// ---------- intervals.icu payloads ----------

export interface IntervalsEvent {
  category: 'WORKOUT' | 'RACE_A' | 'RACE_B';
  start_date_local: string;
  type?: string;
  name: string;
  description?: string;
  moving_time?: number;
  distance?: number;
  target?: string;
  /** Our id (e.g. imca27-w05-d1-swim). intervals.icu keeps it; it assigns its own `uid`. */
  external_id: string;
  /** intervals.icu's own id for the event: set it to update an existing event in place. */
  uid?: string;
}

/** One workout as an intervals.icu calendar event (date only: Garmin shows workouts by day). */
export function sessionEvent(s: PlannedSession): IntervalsEvent {
  return {
    category: 'WORKOUT',
    start_date_local: `${s.date}T00:00:00`,
    type: s.sport,
    name: s.name,
    description: s.description,
    moving_time: s.movingTimeSec,
    ...(s.distanceM ? { distance: s.distanceM } : {}),
    ...(s.target ? { target: s.target } : {}),
    external_id: s.uid,
  };
}

export function raceEvent(race: PlannedRace): IntervalsEvent {
  return {
    category: race.priority === 'A' ? 'RACE_A' : 'RACE_B',
    start_date_local: `${race.date}T00:00:00`,
    name: race.name,
    description: raceDescription(),
    external_id: race.uid,
  };
}

export function toIntervalsEvents(ww: WeekWorkouts): IntervalsEvent[] {
  return [...ww.sessions.filter((s) => !s.skipped).map(sessionEvent), ...(ww.race ? [raceEvent(ww.race)] : [])];
}

/** A race's distance: the goal race's own, and a half for anything else (a B race). */
export const raceDistance = (priority: 'A' | 'B'): Distance => (priority === 'A' ? RACE_DISTANCE : 'half');

/** The race's distances, and the goal if the profile has one. */
export function raceDescription(): string {
  return [`${DISTANCES[RACE_DISTANCE].legs}.`, goalNote(PROFILE)].filter(Boolean).join(' ');
}

// ---------- race-day load (for the fitness projection) ----------

/**
 * Estimated race TSS from the pacing plan: swim sTSS (IF³) + bike TSS + run rTSS (IF²).
 * Full (feel-good plan): swim 1:25 at CSS + 8 s, bike 6:45 at IF 0.70, run 5:00 at IF 0.80 (with walking).
 * 70.3: swim 0:42, bike 3:15 at IF 0.75, run 2:25 at IF 0.83.
 */
export function estimatedRaceTss(distance: Distance, th: Thresholds): number {
  const css = th.cssSecPer100 ?? DEFAULT_CSS;
  const swimIF = css / (css + 8);
  const legs =
    distance === 'full'
      ? [(85 / 60) * swimIF ** 3, 6.75 * 0.7 ** 2, 5 * 0.8 ** 2]
      : [(42 / 60) * swimIF ** 3, 3.25 * 0.75 ** 2, (145 / 60) * 0.83 ** 2];
  return Math.round(legs.reduce((a, b) => a + b, 0) * 100);
}
