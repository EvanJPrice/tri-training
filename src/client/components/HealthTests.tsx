import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { formatShortDate, todayLocal } from '../../shared/dates.ts';
import {
  dexaNotes,
  HEALTH_KIND_LABEL,
  lastPanel,
  restingKcal,
  retestDate,
  vo2Notes,
  type DexaTest,
  type HealthKind,
  type HealthTest,
  type Note,
  type PanelTest,
  type Vo2Test,
} from '../../shared/health.ts';
import { groupReadings, rangeText, readMarker, type MarkerReading } from '../../shared/markers.ts';
import type { ReportDraft } from '../../shared/report.ts';
import type { Thresholds } from '../../shared/types.ts';
import { formatPace, parseDuration } from '../../shared/zones.ts';
import { api, type WeightEntry } from '../api.ts';
import { prepareReport } from '../upload.ts';
import { LB, savedUnit, toUnit, type Unit } from './BodyWeight.tsx';
import { liftChartFrom } from './Lifts.tsx';
import { ProgressChart } from './ProgressChart.tsx';
import { Icon, UPLOAD } from './icons.tsx';

const COMMON_MARKERS = [
  'Ferritin', 'Hemoglobin', 'Hematocrit', 'Iron', 'Transferrin saturation', 'Vitamin D (25-OH)', 'Vitamin B12', 'Folate', 'TSH', 'Free T4', 'Testosterone',
  'Cortisol', 'CK', 'Magnesium', 'HbA1c', 'Glucose (fasting)', 'LDL cholesterol', 'HDL cholesterol', 'Triglycerides', 'hs-CRP', 'Creatinine', 'ALT', 'AST',
];

const year = (iso: string) => `${formatShortDate(iso)} ${iso.slice(0, 4)}`;
const byDate = <T extends HealthTest>(xs: T[]) => [...xs].sort((a, b) => a.date.localeCompare(b.date));
const chartFrom = (dates: string[]) => (dates[0] && dates[0] < liftChartFrom() ? dates[0] : liftChartFrom());
const dueText = (t: HealthTest) => {
  const due = retestDate(t);
  return due <= todayLocal() ? 'due for a retest' : `retest around ${formatShortDate(due)} ${due.slice(0, 4)}`;
};

const foldKey = (kind: string) => `lab-folded:${kind}`;
const isFolded = (kind: string) => {
  try { return localStorage.getItem(foldKey(kind)) === '1'; } catch { return false; }
};

/** A lab test card: a coloured tag per kind, the date large, then where. Click the header to fold the card into it. */
function LabCard({ kind, className, date, dateWhenOpen = true, sub, controls, children }: {
  kind: string;
  className: string;
  date?: string;
  dateWhenOpen?: boolean;
  sub: string;
  controls?: ReactNode;
  children: ReactNode;
}) {
  const [folded, setFolded] = useState(() => isFolded(kind));
  const toggle = () => {
    setFolded(!folded);
    try {
      if (folded) localStorage.removeItem(foldKey(kind));
      else localStorage.setItem(foldKey(kind), '1');
    } catch { /* fine: it just won't be remembered */ }
  };
  return (
    <section className={`card lab-card ${className}${folded ? ' folded' : ''}`}>
      <div className="lab-head">
        <button type="button" className="lab-toggle" aria-expanded={!folded} onClick={toggle}>
          <span className="lab-tag">{kind}</span>
          {date && (folded || dateWhenOpen) && <span className="lab-date">{year(date)}</span>}
          <span className="lab-sub">{sub}</span>
        </button>
        {!folded && controls}
        <button type="button" className="lab-chev" aria-label={folded ? `Show ${kind}` : `Fold ${kind}`} aria-expanded={!folded} onClick={toggle}>{folded ? '▸' : '▾'}</button>
      </div>
      {!folded && children}
    </section>
  );
}

