// Strength training, periodized the way Joe Friel does it for triathletes, for someone who already lifts
// (about three sessions a week for a year before the plan), so it goes heavy from the start:
//   MS  Max Strength             heavy loads, 4–6 reps: builds force                            (Prep, Base 1–2)
//   SM  Strength Maintenance     main lifts still heavy, fewer sets, the rest lighter           (Base 3 onward)
// Legs and upper body are separate sessions, so heavy legs and heavy bench never share a day:
//   Legs on Monday and Thursday: two days before the key run and the long run, never the day before.
//   Upper body on Wednesday and Friday: it doesn't tire your legs, so it can sit anywhere.
//   Prep to Base 3: 4 sessions a week (legs ×2, upper ×2). Build: 3 (legs once, upper twice).
//   Rest, test, Big Day and Peak weeks: one legs and one upper session, lighter. Half rehearsal week: light upper only.
// The exercises are the ones you already do (from your Hevy log), each with the Hevy exercise names that
// count for it, so the dashboard can suggest weights from your recent sets (see lifts.ts).
// Lifting runs all season; it stops 10 days before the race and in the recovery week after the half.
// A knee to look after (the profile's extras; patellar tendinopathy): single-leg work starts on that side with
// slow lowering, and from Base 1 every legs session opens with a hop progression to toughen the tendon.

import { WEIGHTS_IN_DASHBOARD } from './lifts.ts';
import { PROFILE } from './plan.ts';
import type { Block, LiftPrescription, PlanWeek } from './types.ts';

export type StrengthPhase = 'MS' | 'SM';

export const PHASE_INFO: Record<StrengthPhase, { name: string; sets: number; reps: [number, number]; rir: number; rest: string; load: string }> = {
  MS: { name: 'Max strength', sets: 4, reps: [4, 6], rir: 2, rest: '2–3 min', load: 'Heavy: 1–2 reps left in the tank. Add a little weight when all 4 sets reach 6 reps. Perfect form, never to failure.' },
  SM: { name: 'Strength maintenance', sets: 3, reps: [5, 6], rir: 2, rest: '2 min', load: 'Main lifts heavy, at your max-strength weights, with 2 reps left in the tank. Fewer sets than before: keeps the strength without the fatigue.' },
};

interface Exercise {
  name: string;
  why: string;
  /** Hevy exercise names that count for this one; the most recently logged is used. */
  hevy?: string[];
  core?: boolean;
  /** A main lift: heavy sets. Everything else is an accessory (2–3 × 10–12) or core. */
  main?: boolean;
  /** How to do it, when it matters: tempo. */
  how?: string;
  /** Single-leg: with a knee to look after, that side goes first. */
  sideFirst?: boolean;
}

const LOWER_SLOWLY = 'Lower over 3 s.';
const knee = () => PROFILE.extras?.knee;
function sideFirst(): string | null {
  const k = knee();
  if (!k) return null;
  const other = k.side === 'left' ? 'right' : 'left';
  return `${k.side[0]!.toUpperCase()}${k.side.slice(1)} leg first, then match its reps on the ${other}. If the ${k.side} lags, give it an extra set.`;
}

export type StrengthSessionKind = 'Legs A' | 'Legs B' | 'Upper body';

