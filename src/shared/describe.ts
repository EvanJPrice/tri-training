// Reads a workout's text (the intervals.icu format the watch gets) back into parts the dashboard can lay out:
// paragraphs, bullet lists, and blocks of steps ("Cadence drills 6x" then "- 1m 81-89% LTHR 100-110rpm").
// Anything it doesn't recognise stays a paragraph, so nothing is ever lost.

export interface ParsedStep {
  cue?: string;
  /** "15 min", "1 min 30 s", "150 m" */
  amount?: string;
  /** "70–80% LTHR", "Z2 pace" */
  target?: string;
  /** "100–110 rpm" */
  cadence?: string;
  rest: boolean;
}

export type Section =
  | { kind: 'text'; lines: string[] }
  | { kind: 'list'; items: Array<{ text: string; sub?: string }> }
  | { kind: 'block'; title?: string; reps?: number; total?: string; steps: ParsedStep[] };

const TIME = /^(?:(\d+)h)?(?:(\d+)m(?!tr))?(?:(\d+)s)?$/;
const DIST = /^(\d+(?:\.\d+)?)(mtr|km)$/;
const dash = (s: string) => s.replace(/(\d)-(\d)/g, '$1–$2');

function secsOf(tok: string): number | null {
  const m = TIME.exec(tok);
  if (!m || !(m[1] || m[2] || m[3])) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

export function fmtSecs(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h) return `${h} h${m ? ` ${m} min` : ''}`;
  if (m) return `${m} min${s ? ` ${s} s` : ''}`;
  return `${s} s`;
}

function prettyTarget(t: string): string {
  let out = dash(t.replace(/(\d+:\d{2})\/100m-(\d+:\d{2})\/100m/, '$1–$2/100 m')).replace(/\bPace$/, 'pace');
  if (/^\d+(–\d+)?%$/.test(out)) out += ' FTP';
  return out;
}

interface Measured {
  step: ParsedStep;
  secs?: number;
  meters?: number;
}

function parseStep(line: string): Measured {
  const toks = line.replace(/^-\s*/, '').trim().split(/\s+/).filter(Boolean);
  let cadence: string | undefined;
  if (toks.length && /^\d+(-\d+)?rpm$/.test(toks.at(-1)!)) cadence = dash(toks.pop()!.replace('rpm', '')) + ' rpm';
  const i = toks.findIndex((t) => secsOf(t) != null || DIST.test(t));
  const cue = (i < 0 ? toks : toks.slice(0, i)).join(' ') || undefined;
  const after = i < 0 ? '' : toks.slice(i + 1).join(' ');
  let secs: number | undefined;
  let meters: number | undefined;
  let amount: string | undefined;
  if (i >= 0) {
    const tok = toks[i]!;
    const d = DIST.exec(tok);
    if (d) {
      meters = Number(d[1]) * (d[2] === 'km' ? 1000 : 1);
      amount = meters >= 1000 && d[2] === 'km' ? `${d[1]} km` : `${meters} m`;
    } else {
      secs = secsOf(tok)!;
      amount = fmtSecs(secs);
    }
  }
  const rest = /^(rest|walk|recover)/i.test(cue ?? '') && !after;
  return {
    step: { ...(cue ? { cue } : {}), ...(amount ? { amount } : {}), ...(after ? { target: prettyTarget(after) } : {}), ...(cadence ? { cadence } : {}), rest },
    secs,
    meters,
  };
}

function blockTotal(steps: Measured[], reps: number): string | undefined {
  if (steps.some((s) => s.meters != null)) {
    const m = steps.reduce((a, s) => a + (s.meters ?? 0), 0) * reps;
    return m >= 1000 ? `${(m / 1000).toFixed(m % 1000 ? 1 : 0)} km` : `${m} m`;
  }
  if (steps.every((s) => s.secs != null)) return fmtSecs(steps.reduce((a, s) => a + s.secs!, 0) * reps);
  return undefined;
}

export function parseWorkout(text: string): Section[] {
  const out: Section[] = [];
  for (const chunk of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = chunk.split('\n').filter((l) => l.trim() !== '');
    if (!lines.length) continue;
    const stepAt = lines.findIndex((l) => /^- /.test(l));
    if (stepAt >= 0 && stepAt <= 1 && lines.slice(stepAt).every((l) => /^- /.test(l))) {
      const header = stepAt === 1 ? lines[0]!.trim() : '';
      const m = /^(.*?)\s*(?:(\d+)x)?$/.exec(header)!;
      const reps = m[2] ? Number(m[2]) : undefined;
      const steps = lines.slice(stepAt).map(parseStep);
      out.push({
        kind: 'block',
        ...(m[1] ? { title: m[1] } : {}),
        ...(reps && reps > 1 ? { reps } : {}),
        ...(reps && reps > 1 ? { total: blockTotal(steps, reps) } : {}),
        steps: steps.map((s) => s.step),
      });
      continue;
    }
    // Text, then maybe bullets ("• Bench press: 2 × 4–6" with an indented reason under each).
    let text: string[] = [];
    let items: Array<{ text: string; sub?: string }> = [];
    const flushText = () => text.length && (out.push({ kind: 'text', lines: text }), (text = []));
    const flushList = () => items.length && (out.push({ kind: 'list', items }), (items = []));
    for (const l of lines) {
      if (l.startsWith('• ')) {
        flushText();
        items.push({ text: l.slice(2).trim() });
      } else if (/^\s{2,}\S/.test(l) && items.length) {
        const last = items.at(-1)!;
        last.sub = last.sub ? `${last.sub} ${l.trim()}` : l.trim();
      } else {
        flushList();
        text.push(l.trim());
      }
    }
    flushText();
    flushList();
  }
  return out;
}
