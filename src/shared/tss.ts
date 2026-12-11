// Training Stress Score for planned workouts, using TrainingPeaks' definitions:
//
//   TSS  = (s × NP × IF) / (FTP × 3600) × 100  =  hours × IF² × 100,   IF = NP / FTP        (bike, power)
//   rTSS = hours × IF² × 100,                                         IF = NGP / threshold pace (run)
//   sTSS = hours × IF³ × 100,                                         IF = swim speed / threshold swim speed
//          (moving time only; rest intervals are excluded)
//
// A planned workout has no recorded power or pace, so each step's IF comes from its target:
// - % FTP targets: IF = the midpoint of the range.
// - Swim pace targets: IF = CSS pace ÷ target pace (the midpoint).
// - % LTHR targets: heart rate is converted to the equivalent power/pace intensity by lining up
//   Friel's heart-rate zones with his power (bike) and pace (run) zones, zone edge to zone edge.
//   This is an estimate, the same idea as TrainingPeaks' hrTSS, which scores time in HR zones.

import type { Block, Sport, Step, Thresholds } from './types.ts';

type Anchor = [number, number];

/** Bike: fraction of LTHR → fraction of FTP. Edges of Friel bike HR zones ↔ Coggan power zones. */
export const BIKE_HR_TO_IF: Anchor[] = [
  [0.7, 0.45],
  [0.81, 0.55], // Z1/Z2
  [0.895, 0.745], // Z2/Z3
  [0.935, 0.895], // Z3/Z4
  [0.995, 1.045], // Z4/Z5
  [1.06, 1.2], // Z5b/Z5c ↔ Z5/Z6
];

/** Run: fraction of LTHR → fraction of threshold speed. Friel run HR zones ↔ run pace zones (speed). */
export const RUN_HR_TO_IF: Anchor[] = [
  [0.7, 0.6],
  [0.85, 0.78], // Z1/Z2
  [0.895, 0.88], // Z2/Z3
  [0.945, 0.945], // Z3/Z4
  [0.995, 1.0], // Z4/Z5a
  [1.06, 1.11], // Z5b/Z5c
];

export function interpolate(anchors: Anchor[], x: number): number {
  const first = anchors[0]!;
  const last = anchors[anchors.length - 1]!;
  const seg = (a: Anchor, b: Anchor) => a[1] + ((x - a[0]) * (b[1] - a[1])) / (b[0] - a[0]);
  if (x <= first[0]) return seg(first, anchors[1]!);
  if (x >= last[0]) return seg(anchors[anchors.length - 2]!, last);
  for (let i = 1; i < anchors.length; i++) {
    const a = anchors[i - 1]!;
    const b = anchors[i]!;
    if (x <= b[0]) return seg(a, b);
  }
  return last[1];
}

const DEFAULT_CSS = 120;

const mid = (a: number, b: number) => (a + b) / 2;
const mmss = (m: string, s: string) => Number(m) * 60 + Number(s);

/** Swim pace (s/100 m) a step is swum at; used for both its duration and its IF. */
export function swimStepPace(step: Step, th: Thresholds): number {
  const css = th.cssSecPer100 ?? DEFAULT_CSS;
  const t = step.target ?? '';
  const abs = t.match(/(\d+):(\d{2})\/100m-(\d+):(\d{2})\/100m Pace/);
  if (abs) return mid(mmss(abs[1]!, abs[2]!), mmss(abs[3]!, abs[4]!));
  const zone = t.match(/^Z(\d) Pace$/);
  if (zone) return css + ({ 1: 12.5, 2: 8, 3: 4, 4: 0.5, 5: -3 } as Record<number, number>)[Number(zone[1])]!;
  const pct = t.match(/^(\d+)-(\d+)% Pace$/);
  if (pct) return css / (mid(Number(pct[1]), Number(pct[2])) / 100);
  return css; // untargeted swim efforts (time trials) are swum at about CSS
}

/** Intensity Factor of one step, or 0 for rest. */
export function stepIF(step: Step, sport: Sport, th: Thresholds): number {
  const cue = (step.cue ?? '').toLowerCase();
  if (cue === 'rest' || cue.startsWith('rest ')) return 0;
  if (sport === 'Swim') return (th.cssSecPer100 ?? DEFAULT_CSS) / swimStepPace(step, th);
  const t = step.target ?? '';
  const hr = t.match(/^(\d+)-(\d+)% LTHR$/);
  if (hr) return interpolate(sport === 'Ride' ? BIKE_HR_TO_IF : RUN_HR_TO_IF, mid(Number(hr[1]), Number(hr[2])) / 100);
  const pw = t.match(/^(\d+)-(\d+)%$/);
  if (pw) return mid(Number(pw[1]), Number(pw[2])) / 100;
  if (cue === 'walk' || cue.startsWith('walk')) return 0.45;
  if (cue.includes('stride')) return 1.05;
  if (cue.includes('time trial') || cue.includes('test')) return 1.0;
  return 0.65; // untargeted easy step
}

function stepSeconds(step: Step, sport: Sport, th: Thresholds): number {
  if (step.secs != null) return step.secs;
  if (step.meters != null && sport === 'Swim') return (step.meters / 100) * swimStepPace(step, th);
  return 0;
}

export interface TssResult {
  tss: number;
  if: number;
  /** Moving time used for the score (swim rest excluded). */
  movingSecs: number;
}

/** Planned TSS (bike/run) or sTSS (swim) for a structured workout. */
export function plannedTss(blocks: Block[], sport: Sport, th: Thresholds): TssResult | null {
  if (sport === 'WeightTraining') return null;
  const exponent = sport === 'Swim' ? 3 : 2;
  let score = 0;
  let movingSecs = 0;
  for (const b of blocks) {
    const reps = b.reps ?? 1;
    for (const st of b.steps) {
      const intensity = stepIF(st, sport, th);
      if (intensity === 0) continue; // rest
      const secs = stepSeconds(st, sport, th) * reps;
      movingSecs += secs;
      score += (secs / 3600) * intensity ** exponent * 100;
    }
  }
  if (movingSecs === 0) return { tss: 0, if: 0, movingSecs: 0 };
  const hours = movingSecs / 3600;
  return { tss: Math.round(score), if: Math.round((score / (hours * 100)) ** (1 / exponent) * 100) / 100, movingSecs };
}

/** TSS for a power file: (s × NP × IF) / (FTP × 3600) × 100. Exposed for the formulas page and tests. */
export function powerTss(seconds: number, normalizedPower: number, ftp: number): number {
  const intensity = normalizedPower / ftp;
  return ((seconds * normalizedPower * intensity) / (ftp * 3600)) * 100;
}
