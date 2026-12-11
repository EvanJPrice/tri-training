// An uploaded lab report (a PDF, a photo or a CSV export), read into the Lab tests form. The server sends the file to Claude
// (Anthropic's API) with the schema below and gets numbers back; this file turns that reading into a form draft for
// you to check against the report. Nothing is saved until you press Save: the draft goes through parseHealthTest then.

import type { HealthKind, Marker } from './health.ts';

/** File types a report can be: a PDF, a photo of the page, or a CSV (some DEXA services only export that). */
export const REPORT_MEDIA_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'text/csv'] as const;
export type ReportMediaType = (typeof REPORT_MEDIA_TYPES)[number];
/** Biggest file we read, in bytes (before base64). Hosted functions reject bodies past about 4.5 MB. */
export const REPORT_MAX_BYTES = 3_000_000;

/**
 * What the report said, as the form will show it. Every field is optional: a number the report didn't have is left
 * blank for you to fill in, and `unsure` lists what the reader wasn't certain of.
 */
export interface ReportDraft {
  kind: HealthKind;
  date?: string;
  where?: string;
  notes?: string;
  sport?: 'run' | 'bike';
  vo2max?: number;
  weightKg?: number;
  maxHr?: number;
  vt1Hr?: number;
  vt2Hr?: number;
  vt1Pace?: number;
  vt2Pace?: number;
  vt1Power?: number;
  vt2Power?: number;
  bodyFatPct?: number;
  leanKg?: number;
  fatKg?: number;
  boneKg?: number;
  visceralFatG?: number;
  boneZ?: number;
  name?: string;
  markers?: Marker[];
  unsure: string[];
}

/** Numbers the reader can report, with what each means. Sent as `{ field, value }` pairs: the API limits nullable fields. */
const VALUE_FIELDS = {
  vo2max: 'VO2 max, ml/kg/min',
  weightKg: 'body weight or DEXA total mass, kg (convert from lb)',
  maxHr: 'VO2 max test: highest heart rate reached, bpm',
  vt1Hr: 'heart rate at VT1 / aerobic threshold / LT1, bpm',
  vt2Hr: 'heart rate at VT2 / respiratory compensation point / anaerobic threshold / LT2, bpm',
  vt1PaceSecPerKm: 'treadmill speed at VT1 as seconds per km (12 km/h = 300)',
  vt2PaceSecPerKm: 'treadmill speed at VT2 as seconds per km',
  vt1Power: 'bike power at VT1, W',
  vt2Power: 'bike power at VT2, W',
  bodyFatPct: 'DEXA total body fat, %',
  leanKg: 'DEXA total lean soft tissue mass, kg (not counting bone)',
  fatKg: 'DEXA total fat mass, kg',
  boneKg: 'DEXA total bone mineral content, kg',
  visceralFatG: 'DEXA visceral adipose tissue mass, g',
  boneZ: 'DEXA total body bone density Z-score',
} as const;
type ValueField = keyof typeof VALUE_FIELDS;

/** The JSON the model fills in (structured output). Strings it couldn't find are empty, numbers are left out. */
export const READING_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['vo2max', 'dexa', 'panel', 'unknown'], description: 'vo2max: a VO2 max / metabolic / lactate test. dexa: a DEXA body composition scan. panel: blood work or any other lab panel of named markers. unknown: none of these.' },
    date: { type: 'string', description: 'Date of the test or sample, YYYY-MM-DD. Empty if not on the report.' },
    where: { type: 'string', description: 'Clinic, lab or facility name. Empty if not on the report.' },
    sport: { type: 'string', enum: ['run', 'bike', 'unknown'], description: 'VO2 max test: treadmill (run) or bike. unknown for other kinds.' },
    values: {
      type: 'array',
      description: `VO2 max test or DEXA scan: each number the report gives, once. Leave out anything not on the report. Fields: ${Object.entries(VALUE_FIELDS).map(([k, v]) => `${k} = ${v}`).join('; ')}.`,
      items: {
        type: 'object',
        properties: { field: { type: 'string', enum: Object.keys(VALUE_FIELDS) }, value: { type: 'number' } },
        required: ['field', 'value'],
        additionalProperties: false,
      },
    },
    panelName: { type: 'string', description: 'Panel: a short name, e.g. "Blood work", "Lipid panel", "Iron panel". Empty for other kinds.' },
    markers: {
      type: 'array',
      description: 'Panel: every result on the report, in order. Empty for other kinds.',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'The marker as the report names it, e.g. "Ferritin", "Hemoglobin", "Vitamin D (25-OH)".' },
          value: { type: 'number', description: 'The result as a number. For "<5" use 5 and say so in unsure.' },
          unit: { type: 'string', description: 'Unit as printed, e.g. "ug/L", "mmol/L", "g/L". Empty string if none.' },
          low: { type: ['number', 'null'], description: 'Lower end of the lab reference range, if printed.' },
          high: { type: ['number', 'null'], description: 'Upper end of the lab reference range, if printed.' },
        },
        required: ['name', 'value', 'unit', 'low', 'high'],
        additionalProperties: false,
      },
    },
    notes: { type: 'string', description: 'Anything else from the report worth keeping with the result, in one or two short sentences. Empty if nothing.' },
    unsure: { type: 'array', items: { type: 'string' }, description: 'Each thing you could not read clearly, had to convert, or guessed at, as one short plain-English sentence for the athlete, naming the measurement in words (e.g. "Weight was converted from 159 lb to 72.1 kg."), never a field name. Empty if the report was clear.' },
  },
  required: ['kind', 'date', 'where', 'sport', 'values', 'panelName', 'markers', 'notes', 'unsure'],
  additionalProperties: false,
};

