// What each blood marker is, which body system it belongs to, and how to read a result: against the lab's range,
// knowing which way is fine (low LDL, high HDL), and against what endurance athletes aim for (ferritin, vitamin D).

import type { Marker } from './health.ts';

export const MARKER_GROUPS = ['Blood count', 'Iron and vitamins', 'Blood sugar', 'Cholesterol and fats', 'Liver', 'Kidneys and salts', 'Thyroid and hormones', 'Inflammation and muscle', 'Other'] as const;
export type MarkerGroup = (typeof MARKER_GROUPS)[number];

type Verdict = { level: 'warn' | 'note'; title: string };

interface Known {
  match: RegExp;
  label: string;
  group: MarkerGroup;
  /** Under the lab's range is no concern (LDL, liver enzymes, CRP). */
  lowIsFine?: boolean;
  /** Over the lab's range is no concern (HDL, eGFR, B12). */
  highIsFine?: boolean;
  /** Where endurance athletes aim, when it differs from the lab's range. */
  athlete?: (value: number, unit: string) => Verdict | null;
}

// First match wins, so the specific names come before the general ones (HbA1c before hemoglobin, LDL before cholesterol).
const KNOWN: Known[] = [
  { match: /a1c/, label: 'HbA1c', group: 'Blood sugar', lowIsFine: true },
  { match: /glucose/, label: 'Glucose', group: 'Blood sugar' },
  { match: /^wbc|white blood|leukocyte/, label: 'White cells', group: 'Blood count' },
  { match: /^rbc|red blood cell|erythrocyte/, label: 'Red cells', group: 'Blood count' },
  { match: /hemoglobin|haemoglobin|^hgb|^hb$/, label: 'Hemoglobin', group: 'Blood count' },
  { match: /hematocrit|haematocrit|^hct/, label: 'Hematocrit', group: 'Blood count' },
  { match: /^mchc/, label: 'MCHC', group: 'Blood count' },
  { match: /^mch\b/, label: 'MCH', group: 'Blood count' },
  { match: /^mcv/, label: 'MCV', group: 'Blood count' },
  { match: /^rdw/, label: 'RDW', group: 'Blood count' },
  { match: /platelet/, label: 'Platelets', group: 'Blood count' },
  { match: /neutrophil/, label: 'Neutrophils', group: 'Blood count' },
  { match: /lymphocyte/, label: 'Lymphocytes', group: 'Blood count' },
  { match: /monocyte/, label: 'Monocytes', group: 'Blood count' },
  { match: /eosinophil/, label: 'Eosinophils', group: 'Blood count', lowIsFine: true },
  { match: /basophil/, label: 'Basophils', group: 'Blood count', lowIsFine: true },
  { match: /immature gran|granulocytes immature/, label: 'Immature granulocytes', group: 'Blood count', lowIsFine: true },
  {
    match: /ferritin/, label: 'Ferritin', group: 'Iron and vitamins',
    // ng/mL and µg/L are the same number.
    athlete: (v) =>
      v < 30
        ? { level: 'warn', title: 'low for endurance training' }
        : v < 50
          ? { level: 'note', title: 'under 50, the endurance target' }
          : null,
  },
  { match: /transferrin sat|^tsat|iron sat/, label: 'Iron saturation', group: 'Iron and vitamins' },
  { match: /^iron|serum iron/, label: 'Iron', group: 'Iron and vitamins' },
  { match: /b12|cobalamin/, label: 'Vitamin B12', group: 'Iron and vitamins', highIsFine: true },
  { match: /folate|folic/, label: 'Folate', group: 'Iron and vitamins', highIsFine: true },
  {
    match: /vitamin d|25 oh|25 hydroxy/, label: 'Vitamin D', group: 'Iron and vitamins',
    athlete: (v, unit) => {
      const nmol = /nmol/i.test(unit) ? v : v * 2.496;
      return nmol < 50
        ? { level: 'warn', title: 'low' }
        : nmol < 75
          ? { level: 'note', title: 'under 75 nmol/L, the sports target' }
          : null;
    },
  },
  { match: /cholesterol cholesterol in hdl|chol hdl|hdl ratio|cholesterol ratio/, label: 'Cholesterol / HDL ratio', group: 'Cholesterol and fats', lowIsFine: true },
  { match: /non hdl/, label: 'Non-HDL cholesterol', group: 'Cholesterol and fats', lowIsFine: true },
  { match: /ldl/, label: 'LDL cholesterol', group: 'Cholesterol and fats', lowIsFine: true },
  { match: /hdl/, label: 'HDL cholesterol', group: 'Cholesterol and fats', highIsFine: true },
  { match: /triglyceride/, label: 'Triglycerides', group: 'Cholesterol and fats', lowIsFine: true },
  { match: /apo.?b|apolipoprotein b/, label: 'ApoB', group: 'Cholesterol and fats', lowIsFine: true },
  { match: /cholesterol/, label: 'Total cholesterol', group: 'Cholesterol and fats', lowIsFine: true },
  { match: /alanine|^alt\b/, label: 'ALT', group: 'Liver', lowIsFine: true },
  { match: /aspartate|^ast\b/, label: 'AST', group: 'Liver', lowIsFine: true },
  { match: /alkaline phos|^alp\b/, label: 'ALP', group: 'Liver' },
  { match: /gamma glutamyl|^ggt/, label: 'GGT', group: 'Liver', lowIsFine: true },
  { match: /bilirubin/, label: 'Bilirubin', group: 'Liver', lowIsFine: true },
  { match: /albumin/, label: 'Albumin', group: 'Liver' },
  { match: /^(total )?protein/, label: 'Total protein', group: 'Liver' },
  { match: /glomerular|gfr/, label: 'eGFR', group: 'Kidneys and salts', highIsFine: true },
  { match: /creatinine/, label: 'Creatinine', group: 'Kidneys and salts', lowIsFine: true },
  { match: /urea|^bun\b/, label: 'Urea', group: 'Kidneys and salts' },
  { match: /sodium/, label: 'Sodium', group: 'Kidneys and salts' },
  { match: /potassium/, label: 'Potassium', group: 'Kidneys and salts' },
  { match: /chloride/, label: 'Chloride', group: 'Kidneys and salts' },
  { match: /calcium/, label: 'Calcium', group: 'Kidneys and salts' },
  { match: /magnesium/, label: 'Magnesium', group: 'Kidneys and salts' },
  { match: /tsh|thyroid stim/, label: 'TSH', group: 'Thyroid and hormones' },
  { match: /free t4|ft4/, label: 'Free T4', group: 'Thyroid and hormones' },
  { match: /free t3|ft3/, label: 'Free T3', group: 'Thyroid and hormones' },
  { match: /testosterone/, label: 'Testosterone', group: 'Thyroid and hormones' },
  { match: /cortisol/, label: 'Cortisol', group: 'Thyroid and hormones' },
  { match: /crp|c reactive/, label: 'CRP', group: 'Inflammation and muscle', lowIsFine: true },
  { match: /^ck\b|creatine kinase/, label: 'CK', group: 'Inflammation and muscle', lowIsFine: true },
];

