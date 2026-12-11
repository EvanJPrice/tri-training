import { useState, type ReactNode } from 'react';
import { formatShortDate } from '../../shared/dates.ts';
import { formZone, type FormZone } from '../../shared/pmc.ts';
import type { Dashboard } from '../api.ts';
import { Drawer } from './Drawer.tsx';
import { COMPLIANCE, fmtHours, PMC_COLOR, signed } from './format.ts';
import { WeekSummaryTable } from './WeekSummaryTable.tsx';

export type KpiKey = 'ctl' | 'atl' | 'tsb' | 'week';

const ZONE_TONE: Record<FormZone, string> = {
  Transition: 'var(--muted)',
  Fresh: 'var(--ok-ink)',
  Neutral: 'var(--muted)',
  'Optimal training': 'var(--accent)',
  'High risk': 'var(--bad-ink)',
};

/** Four key numbers. Click one for its formula and the numbers behind it. */
export function KpiStrip({ d }: { d: Dashboard }) {
  const [open, setOpen] = useState<KpiKey | null>(null);
  const r = d.readiness;
  const s = d.week.summary;
  const zone = r.tsb != null ? formZone(r.tsb) : null;
  const pct = s.planned.total.hours > 0 ? Math.min(100, Math.round((s.completed.total.hours / s.planned.total.hours) * 100)) : 0;
  const plannedItems = d.week.days.flatMap((x) => x.items.filter((it) => it.planned));
  const done = plannedItems.filter((it) => it.activity || it.markedDone).length;

  return (
    <>
      <section className="kpi-row">
        <Tile label="Fitness" sub={`${signed(r.ramp)} this week`} color={PMC_COLOR.ctl} onClick={() => setOpen('ctl')}>{r.ctl ?? '—'}</Tile>
        <Tile label="Fatigue" sub="7-day load" color={PMC_COLOR.atl} onClick={() => setOpen('atl')}>{r.atl ?? '—'}</Tile>
        <Tile label="Form" sub={<span style={{ color: zone ? ZONE_TONE[zone] : undefined }}>{zone ?? '—'}</span>} color={PMC_COLOR.tsb} onClick={() => setOpen('tsb')}>{signed(r.tsb)}</Tile>
        <Tile label="This week" sub={`${done} of ${plannedItems.length} workouts done${s.compliancePct != null ? ` · ${s.compliancePct}% on plan` : ''}`} onClick={() => setOpen('week')} bar={pct}>
          {fmtHours(s.completed.total.hours)} <small>/ {fmtHours(s.planned.total.hours)} h</small>
        </Tile>
      </section>
      {open && (
        <Drawer title={TITLES[open]} onClose={() => setOpen(null)}>
          <KpiDetail k={open} d={d} />
        </Drawer>
      )}
    </>
  );
}

const TITLES: Record<KpiKey, string> = { ctl: 'Fitness (CTL)', atl: 'Fatigue (ATL)', tsb: 'Form (TSB)', week: 'This week' };

function Tile({ label, sub, color, bar, onClick, children }: { label: string; sub: ReactNode; color?: string; bar?: number; onClick: () => void; children: ReactNode }) {
  return (
    <button className="kpi" onClick={onClick}>
      <span className="kpi-label">{color && <i style={{ background: color }} />}{label}</span>
      <span className="kpi-value">{children}</span>
      {bar != null && <span className="kpi-bar"><span style={{ width: `${bar}%` }} /></span>}
      <span className="kpi-sub">{sub}</span>
    </button>
  );
}

function LastWeek({ d }: { d: Dashboard }) {
  const rows = d.pmc.filter((x) => x.date <= d.today).slice(-7);
  return (
    <table className="mini">
      <thead><tr><th>Date</th><th>TSS</th><th>Fitness</th><th>Fatigue</th><th>Form</th></tr></thead>
      <tbody>
        {rows.map((x) => (
          <tr key={x.date}><td>{formatShortDate(x.date)}</td><td>{Math.round(x.tss)}</td><td>{x.ctl}</td><td>{x.atl}</td><td>{signed(x.tsb)}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

export function KpiDetail({ k, d }: { k: KpiKey; d: Dashboard }) {
  const r = d.readiness;
  switch (k) {
    case 'ctl':
      return (
        <>
          <p className="formula">CTL today = CTL yesterday + (TSS today − CTL yesterday) ÷ 42</p>
          <h3>Ramp rate: {signed(r.ramp)} per week</h3>
          <p className="formula">Ramp = CTL today − CTL 7 days ago</p>
          <h3>Last 7 days</h3>
          <LastWeek d={d} />
        </>
      );
    case 'atl':
      return (
        <>
          <p className="formula">ATL today = ATL yesterday + (TSS today − ATL yesterday) ÷ 7</p>
          <h3>Last 7 days</h3>
          <LastWeek d={d} />
        </>
      );
    case 'tsb':
      return (
        <>
          <p className="formula">Form today = fitness yesterday − fatigue yesterday</p>
          <table className="mini">
            <thead><tr><th>Form</th><th>Meaning</th></tr></thead>
            <tbody>
              <tr><td>above +25</td><td>Transition: fitness fading</td></tr>
              <tr><td>+5 to +25</td><td>Fresh, race-ready</td></tr>
              <tr><td>−10 to +5</td><td>Neutral</td></tr>
              <tr><td>−30 to −10</td><td>Optimal training</td></tr>
              <tr><td>below −30</td><td>High risk</td></tr>
            </tbody>
          </table>
          <h3>Last 7 days</h3>
          <LastWeek d={d} />
        </>
      );
    case 'week':
      return (
        <>
          <WeekSummaryTable summary={d.week.summary} />
          <h3>Compliance</h3>
          <p className="formula">Completed duration ÷ planned duration</p>
          <ul className="legend">
            {(['green', 'yellow', 'orange', 'red', 'grey'] as const).map((c) => (
              <li key={c}><i style={{ background: COMPLIANCE[c].color }} />{COMPLIANCE[c].label}: {d.week.summary.counts[c]}</li>
            ))}
          </ul>
        </>
      );
  }
}