export const READING_PROMPT = `This is a lab report that an endurance athlete wants to record in their training dashboard. Read it and fill in the JSON.

- Decide what kind of report it is: a VO2 max (metabolic or lactate) test, a DEXA body composition scan, or a panel of named markers such as blood work. Fill only what applies to that kind.
- Copy numbers exactly as printed. Convert units only where a field asks for it (weight to kg, treadmill speed to seconds per km), and note each conversion in unsure.
- For a panel, list every marker on the report with its unit and the lab's reference range when one is printed. A range like "< 5.0" has only a high; "> 40" has only a low.
- A CSV export may hold several scans or body regions: use the most recent scan's whole-body totals, and give its date.
- Put anything you can't read clearly, or had to guess at, in unsure. Never invent a number: leave it out instead.`;

/** The model's answer, shaped by READING_SCHEMA. */
export interface Reading {
  kind: 'vo2max' | 'dexa' | 'panel' | 'unknown';
  date: string;
  where: string;
  sport: 'run' | 'bike' | 'unknown';
  values: Array<{ field: ValueField; value: number }>;
  panelName: string;
  markers: Array<{ name: string; value: number; unit: string; low: number | null; high: number | null }>;
  notes: string;
  unsure: string[];
}

const num = (v: unknown, digits = 1): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n)) return undefined;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};
const text = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : []);

/**
 * The model's reading as a form draft, or what's wrong with it. Numbers are copied over as they are (the form checks
 * ranges when you save); a date that can't be right is dropped and noted, so the form asks you for it.
 */
export function draftFromReading(reading: unknown, today: string): ReportDraft | string {
  const r = (reading ?? {}) as Partial<Reading>;
  const unsure = strings(r.unsure);
  if (r.kind !== 'vo2max' && r.kind !== 'dexa' && r.kind !== 'panel') {
    return `This doesn't look like a VO2 max test, a DEXA scan or a lab panel.${unsure.length ? ` ${unsure.join(' ')}` : ''}`;
  }
  const draft: ReportDraft = { kind: r.kind, unsure };
  const date = text(r.date, 10);
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= '2000-01-01' && date <= today) draft.date = date;
  else unsure.push(date ? `The date read as ${date}, which can't be right: pick the test date.` : 'No date found on the report: pick the test date.');
  const where = text(r.where, 80);
  if (where) draft.where = where;
  const notes = text(r.notes, 1000);
  if (notes) draft.notes = notes;

  const values = new Map<string, unknown>((Array.isArray(r.values) ? r.values : []).map((x) => [x?.field, x?.value]));
  const take = (k: keyof ReportDraft, field: ValueField, digits = 1) => {
    const v = values.get(field);
    const n = num(v, digits);
    if (n != null) (draft as unknown as Record<string, number>)[k] = n;
  };
  if (r.kind === 'vo2max') {
    draft.sport = r.sport === 'bike' ? 'bike' : 'run';
    if (r.sport !== 'bike' && r.sport !== 'run') unsure.push("The report didn't say treadmill or bike: check \"On\".");
    take('vo2max', 'vo2max');
    take('weightKg', 'weightKg');
    take('maxHr', 'maxHr', 0);
    take('vt1Hr', 'vt1Hr', 0);
    take('vt2Hr', 'vt2Hr', 0);
    if (draft.sport === 'run') {
      take('vt1Pace', 'vt1PaceSecPerKm', 0);
      take('vt2Pace', 'vt2PaceSecPerKm', 0);
    } else {
      take('vt1Power', 'vt1Power', 0);
      take('vt2Power', 'vt2Power', 0);
    }
    if (draft.vo2max == null) unsure.push('No VO2 max value found: type it in.');
  } else if (r.kind === 'dexa') {
    take('weightKg', 'weightKg');
    take('bodyFatPct', 'bodyFatPct');
    take('leanKg', 'leanKg');
    take('fatKg', 'fatKg');
    take('boneKg', 'boneKg', 2);
    take('visceralFatG', 'visceralFatG', 0);
    take('boneZ', 'boneZ');
    if (draft.weightKg == null && draft.leanKg != null && draft.fatKg != null) {
      draft.weightKg = num(draft.leanKg + draft.fatKg + (draft.boneKg ?? 0));
      unsure.push('Total mass was added up from lean, fat and bone: check it against the report.');
    }
    if (draft.bodyFatPct == null && draft.fatKg != null && draft.weightKg) {
      draft.bodyFatPct = num((draft.fatKg / draft.weightKg) * 100);
      unsure.push('Body fat % was worked out from fat mass and total mass: check it against the report.');
    }
    for (const [k, label] of [['weightKg', 'total mass'], ['bodyFatPct', 'body fat %'], ['leanKg', 'lean mass']] as const) {
      if (draft[k] == null) unsure.push(`No ${label} found: type it in.`);
    }
  } else {
    draft.name = text(r.panelName, 80) ?? 'Blood work';
    const markers: Marker[] = [];
    for (const m of Array.isArray(r.markers) ? r.markers : []) {
      const name = text(m?.name, 80);
      const value = num(m?.value, 3);
      if (!name || value == null) continue;
      const low = num(m.low, 3);
      const high = num(m.high, 3);
      markers.push({ name, value, unit: text(m.unit, 20) ?? '', ...(low != null && { low }), ...(high != null && { high }) });
    }
    if (!markers.length) return `No results could be read off this report.${unsure.length ? ` ${unsure.join(' ')}` : ''}`;
    draft.markers = markers;
  }
  return draft;
}
