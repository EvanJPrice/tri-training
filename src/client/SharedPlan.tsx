import { useEffect, useMemo, useState } from 'react';
import { applyProfile, RACE_NAME } from '../shared/plan.ts';
import { formatShortDate } from '../shared/dates.ts';
import { api, type SeasonWeek, type SharedStatus } from './api.ts';
import { CalendarView, type CalendarSource } from './components/CalendarView.tsx';
import { SeasonGlance } from './components/SeasonView.tsx';

/** The read-only page behind a share link (/share/<token>): the season at a glance, then the calendar by week or month. */
export function SharedPlan({ token }: { token: string }) {
  const shared = useMemo(() => api.shared(token), [token]);
  const source: CalendarSource = useMemo(() => ({ week: shared.week, month: shared.month }), [shared]);
  const [status, setStatus] = useState<SharedStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [season, setSeason] = useState<SeasonWeek[] | null>(null);

  useEffect(() => {
    shared
      .status()
      .then((s) => {
        if (s.profile) applyProfile(s.profile);
        setStatus(s);
      })
      .catch((e) => setError((e as Error).message));
    shared.season().then(setSeason).catch(() => setSeason(null));
  }, [shared]);

  const title = 'Training plan';
  useEffect(() => {
    if (status) document.title = `${title} · ${RACE_NAME} ${status.raceDate.slice(0, 4)}`;
  }, [status]);

  return (
    <div className="page">
      <header className="header">
        <div className="brand">
          <img src="/icon.svg" alt="" />
          <div>
            <h1>{title}</h1>
            <p className="sub">
              {status ? (
                <>
                  {RACE_NAME} · {formatShortDate(status.raceDate)}, {status.raceDate.slice(0, 4)}
                </>
              ) : error ? '' : 'Loading…'}
            </p>
          </div>
        </div>
        <span className="pill muted-pill">Read-only</span>
      </header>
      {error && <div className="card"><p>{error}</p></div>}
      {status && season?.length ? <SeasonGlance rows={season} currentWeek={status.currentWeek?.week ?? 0} raceDate={status.raceDate} daysToRace={status.daysToRace} showDone={status.showDone} weekHash={(n) => `#week-${n}`} /> : null}
      {status && <CalendarView status={status} source={source} readOnly outline={!status.showDone} hashPrefix="#" />}
    </div>
  );
}
