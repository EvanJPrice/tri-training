import { useCallback, useEffect, useRef, useState } from 'react';
import { PROFILE, RACE_DATE, RACE_NAME, TOTAL_WEEKS } from '../shared/plan.ts';
import { formatShortDate } from '../shared/dates.ts';
import { api, type Athlete, type Dashboard, type Status } from './api.ts';
import { CalendarFeedCard } from './components/CalendarFeedCard.tsx';
import { WorkHoursCard } from './components/WorkHoursCard.tsx';
import { TripsCard } from './components/TripsCard.tsx';
import { EditsCard } from './components/EditsCard.tsx';
import { HevyReminder } from './components/Lifts.tsx';
import { PasskeysCard } from './components/PasskeysCard.tsx';
import { CalendarView } from './components/CalendarView.tsx';
import { ShareCard } from './components/ShareCard.tsx';
import { InviteCard } from './components/InviteCard.tsx';
import { HevyCard } from './components/HevyCard.tsx';
import { KeysCard } from './components/KeysCard.tsx';
import { RaceCard } from './Setup.tsx';
import { forgetLifts, HevyDropZone } from './components/Lifts.tsx';
import { useNarrow } from './media.ts';
import { FormulasView } from './components/FormulasView.tsx';
import { hasHrv, HealthMetrics, ReadinessChecks, TimeInZones } from './components/Insights.tsx';
import { KpiStrip } from './components/KpiStrip.tsx';
import { PmcChart } from './components/PmcChart.tsx';
import { SeasonView } from './components/SeasonView.tsx';
import { SyncPill, SyncView, useSyncStatus } from './components/SyncView.tsx';
import { TodayCard, WeekCard } from './components/TodayCard.tsx';
import { FoodGlance, FoodView } from './components/FoodView.tsx';
import { UTENSILS } from './components/icons.tsx';
import { ZonesTestsView } from './components/ZonesTestsView.tsx';
import { StrengthView } from './components/StrengthView.tsx';
import { GlossaryView } from './components/GlossaryView.tsx';
import { usePullToRefresh } from './pull.ts';
import { AppearanceCard } from './components/AppearanceCard.tsx';

// The tabs along the top (on phones, a bar along the bottom). The gear at the top right opens Settings: a list of
// pages, each with a header back to it.
const MAIN = ['Home', 'Calendar', 'Food', 'Season', 'Strength'] as const;
const SETTINGS = [['Zones & tests', 'Plan', 'Connections', 'Appearance & passkeys'], ['Glossary', 'Formulas']] as const;
const TABS = [...MAIN, 'Settings', ...SETTINGS[0], ...SETTINGS[1]] as const;
type Tab = (typeof TABS)[number];
const slug = (t: Tab) => t.toLowerCase().replace(/[^a-z]+/g, '-');
const inSettings = (t: Tab) => t === 'Settings' || SETTINGS.some((g) => (g as readonly Tab[]).includes(t));
const GEAR = 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z';
const ICON: Record<Tab, string> = {
  Home: 'M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5',
  Calendar: 'M4 6.5h16V20H4zM4 10.5h16M8 3.5v4M16 3.5v4',
  Food: UTENSILS,
  Season: 'M4 20V13M9.3 20V9M14.6 20v-5M20 20V5',
  Strength: 'M6.5 6.5v11M17.5 6.5v11M3.5 9.5v5M20.5 9.5v5M6.5 12h11',
  'Zones & tests': 'M12 21a8 8 0 1 0-8-8M12 13l4.5-4.5M4 13h2M12 5v2',
  Glossary: 'M2 5h6a4 4 0 0 1 4 4v11a3 3 0 0 0-3-3H2zM22 5h-6a4 4 0 0 0-4 4v11a3 3 0 0 1 3-3h7z',
  Settings: GEAR,
  Plan: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  Connections: 'M20 12a8 8 0 1 1-2.34-5.66M20 4v4.5h-4.5',
  'Appearance & passkeys': 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 3v18M12 8l4.5-4M12 13.5l7.5-7M12 19l8-7.5',
  Formulas: 'M18 5H6l6 7-6 7h12',
};
// #glossary:form opens the Glossary at a term; #dashboard is Home's old name.
const tabFromHash = (): Tab => {
  const h = window.location.hash.split(':')[0];
  return TABS.find((t) => h === `#${slug(t)}`) ?? 'Home';
};