/** Loads your lab tests and latest weight, for the Zones & tests tab and the Strength tab. */
export function useHealth() {
  const [tests, setTests] = useState<HealthTest[] | null>(null);
  const [weights, setWeights] = useState<WeightEntry[]>([]);
  const [readsReports, setReadsReports] = useState(false);
  const load = () => {
    api.healthTests().then(setTests, () => setTests([]));
    api.weights().then(setWeights, () => {});
  };
  useEffect(load, []);
  useEffect(() => {
    api.reportReader().then((r) => setReadsReports(r.enabled), () => {});
  }, []);
  return { tests, weightNow: weights.at(-1) ?? null, readsReports, reload: load };
}

/** Takeaways, one line each. */
function Notes({ notes }: { notes: Note[] }) {
  if (!notes.length) return null;
  return (
    <ul className="flags health-notes">
      {notes.map((n) => (
        <li key={n.title} className={`flag ${n.level === 'good' ? 'info' : n.level === 'info' ? 'plain' : n.level}`}>{n.title}</li>
      ))}
    </ul>
  );
}

/** Charts, past results and when to retest, folded away under the takeaways. */
function History({ latest, count, children }: { latest: HealthTest; count: number; children: ReactNode }) {
  return (
    <details className="lab-history">
      <summary>
        {count > 1 ? `History · ${count} results` : 'Past results'}
        <span className="muted"> · {dueText(latest)}</span>
      </summary>
      {children}
    </details>
  );
}