const norm = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const known = (name: string) => KNOWN.find((k) => k.match.test(norm(name)));

/** The lab's range in words: "15–250 ug/L", "up to 5 mg/L", "60+". */
export function rangeText(m: { low?: number; high?: number; unit?: string }): string {
  if (m.low == null && m.high == null) return '';
  const r = m.low != null && m.high != null ? `${m.low}–${m.high}` : m.low != null ? `${m.low}+` : `up to ${m.high}`;
  return `${r}${m.unit ? ` ${m.unit}` : ''}`;
}

export interface MarkerReading {
  name: string;
  /** A plain name: "LDL cholesterol" for "Cholesterol In LDL". */
  label: string;
  group: MarkerGroup;
  value: number;
  unit: string;
  low?: number;
  high?: number;
  /** Against the lab's range; `top`/`bottom` is right on its edge. */
  status: 'in' | 'low' | 'high' | 'top' | 'bottom' | 'none';
  /** ok: nothing to do. note: worth knowing. warn: worth acting on. */
  level: 'ok' | 'note' | 'warn';
  /** The verdict in a few words. */
  verdict: string;
}

/** One marker's result: what it is and what it means. */
export function readMarker(m: Marker): MarkerReading {
  const k = known(m.name);
  const base = { name: m.name, label: k?.label ?? m.name, group: k?.group ?? ('Other' as MarkerGroup), value: m.value, unit: m.unit, low: m.low, high: m.high };
  const status: MarkerReading['status'] =
    m.low != null && m.value < m.low ? 'low'
    : m.high != null && m.value > m.high ? 'high'
    : m.high != null && m.value === m.high ? 'top'
    : m.low != null && m.value === m.low ? 'bottom'
    : m.low == null && m.high == null ? 'none'
    : 'in';
  const athlete = k?.athlete?.(m.value, m.unit) ?? null;
  const read = (level: MarkerReading['level'], verdict: string): MarkerReading => ({ ...base, status, level, verdict });

  if (status === 'low' || status === 'high') {
    const below = status === 'low';
    if (below ? k?.lowIsFine : k?.highIsFine) return read('ok', `${below ? 'Below' : 'Above'} range, fine`);
    return read('warn', `${below ? 'below' : 'above'} the lab's range`);
  }
  if (status === 'top' || status === 'bottom') {
    const top = status === 'top';
    if (!(top ? k?.highIsFine : k?.lowIsFine)) return read('note', `at the ${top ? 'top' : 'bottom'} of the range`);
  }
  if (athlete) return read(athlete.level, athlete.title);
  return read('ok', status === 'none' ? 'no range given' : 'in range');
}

export interface GroupSummary {
  group: MarkerGroup;
  readings: MarkerReading[];
  /** Readings worth a look: a warn or a note. */
  flagged: MarkerReading[];
  /** The group's verdict: what's flagged, else how many are in range. */
  takeaway: string;
}

/** Readings by body system, in a fixed order, each with its verdict. */
export function groupReadings(readings: MarkerReading[]): GroupSummary[] {
  return MARKER_GROUPS.flatMap((group) => {
    const rs = readings.filter((r) => r.group === group);
    if (!rs.length) return [];
    const flagged = rs.filter((r) => r.level !== 'ok');
    const takeaway = flagged.length ? flagged.map((r) => r.label).join(', ') : rs.every((r) => r.status === 'none') ? 'no ranges given' : `all ${rs.length} in range`;
    return [{ group, readings: rs, flagged, takeaway }];
  });
}