const SESSIONS: Record<StrengthSessionKind, Exercise[]> = {
  // Squat pattern + hinge.
  'Legs A': [
    { name: 'Leg press or back squat', hevy: ['Leg Press (Machine)', 'Squat (Barbell)'], why: 'Quads and glutes for climbing and late-race running', main: true, how: LOWER_SLOWLY },
    { name: 'Romanian deadlift', hevy: ['Romanian Deadlift (Barbell)', 'Romanian Deadlift (Dumbbell)'], why: 'Hamstrings and glutes; protects the lower back on the bike', main: true },
    { name: 'Seated calf raise', hevy: ['Seated Calf Raise', 'Calf Press (Machine)', 'Standing Calf Raise (Dumbbell)'], why: 'Achilles and calf durability for the run' },
    { name: 'Plank', why: 'Trunk stiffness for holding form when tired', core: true },
  ],
  // Single leg + hips.
  'Legs B': [
    { name: 'Bulgarian split squat', hevy: ['Bulgarian Split Squat (Dumbbell)', 'Reverse Lunge (Dumbbell)'], why: 'Single-leg strength and balance, like every running stride', main: true, sideFirst: true, how: LOWER_SLOWLY },
    { name: 'Hip thrust', hevy: ['Hip Thrust (Machine)', 'Hip Thrust (Barbell)'], why: 'Glute power for the bike and run', main: true },
    { name: 'Single-leg extension, 3 s pause at the top', hevy: ['Single Leg Extensions'], why: 'Keeps the patellar tendons strong as running builds', sideFirst: true },
    { name: 'Side plank', why: 'Hip stability; keeps knees tracking on the run', core: true },
    { name: 'Dead bug', why: 'Deep core control', core: true },
  ],
  // Press + pulls.
  'Upper body': [
    { name: 'Bench press', hevy: ['Bench Press (Barbell)', 'Bench Press (Dumbbell)'], why: 'Pressing strength', main: true },
    { name: 'Close-grip lat pulldown or pull-ups', hevy: ['Lat Pulldown - Close Grip (Cable)', 'Lat Pulldown (Cable)', 'Lat Pulldown (Machine)', 'Pull Up (Weighted)'], why: 'The pull of your swim stroke', main: true },
    { name: 'Barbell or dumbbell row', hevy: ['Bent Over Row (Barbell)', 'Dumbbell Row', 'Seated Cable Row - V Grip (Cable)', 'Iso-Lateral Row (Machine)'], why: 'Back and swim pull', main: true },
    { name: 'Face pulls', hevy: ['Face Pull'], why: 'Rotator cuff and posture: swimmer-shoulder insurance' },
  ],
};

/** The plan's lifts that have a Hevy match, for the lifting summary on the Strength tab. */
export const PLAN_LIFTS = Object.entries(SESSIONS).flatMap(([kind, list]) =>
  list.filter((e) => e.hevy).map(({ name, hevy, main }) => ({ name, hevy, main: main === true, area: kind === 'Upper body' ? 'Upper body' : 'Legs' })),
);

export function strengthPhase(w: PlanWeek): StrengthPhase {
  return w.phase === 'Prep' || w.phase === 'Base 1' || w.phase === 'Base 2' ? 'MS' : 'SM';
}

const LEGS_DAYS = new Set([0, 3]);

/** Hops for the patellar tendon, from Base 1: one step at a time. */
const plyoSteps = (side: string) => ['Pogo hops, 3 × 20', 'Skipping and A-skips, 3 × 20 m', 'Two-leg bounds, 3 × 6', `Single-leg hops, 3 × 10 a side, ${side} first`];
const PLYO_MINS = 5;
const hasPlyos = (w: PlanWeek) => Boolean(knee()) && w.phase !== 'Prep';

/** Days with a strength session this week (0 = Monday). Legs Mon/Thu, upper body Wed/Fri. */
export function strengthDays(w: PlanWeek): number[] {
  if (w.race || w.phase === 'Race' || w.phase === 'Transition') return [];
  // Half rehearsal week: a light upper-body session only, so your legs are fresh on Sunday.
  if (w.rehearsal) return [2];
  // Rest, test, Big Day and Peak weeks: lighter legs on Monday, upper body on Wednesday (in test weeks,
  // three days before the run test and away from the swim test).
  if (w.kind === 'easy' || w.tests || w.bigDay || w.phase === 'Peak') return [0, 2];
  if (w.phase === 'Build 1' || w.phase === 'Build 2') return [0, 2, 4]; // legs once, upper twice
  return [0, 2, 3, 4]; // Prep to Base 3: legs twice, upper twice
}

/** Which session falls on a day. With legs once a week, A and B alternate by week. */
export function sessionKind(w: PlanWeek, dow: number): StrengthSessionKind {
  if (!LEGS_DAYS.has(dow)) return 'Upper body';
  if (dow === 3) return 'Legs B';
  return strengthDays(w).includes(3) || w.week % 2 === 0 ? 'Legs A' : 'Legs B';
}

export interface StrengthSession {
  name: string;
  blocks: Block[];
  description: string;
  mins: number;
  lifts: LiftPrescription[];
}