function TestList<T extends HealthTest>({ tests, describe, onEdit, onDelete }: { tests: T[]; describe: (t: T) => string; onEdit: (t: T) => void; onDelete: (t: T) => void }) {
  return (
    <ul className="tests">
      {[...tests].reverse().map((t) => (
        <li key={t.id}>
          <span className="date">{year(t.date)}</span>
          <span>{t.where ?? ''}{t.notes && <span className="muted">{t.where ? ' · ' : ''}{t.notes}</span>}</span>
          <span className="value"><button className="link inline" onClick={() => onEdit(t)}>{describe(t)}</button></span>
          <button className="link" aria-label="Delete test" onClick={() => confirm(`Delete the ${HEALTH_KIND_LABEL[t.kind]} from ${year(t.date)}?`) && onDelete(t)}>✕</button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Lab tests on the Zones & tests tab: VO2 max, DEXA scans and blood work (or any panel), each read against your
 * training. Flagged results also show in the dashboard's readiness checks.
 */
export function HealthTests({ thresholds }: { thresholds: Thresholds }) {
  const { tests, weightNow, readsReports, reload } = useHealth();
  const [editing, setEditing] = useState<HealthTest | null>(null);
  const [draft, setDraft] = useState<ReportDraft | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [formKey, setFormKey] = useState(0);
  const [open, setOpen] = useState(false);
  const [unit, setUnit] = useState<Unit>(savedUnit() ?? 'kg');
  if (!tests) return <section className="card"><h2>Lab tests</h2><p className="hint">Loading…</p></section>;

  const vo2 = byDate(tests.filter((t): t is Vo2Test => t.kind === 'vo2max'));
  const dexa = byDate(tests.filter((t): t is DexaTest => t.kind === 'dexa'));
  const panels = byDate(tests.filter((t): t is PanelTest => t.kind === 'panel'));
  const showForm = () => {
    setFormKey((k) => k + 1);
    setOpen(true);
    requestAnimationFrame(() => document.getElementById('lab-add')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const edit = (t: HealthTest) => {
    setEditing(t);
    setDraft(null);
    showForm();
  };
  const closeForm = () => {
    setEditing(null);
    setDraft(null);
    setOpen(false);
    setFormKey((k) => k + 1);
  };
  /** A report from the file picker or camera: shrink it, have the server read it, and open the form with what it said. */
  const upload = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    setReadError(null);
    setReading(`Reading ${file.name}…`);
    try {
      const prepared = await prepareReport(file);
      if (typeof prepared === 'string') {
        setReadError(prepared);
        return;
      }
      const read = await api.readReport(prepared.type, prepared.data);
      setEditing(null);
      setDraft(read);
      showForm();
    } catch (err) {
      setReadError((err as Error).message);
    } finally {
      setReading(null);
    }
  };
  const remove = async (t: HealthTest) => {
    await api.deleteHealthTest(t.id);
    reload();
  };
  const w = (kg: number) => `${toUnit(kg, unit)} ${unit}`;
  /** Typing a result in by hand, when reports can be uploaded (otherwise the "Add a result" toggle opens the form). */
  const typeIn = () => {
    setEditing(null);
    setDraft(null);
    setReadError(null);
    showForm();
  };
  const formTitle = editing ? `Edit the ${HEALTH_KIND_LABEL[editing.kind]} from ${year(editing.date)}` : draft ? `Check the ${HEALTH_KIND_LABEL[draft.kind]} read from your report` : 'Add a result';
  const form = (onCancel?: () => void) => (
    <HealthForm key={formKey} tests={tests} editing={editing} draft={draft} unit={unit} setUnit={setUnit} onDone={() => { closeForm(); reload(); }} onCancel={onCancel} />
  );

  return (
    <>
      {vo2.length > 0 && <Vo2Card tests={vo2} thresholds={thresholds} weightNow={weightNow?.kg} onEdit={edit} onDelete={remove} />}
      {dexa.length > 0 && <DexaCard tests={dexa} weightNow={weightNow} unit={unit} setUnit={setUnit} w={w} onEdit={edit} onDelete={remove} />}
      {panels.length > 0 && <PanelsCard tests={panels} onEdit={edit} onDelete={remove} />}

      <section className="card" id="lab-add">
        <h2>Lab tests</h2>
        {readsReports && (
          <div className="report-upload">
            <input ref={fileInput} type="file" accept="application/pdf,image/*,.csv,text/csv" onChange={upload} hidden />
            <button type="button" className="upload-report" disabled={!!reading} onClick={() => fileInput.current?.click()}><Icon d={UPLOAD} />{reading ? 'Reading…' : 'Upload'}</button>
            {!reading && !open && <button type="button" className="link" onClick={typeIn}>or type it in</button>}
            {reading && <span className="hint">{reading}</span>}
            {readError && <span className="error">{readError}</span>}
          </div>
        )}
        {readsReports ? (
          open && (
            <div className="add-test">
              <p className="form-title">{formTitle}</p>
              {form(closeForm)}
            </div>
          )
        ) : (
          <details className="add-test" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
            <summary>{formTitle}</summary>
            {open && form(editing ? () => { setEditing(null); setFormKey((k) => k + 1); } : undefined)}
          </details>
        )}
      </section>
    </>
  );
}

function Vo2Card({ tests, thresholds, weightNow, onEdit, onDelete }: { tests: Vo2Test[]; thresholds: Thresholds; weightNow?: number; onEdit: (t: HealthTest) => void; onDelete: (t: HealthTest) => void }) {
  const latest = tests.at(-1)!;
  const first = tests[0]!;
  const points = tests.map((t) => ({ date: t.date, value: t.vo2max }));
  const change = tests.length > 1 ? Math.round((latest.vo2max - first.vo2max) * 10) / 10 : null;
  const speed = (hr?: number, pace?: number, power?: number) => (hr ? `${hr} bpm${pace ? ` · ${formatPace(pace)} /km` : power ? ` · ${power} W` : ''}` : '—');
  return (
    <LabCard kind="VO2 max test" className="lab-vo2" date={latest.date} sub={[latest.sport === 'run' ? 'Treadmill' : 'Bike', latest.where].filter(Boolean).join(' · ')}>
      <div className="stat-row">
        <div><dt>VO2 max</dt><dd>{latest.vo2max} <span className="muted">ml/kg/min</span></dd></div>
        <div><dt>VT1 (aerobic)</dt><dd>{speed(latest.vt1Hr, latest.vt1Pace, latest.vt1Power)}</dd></div>
        <div><dt>VT2 (threshold)</dt><dd>{speed(latest.vt2Hr, latest.vt2Pace, latest.vt2Power)}</dd></div>
        {latest.maxHr && <div><dt>Max HR</dt><dd>{latest.maxHr} bpm</dd></div>}
      </div>
      <Notes notes={vo2Notes(latest, thresholds, weightNow)} />
      <History latest={latest} count={tests.length}>
        {tests.length > 1 && (
          <div className="progress-charts">
            <ProgressChart label="VO2 max" unit="ml/kg/min" fmt={(v) => v.toFixed(1)} points={points} from={chartFrom([first.date])} pad={2} sub={`${change! >= 0 ? '+' : '−'}${Math.abs(change!)} since ${formatShortDate(first.date)}`} />
          </div>
        )}
        <TestList tests={tests} describe={(t) => `${t.vo2max} ml/kg/min`} onEdit={onEdit} onDelete={onDelete} />
      </History>
    </LabCard>
  );
}

function DexaCard({ tests, weightNow, unit, setUnit, w, onEdit, onDelete }: {
  tests: DexaTest[];
  weightNow: WeightEntry | null;
  unit: Unit;
  setUnit: (u: Unit) => void;
  w: (kg: number) => string;
  onEdit: (t: HealthTest) => void;
  onDelete: (t: HealthTest) => void;
}) {
  const latest = tests.at(-1)!;
  const before = tests.at(-2);
  const from = chartFrom([tests[0]!.date]);
  const fat = (t: DexaTest) => t.fatKg ?? (t.weightKg * t.bodyFatPct) / 100;
  return (
    <LabCard kind="DEXA body composition" className="lab-dexa" date={latest.date} sub={latest.where ?? ''} controls={
      <div className="segmented">
        {(['kg', 'lb'] as const).map((u) => <button key={u} className={unit === u ? 'on' : ''} onClick={() => setUnit(u)}>{u}</button>)}
      </div>
    }>
      <div className="stat-row">
        <div><dt>Body fat</dt><dd>{latest.bodyFatPct}%</dd></div>
        <div><dt>Lean mass</dt><dd>{w(latest.leanKg)}</dd></div>
        <div><dt>Fat mass</dt><dd>{w(fat(latest))}</dd></div>
        <div><dt>Resting burn</dt><dd>{restingKcal(latest).toLocaleString('en-US')} <span className="muted">kcal</span></dd></div>
        {latest.boneZ != null && <div><dt>Bone Z-score</dt><dd>{latest.boneZ}</dd></div>}
        {latest.visceralFatG != null && <div><dt>Visceral fat</dt><dd>{latest.visceralFatG} g</dd></div>}
      </div>
      <Notes notes={dexaNotes(latest, before, weightNow)} />
      <History latest={latest} count={tests.length}>
        {tests.length > 1 && (
          <div className="progress-charts">
            <ProgressChart label="Body fat" unit="%" fmt={(v) => v.toFixed(1)} points={tests.map((t) => ({ date: t.date, value: t.bodyFatPct }))} from={from} pad={1} lowerIsBetter sub={`since ${formatShortDate(tests[0]!.date)}`} />
            <ProgressChart label="Lean mass" unit={unit} fmt={(v) => v.toFixed(1)} points={tests.map((t) => ({ date: t.date, value: toUnit(t.leanKg, unit) }))} from={from} pad={1} sub={`since ${formatShortDate(tests[0]!.date)}`} />
          </div>
        )}
        <TestList tests={tests} describe={(t) => `${t.bodyFatPct}% · lean ${w(t.leanKg)}`} onEdit={onEdit} onDelete={onDelete} />
      </History>
    </LabCard>
  );
}

const normName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Blood work: one block per report, newest first and open; older ones fold under their date. */
function PanelsCard({ tests, onEdit, onDelete }: { tests: PanelTest[]; onEdit: (t: HealthTest) => void; onDelete: (t: HealthTest) => void }) {
  const newest = [...tests].reverse();
  const latest = newest[0]!;
  return (
    <LabCard kind="Blood work" className="lab-blood" date={latest.date} dateWhenOpen={false} sub={`${tests.length} report${tests.length === 1 ? '' : 's'} · ${dueText(latest)}`}>
      {newest.map((panel, i) => {
        const before = tests.filter((t) => t.date < panel.date);
        const body = <PanelReport panel={panel} before={before} onEdit={onEdit} onDelete={onDelete} />;
        return i === 0 ? (
          <article key={panel.id} className="lab-report">{body}</article>
        ) : (
          <details key={panel.id} className="lab-report older">
            <summary><b>{year(panel.date)}</b> <span className="muted">{panel.name} · {panel.markers.length} markers</span></summary>
            {body}
          </details>
        );
      })}
    </LabCard>
  );
}

function PanelReport({ panel, before, onEdit, onDelete }: { panel: PanelTest; before: PanelTest[]; onEdit: (t: HealthTest) => void; onDelete: (t: HealthTest) => void }) {
  const readings = panel.markers.map(readMarker);
  const groups = groupReadings(readings);
  const flagged = readings.filter((r) => r.level !== 'ok' || r.status === 'low' || r.status === 'high');
  const outside = readings.filter((r) => r.status === 'low' || r.status === 'high').length;
  const count = (level: MarkerReading['level']) => readings.filter((r) => r.level === level).length;
  const previous = (name: string) => {
    for (const t of [...before].reverse()) {
      const m = t.markers.find((x) => normName(x.name) === normName(name));
      if (m) return { date: t.date, value: m.value };
    }
    return undefined;
  };
  const row = (r: MarkerReading, verdict: boolean) => <MarkerLine key={r.name} r={r} prev={previous(r.name)} verdict={verdict} />;
  return (
    <>
      <header className="report-head">
        <div>
          <h3>{year(panel.date)}</h3>
          <p className="lab-sub">{[panel.name, panel.where].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="report-actions">
          <button className="link" onClick={() => onEdit(panel)}>Edit</button>
          <button className="link" aria-label="Delete report" onClick={() => confirm(`Delete the blood work from ${year(panel.date)}?`) && onDelete(panel)}>✕</button>
        </div>
      </header>
      <div className="tally" aria-label={`${count('ok')} fine, ${count('note')} to watch, ${count('warn')} worth a look`}>
        <div className="tally-bar">
          {(['ok', 'note', 'warn'] as const).map((l) => count(l) > 0 && <span key={l} className={`t-${l}`} style={{ flexGrow: count(l) }} />)}
        </div>
        <p><b>{readings.length - outside} of {readings.length}</b> in the lab's range{count('warn') ? <> · <b>{count('warn')}</b> worth a look</> : null}{count('note') ? <> · <b>{count('note')}</b> to watch</> : null}</p>
      </div>
      {flagged.length > 0 && (
        <>
          <h4 className="report-sec">Flagged</h4>
          <ul className="marker-lines">{flagged.map((r) => row(r, true))}</ul>
        </>
      )}
      <h4 className="report-sec">By body system</h4>
      <div className="marker-groups">
        {groups.map((g) => {
          const level = g.flagged.some((r) => r.level === 'warn') ? 'warn' : g.flagged.length ? 'note' : 'ok';
          return (
            <details key={g.group} className="marker-group">
              <summary>
                <span className={`g-dot ${level}`} aria-hidden />
                <span className="g-name">{g.group}</span>
                <span className="g-count">{g.readings.length}</span>
                <span className="g-take">{g.takeaway}</span>
              </summary>
              <ul className="marker-lines">{g.readings.map((r) => row(r, false))}</ul>
            </details>
          );
        })}
      </div>
      {panel.notes && <p className="hint report-notes">From the report: {panel.notes}</p>}
    </>
  );
}

/** One marker: its plain name, the value, and where it sits in the lab's range; flagged ones add the verdict. */
function MarkerLine({ r, prev, verdict }: { r: MarkerReading; prev?: { date: string; value: number }; verdict: boolean }) {
  const off = r.status === 'low' || r.status === 'high';
  return (
    <li className={`marker-line lvl-${r.level}${off ? ' off' : ''}`}>
      <div className="ml-name">
        <b>{r.label}</b>
        <span>{r.label !== r.name ? r.name : ''}</span>
      </div>
      <div className="ml-value">
        {r.value} <span className="muted">{r.unit}</span>
        {prev && <span className="ml-prev">was {prev.value} on {year(prev.date)}</span>}
      </div>
      <RangeBar r={r} />
      {verdict && <p className="ml-why"><b>{r.verdict.charAt(0).toUpperCase() + r.verdict.slice(1)}</b></p>}
    </li>
  );
}

/** The lab's range as a band, with the result as a dot on it. */
function RangeBar({ r }: { r: MarkerReading }) {
  const { low, high, value } = r;
  if (low == null && high == null) return <div className="rbar"><span className="rbar-none">no range given</span></div>;
  let min: number, max: number;
  if (low != null && high != null) {
    const span = high - low || Math.abs(high) || 1;
    min = low - span * 0.4;
    max = high + span * 0.4;
    if (low >= 0) min = Math.max(0, min);
  } else if (high != null) {
    min = 0;
    max = high * 1.5 || 1;
  } else {
    min = Math.max(0, low! * 0.4);
    max = Math.max(low! * 2, value * 1.15);
  }
  const pad = (max - min) * 0.04;
  min = Math.min(min, value - pad);
  max = Math.max(max, value + pad);
  const pct = (x: number) => `${((x - min) / (max - min)) * 100}%`;
  const from = low ?? min;
  const to = high ?? max;
  return (
    <div className="rbar" title={`Lab range ${rangeText(r)}`}>
      <div className="rbar-track">
        <span className={`rbar-band${low == null ? ' open-low' : ''}${high == null ? ' open-high' : ''}`} style={{ left: pct(from), width: `${((to - from) / (max - min)) * 100}%` }} />
        <span className={`rbar-dot ${r.level}${r.status === 'low' || r.status === 'high' ? ' off' : ''}`} style={{ left: pct(value) }} />
      </div>
      <div className="rbar-labels">
        {low != null && <span style={{ left: pct(low) }}>{low}</span>}
        {high != null && <span style={{ left: pct(high) }}>{high}</span>}
      </div>
    </div>
  );
}

type MarkerRow = { name: string; value: string; unit: string; low: string; high: string };
const blankRow = (): MarkerRow => ({ name: '', value: '', unit: '', low: '', high: '' });
const s = (n?: number) => (n == null ? '' : String(n));

/** The form for a new result, for editing one (`editing`), or for checking what was read from an uploaded report (`draft`). */
function HealthForm({ tests, editing, draft = null, unit, setUnit, onDone, onCancel }: { tests: HealthTest[]; editing: HealthTest | null; draft?: ReportDraft | null; unit: Unit; setUnit: (u: Unit) => void; onDone: () => void; onCancel?: () => void }) {
  const from = editing ?? draft;
  const [kind, setKind] = useState<HealthKind>(from?.kind ?? 'vo2max');
  const [date, setDate] = useState(from?.date ?? todayLocal());
  const [where, setWhere] = useState(from?.where ?? '');
  const [notes, setNotes] = useState(from?.notes ?? '');
  const e = from as unknown as Partial<Omit<Vo2Test, 'kind'> & Omit<DexaTest, 'kind'>> | null;
  const kgIn = (kg?: number) => (kg == null ? '' : String(toUnit(kg, unit)));
  const [v, setV] = useState<Record<string, string>>(() => ({
    sport: e?.sport ?? 'run', vo2max: s(e?.vo2max), maxHr: s(e?.maxHr), vt1Hr: s(e?.vt1Hr), vt2Hr: s(e?.vt2Hr),
    vt1Pace: e?.vt1Pace ? formatPace(e.vt1Pace) : '', vt2Pace: e?.vt2Pace ? formatPace(e.vt2Pace) : '', vt1Power: s(e?.vt1Power), vt2Power: s(e?.vt2Power),
    weightKg: kgIn(e?.weightKg), bodyFatPct: s(e?.bodyFatPct), leanKg: kgIn(e?.leanKg), fatKg: kgIn(e?.fatKg), boneKg: kgIn(e?.boneKg), visceralFatG: s(e?.visceralFatG), boneZ: s(e?.boneZ),
  }));
  // Markers to start from: the panel being edited, the one read from a report, or (blank values) the last one saved.
  const fromReport = draft?.kind === 'panel' && draft.markers ? { name: draft.name ?? 'Blood work', markers: draft.markers } : null;
  const copyFrom = editing?.kind === 'panel' || fromReport ? null : lastPanel(tests);
  const start = editing?.kind === 'panel' ? editing : fromReport ?? copyFrom;
  const [name, setName] = useState(start?.name ?? 'Blood work');
  const [rows, setRows] = useState<MarkerRow[]>(() =>
    start ? start.markers.map((m) => ({ name: m.name, value: copyFrom ? '' : String(m.value), unit: m.unit, low: s(m.low), high: s(m.high) })) : [blankRow(), blankRow(), blankRow()],
  );
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (ev: { target: { value: string } }) => setV((x) => ({ ...x, [k]: ev.target.value }));
  const setRow = (i: number, k: keyof MarkerRow, value: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: value } : r)));
  const panelNames = [...new Set(tests.filter((t): t is PanelTest => t.kind === 'panel').map((t) => t.name))];

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    setMsg(null);
    const kg = (x?: string) => (x?.trim() ? Number(x) * (unit === 'lb' ? LB : 1) : undefined);
    const pace = (x?: string) => (x?.trim() ? parseDuration(x) || NaN : undefined);
    const base = { date, where, notes };
    const body =
      kind === 'vo2max'
        ? { ...base, kind, sport: v.sport, vo2max: v.vo2max, weightKg: kg(v.weightKg), maxHr: v.maxHr, vt1Hr: v.vt1Hr, vt2Hr: v.vt2Hr, ...(v.sport === 'run' ? { vt1Pace: pace(v.vt1Pace), vt2Pace: pace(v.vt2Pace) } : { vt1Power: v.vt1Power, vt2Power: v.vt2Power }) }
        : kind === 'dexa'
          ? { ...base, kind, weightKg: kg(v.weightKg), bodyFatPct: v.bodyFatPct, leanKg: kg(v.leanKg), fatKg: kg(v.fatKg), boneKg: kg(v.boneKg), visceralFatG: v.visceralFatG, boneZ: v.boneZ }
          : { ...base, kind, name, markers: rows };
    setBusy(true);
    try {
      await api.saveHealthTest(body as never, editing?.id);
      onDone();
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const field = (k: string, label: string, placeholder = '', type = 'number') => (
    <label key={k}>{label}<input type={type} inputMode={type === 'number' ? 'decimal' : undefined} step="any" placeholder={placeholder} value={v[k] ?? ''} onChange={set(k)} /></label>
  );
  const unitPick = (
    <div className="segmented">
      {(['kg', 'lb'] as const).map((u) => <button key={u} type="button" className={unit === u ? 'on' : ''} onClick={() => setUnit(u)}>{u}</button>)}
    </div>
  );

  return (
    <form className="test-form health-form" onSubmit={submit}>
      {!from && (
        <label>Test<select value={kind} onChange={(ev) => setKind(ev.target.value as HealthKind)}>{(['vo2max', 'dexa', 'panel'] as const).map((k) => <option key={k} value={k}>{HEALTH_KIND_LABEL[k]}</option>)}</select></label>
      )}
      {draft && draft.unsure.length > 0 && (
        <div className="report-check">
          <ul className="hint">
            {draft.unsure.map((u) => <li key={u}>{u}</li>)}
          </ul>
        </div>
      )}
      <label>Date<input type="date" value={date} max={todayLocal()} onChange={(ev) => ev.target.value && setDate(ev.target.value)} required /></label>
      <label>Clinic or lab<input value={where} onChange={(ev) => setWhere(ev.target.value)} placeholder="optional" /></label>

      {kind === 'vo2max' && (
        <>
          <label>On<select value={v.sport} onChange={set('sport')}><option value="run">Treadmill (run)</option><option value="bike">Bike</option></select></label>
          {field('vo2max', 'VO2 max (ml/kg/min)', '55.0')}
          <div className="row space"><span className="hint">Weight on the day</span>{unitPick}</div>
          {field('weightKg', `Weight (${unit})`, 'optional')}
          {field('vt1Hr', 'VT1 / aerobic threshold HR (bpm)', 'optional')}
          {v.sport === 'run' ? field('vt1Pace', 'VT1 pace (m:ss /km)', 'optional', 'text') : field('vt1Power', 'VT1 power (W)', 'optional')}
          {field('vt2Hr', 'VT2 / anaerobic threshold HR (bpm)', 'optional')}
          {v.sport === 'run' ? field('vt2Pace', 'VT2 pace (m:ss /km)', 'optional', 'text') : field('vt2Power', 'VT2 power (W)', 'optional')}
          {field('maxHr', 'Max HR (bpm)', 'optional')}
        </>
      )}

      {kind === 'dexa' && (
        <>
          <div className="row space"><span className="hint">Masses in</span>{unitPick}</div>
          {field('weightKg', `Total mass (${unit})`)}
          {field('bodyFatPct', 'Body fat (%)', '15.0')}
          {field('leanKg', `Lean mass (${unit})`, 'lean soft tissue')}
          {field('fatKg', `Fat mass (${unit})`, 'optional')}
          {field('boneKg', `Bone mineral content (${unit})`, 'optional')}
          {field('boneZ', 'Bone density Z-score', 'optional')}
          {field('visceralFatG', 'Visceral fat (g)', 'optional')}
        </>
      )}

      {kind === 'panel' && (
        <>
          <label>Panel<input list="panel-names" value={name} onChange={(ev) => setName(ev.target.value)} placeholder="Blood work" /></label>
          <datalist id="panel-names">{panelNames.map((n) => <option key={n} value={n} />)}</datalist>
          <datalist id="marker-names">{COMMON_MARKERS.map((n) => <option key={n} value={n} />)}</datalist>
          <div className="marker-rows">
            <div className="marker-row head"><span>Marker</span><span>Value</span><span>Unit</span><span>Lab range</span><span /></div>
            {rows.map((r, i) => (
              <div className="marker-row" key={i}>
                <input list="marker-names" aria-label="Marker" placeholder="Ferritin" value={r.name} onChange={(ev) => setRow(i, 'name', ev.target.value)} />
                <input type="number" inputMode="decimal" step="any" aria-label="Value" value={r.value} onChange={(ev) => setRow(i, 'value', ev.target.value)} />
                <input aria-label="Unit" placeholder="µg/L" value={r.unit} onChange={(ev) => setRow(i, 'unit', ev.target.value)} />
                <span className="marker-range">
                  <input type="number" inputMode="decimal" step="any" aria-label="Range low" placeholder="low" value={r.low} onChange={(ev) => setRow(i, 'low', ev.target.value)} />
                  <input type="number" inputMode="decimal" step="any" aria-label="Range high" placeholder="high" value={r.high} onChange={(ev) => setRow(i, 'high', ev.target.value)} />
                </span>
                <button type="button" className="link" aria-label="Remove marker" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
          </div>
          <button type="button" className="link" onClick={() => setRows((rs) => [...rs, blankRow()])}>+ Add a marker</button>
        </>
      )}

      <label>Notes<input value={notes} onChange={(ev) => setNotes(ev.target.value)} placeholder="optional" /></label>
      <div className="row">
        <button type="submit" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Save'}</button>
        {onCancel && <button type="button" className="secondary" onClick={onCancel}>Cancel</button>}
      </div>
      {msg && <p className="error">{msg}</p>}
    </form>
  );
}

/** On the Strength tab's Body weight card: your latest scan as a stat row. */
export function DexaLine({ unit }: { unit: Unit }) {
  const { tests } = useHealth();
  const latest = byDate((tests ?? []).filter((t): t is DexaTest => t.kind === 'dexa')).at(-1);
  if (!latest) return null;
  return (
    <p className="hint">
      <b>DEXA {formatShortDate(latest.date)}</b> · {latest.bodyFatPct}% fat · {toUnit(latest.leanKg, unit)} {unit} lean · {restingKcal(latest).toLocaleString('en-US')} kcal/day <a href="#zones-tests">Lab tests →</a>
    </p>
  );
}