export function App() {
  const [tab, setTabState] = useState<Tab>(tabFromHash);
  const setTab = (t: Tab) => {
    window.history.replaceState(null, '', `#${slug(t)}`);
    setTabState(t);
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    const onHash = () => setTabState(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const [status, setStatus] = useState<Status | null>(null);
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [athlete, setAthlete] = useState<Athlete | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [insightsOpen, setInsightsOpen] = useState(() => localStorage.getItem('insights') === 'open');
  const insightsRef = useRef<HTMLDetailsElement>(null);
  const sync = useSyncStatus();
  // Settings on a phone is a list, then a page; on a computer the list is a sidebar beside the page, opening on the first.
  const narrow = useNarrow();
  const page = tab === 'Settings' ? (narrow ? null : SETTINGS[0][0]) : inSettings(tab) ? tab : null;

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
  const lastLoad = useRef(Date.now());
  const loadDash = useCallback(() => api.dashboard(365).then((x) => { setDash(x); setError(null); lastLoad.current = Date.now(); }).catch(fail), []);
  const loadAthlete = useCallback(async () => {
    await api.athlete().then(setAthlete).catch(fail);
    await loadDash();
  }, [loadDash]);

  useEffect(() => {
    api.status().then((s) => {
      setStatus(s);
      if (s.syncDue) api.syncNow().then(() => sync.reload()).catch(() => undefined);
    }).catch(fail);
    api.athlete().then(setAthlete).catch(fail);
    loadDash();
  }, [loadDash]);

  const openInsights = () => {
    setInsightsOpen(true);
    localStorage.setItem('insights', 'open');
    setTimeout(() => insightsRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
  };

  // Bumped whenever you edit a workout, so every view reloads.
  const [planRev, setPlanRev] = useState(0);
  const planChanged = useCallback(() => {
    setPlanRev((n) => n + 1);
    loadDash();
    sync.reload();
  }, [loadDash, sync]);

  // New Hevy workouts since last time, once per page load (the server checks at most every 10 minutes).
  const planChangedRef = useRef(planChanged);
  planChangedRef.current = planChanged;
  useEffect(() => {
    api.hevySync().then((r) => {
      if (r && !r.skipped && r.added + r.updated + r.removed > 0) {
        forgetLifts();
        planChangedRef.current();
      }
    }).catch(() => undefined);
  }, []);

  // Reload everything: pull down in the home-screen app, or come back to it after a while.
  const [refreshTick, setRefreshTick] = useState(0);
  const refresh = useCallback(async () => {
    setRefreshTick((n) => n + 1);
    await Promise.all([api.status().then(setStatus).catch(fail), api.athlete().then(setAthlete).catch(fail), loadDash(), sync.reload()]);
  }, [loadDash, sync]);
  const ptr = usePullToRefresh(refresh);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastLoad.current > 5 * 60_000) refreshRef.current();
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, []);

  // Set when the data on screen is the service worker's saved copy (no connection).
  const [offlineSince, setOfflineSince] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setOfflineSince((e as CustomEvent<string | null>).detail);
    window.addEventListener('data-source', on);
    return () => window.removeEventListener('data-source', on);
  }, []);

  const week = status?.currentWeek;
  const refreshKey = JSON.stringify(athlete?.thresholds ?? null) + planRev;

  return (
    <div className="page">
      {(ptr.pull > 0 || ptr.busy) && (
        <div className={`ptr${ptr.busy ? ' busy' : ''}${ptr.ready ? ' ready' : ''}`} style={{ transform: `translate(-50%, ${ptr.busy ? 56 : ptr.pull}px)` }} aria-live="polite">
          <svg viewBox="0 0 24 24" aria-hidden="true" style={{ transform: ptr.busy ? undefined : `rotate(${ptr.pull * 4}deg)` }}><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4.5h-4.5" /></svg>
          <span className="sr-only">{ptr.busy ? 'Refreshing' : ptr.ready ? 'Release to refresh' : 'Pull to refresh'}</span>
        </div>
      )}
      <header className="header">
        {PROFILE.logo ? (
          <>
            <img className="logo" src={PROFILE.logo} alt={RACE_NAME} />
            <h1 className="sr-only">{RACE_NAME} {RACE_DATE.slice(0, 4)}</h1>
          </>
        ) : (
          <h1 className="race-title">{RACE_NAME}</h1>
        )}
        <div className="header-sub">
          <p className="sub">
            {status ? (
              <>
                {week ? `Week ${week.week} of ${TOTAL_WEEKS} · ${week.phase}${week.kind === 'easy' ? ' (rest week)' : ''}` : `Plan starts ${formatShortDate(status.planStart)}`}
                {' · '}
                {status.daysToRace} days to race day
              </>
            ) : 'Loading…'}
          </p>
          <SyncPill status={sync.status} onClick={() => setTab('Connections')} />
        </div>
        <nav className="corner">
          <button className={inSettings(tab) ? 'active' : ''} onClick={() => setTab('Settings')} aria-label="Settings" aria-current={tab === 'Settings' ? 'page' : undefined} title="Settings">
            <svg className="tab-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={GEAR} /></svg>
          </button>
        </nav>
      </header>

      <nav className="tabs" role="tablist">
        {MAIN.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} aria-label={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            <svg className="tab-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICON[t]} /></svg>
            <span>{t}</span>
          </button>
        ))}
        <button className={`tab-settings${inSettings(tab) ? ' active' : ''}`} aria-selected={inSettings(tab)} onClick={() => setTab('Settings')}>
          <svg className="tab-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={GEAR} /></svg>
          <span>Settings</span>
        </button>
      </nav>

      {offlineSince != null && (
        <div className="notice offline">
          No connection · showing your data from {offlineSince ? new Date(offlineSince).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : 'earlier'}
        </div>
      )}
      {error && offlineSince == null && <div className="error">{error}</div>}

      {tab === 'Home' && (!dash || !status ? <div className="card hint">Loading…</div> : (
        <>
          <HevyReminder days={dash.week.days} today={dash.today} onGo={() => setTab('Strength')} />
          <KpiStrip d={dash} />
          <div className="grid two">
            <TodayCard d={dash} onOpenInsights={openInsights} onChanged={planChanged} />
            <WeekCard d={dash} onOpenCalendar={() => setTab('Calendar')} onChanged={planChanged} />
          </div>
          <FoodGlance today={dash.today} onOpen={() => setTab('Food')} />
          <section className="card">
            <h2>Fitness, fatigue & form</h2>
            <PmcChart d={dash} raceDate={status.raceDate} />
          </section>
          <details
            ref={insightsRef}
            className="card insights"
            open={insightsOpen}
            onToggle={(e) => {
              const open = (e.target as HTMLDetailsElement).open;
              setInsightsOpen(open);
              localStorage.setItem('insights', open ? 'open' : 'closed');
            }}
          >
            <summary><h2>More insights</h2></summary>
            <div className="grid two">
              <div>
                <h3>Readiness checks</h3>
                <ReadinessChecks d={dash} />
              </div>
              <div>
                <h3>Time in heart-rate zones · 28 days</h3>
                <TimeInZones d={dash} />
              </div>
            </div>
            <h3>Resting HR{hasHrv(dash) ? ', HRV' : ''} and sleep · 60 days</h3>
            <HealthMetrics d={dash} />
          </details>
        </>
      ))}
      {tab === 'Calendar' && status && <CalendarView status={status} refreshKey={JSON.stringify(athlete?.thresholds ?? null) + refreshTick} onChanged={planChanged} hashPrefix="#calendar:" />}
      {tab === 'Food' && (dash ? <FoodView today={dash.today} /> : <div className="card hint">Loading…</div>)}
      {tab === 'Season' && <SeasonView currentWeek={week?.week ?? 0} raceDate={status?.raceDate ?? RACE_DATE} refreshKey={refreshKey + ':' + refreshTick} />}
      {tab === 'Strength' && <StrengthView refreshKey={refreshKey + ':' + refreshTick} onChanged={planChanged} />}
      {inSettings(tab) && (
        <div className={`settings${page ? ' has-page' : ''}`}>
          <nav className="settings-nav">
            <h2 className="page-title">Settings</h2>
            {SETTINGS.map((group, i) => (
              <ul key={i} className="card settings-list">
                {group.map((t) => (
                  <li key={t}>
                    <button className={page === t ? 'active' : ''} aria-current={page === t ? 'page' : undefined} onClick={() => setTab(t)}>
                      <svg className="tab-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICON[t]} /></svg>
                      <span>{t}</span>
                      <span className="chev" aria-hidden="true">›</span>
                    </button>
                  </li>
                ))}
              </ul>
            ))}
          </nav>
          {page && (
            <div className="settings-page">
              <div className="page-head">
                <button className="back" onClick={() => setTab('Settings')} aria-label="Back to Settings" title="Settings">‹</button>
                <h2 className="page-title">{page}</h2>
              </div>
              {page === 'Zones & tests' && <ZonesTestsView athlete={athlete} onChange={loadAthlete} />}
              {page === 'Plan' && (
                <>
                  <RaceCard profile={PROFILE} />
                  <WorkHoursCard athlete={athlete} onChange={loadAthlete} />
                  <TripsCard athlete={athlete} onChange={loadAthlete} />
                  <EditsCard refreshKey={refreshKey} onChanged={planChanged} />
                  <ShareCard />
                  <InviteCard />
                </>
              )}
              {page === 'Connections' && (
                <>
                  <SyncView status={sync.status} reload={sync.reload} currentWeek={week?.week ?? 1} onSynced={loadDash} />
                  <KeysCard onChanged={refresh} />
                  <HevyCard onSynced={planChanged} />
                  <CalendarFeedCard />
                </>
              )}
              {page === 'Appearance & passkeys' && (
                <>
                  <AppearanceCard />
                  <PasskeysCard />
                </>
              )}
              {page === 'Glossary' && <GlossaryView d={dash} />}
              {page === 'Formulas' && <FormulasView />}
            </div>
          )}
        </div>
      )}

      <HevyDropZone onImported={planChanged} />
    </div>
  );
}