const range = ([a, b]: [number, number]) => (a === b ? `${a}` : `${a}–${b}`);
const round5 = (n: number) => Math.round(n / 5) * 5;

export function buildStrength(w: PlanWeek, dow: number, only?: StrengthSessionKind): StrengthSession {
  const phase = strengthPhase(w);
  const info = PHASE_INFO[phase];
  const kind = only ?? sessionKind(w, dow);
  const exercises = SESSIONS[kind];
  // Rest and test weeks: 2 sets, and lighter (more reps left in the tank).
  const light = w.kind === 'easy' || Boolean(w.tests || w.bigDay || w.rehearsal) || w.phase === 'Peak';

  const lifts: LiftPrescription[] = exercises.map((e) => {
    const accessory = !e.main && !e.core;
    const sets = light ? 2 : accessory || e.core ? (phase === 'MS' ? 3 : 2) : info.sets;
    const reps: [number, number] = accessory ? [10, 12] : info.reps;
    const rir = info.rir + (light ? 2 : 0);
    return {
      name: e.name,
      ...(e.hevy ? { hevy: e.hevy } : {}),
      sets,
      ...(e.core ? { secs: [30, 45] as [number, number] } : { reps, rir }),
      ...(e.main ? { main: true } : {}),
    };
  });

  const legs = kind !== 'Upper body';
  const plyos = legs && hasPlyos(w);
  // About 3 min per heavy set (lift and rest), 2 per accessory set, 1.5 per core set, plus the warmup.
  const warm = 8;
  const stepMins = lifts.map((l) => l.sets * (l.main ? 3 : l.secs ? 1.5 : 2));
  const mins = round5(warm + (plyos ? PLYO_MINS : 0) + stepMins.reduce((a, b) => a + b, 0));
  const blocks: Block[] = [
    { title: 'Warmup', steps: [{ cue: 'Easy cardio, mobility, then 2–3 lighter sets of the first lift', secs: warm * 60 }] },
    ...(plyos ? [{ title: 'Hops', steps: [{ cue: 'Your current hop step (see notes)', secs: PLYO_MINS * 60 }] }] : []),
    { title: 'Lifts', steps: exercises.map((e, i) => ({ cue: e.name, secs: Math.round(stepMins[i]!) * 60 })) },
  ];
  const lines = exercises.map((e, i) => {
    const l = lifts[i]!;
    const how = [e.sideFirst && sideFirst(), e.how].filter(Boolean).join(' ');
    return `• ${e.name}: ${l.sets} × ${l.secs ? `${range(l.secs)} s` : range(l.reps!)}\n  ${e.why}${how ? `\n  ${how}` : ''}`;
  });
  const hops = plyos
    ? [
        `Hops first, after the warmup (for your ${knee()!.side} knee): ${plyoSteps(knee()!.side).join(' → ')}. Stay on a step until a session leaves no knee reaction the next morning, then move up one.${light ? ' This week: stay on your current step.' : ''}`,
        '',
      ]
    : [];
  const tag = light ? ' (light)' : phase === 'SM' ? ' (maintenance)' : '';
  const description = [
    `${info.name} (${phase}) · ${kind.toLowerCase()}${light ? ` · ${w.tests ? 'test week' : w.phase === 'Peak' || w.rehearsal ? 'sharpening for the race' : 'rest week'}: 2 sets, lighter` : ''}`,
    `Main lifts: ${light ? 2 : info.sets} × ${range(info.reps)}, rest ${info.rest} between sets. Everything else 10–12 reps, moderate.`,
    light ? 'Lighter than usual: leave 4 or more reps in the tank.' : info.load,
    '',
    ...hops,
    ...lines,
    '',
    WEIGHTS_IN_DASHBOARD,
    'On a day with a swim, ride or run, lift after it, not before. Never to failure.',
    legs
      ? 'Legs only today: no heavy pressing. Extras are fine if they are upper body.'
      : 'Upper body only: no leg work today. Extras such as arms and shoulders afterwards are fine.',
  ].join('\n');
  const name = phase === 'MS' && !light ? `Strength · Heavy ${kind === 'Upper body' ? 'upper body' : `legs ${kind.at(-1)}`}` : `Strength · ${kind}${tag}`;
  return { name, blocks, description, mins, lifts };
}
