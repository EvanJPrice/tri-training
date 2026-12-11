import { useState, type FormEvent } from 'react';
import { formatShortDate, todayLocal } from '../shared/dates.ts';
import { DISTANCES, nextMonday, profileProblem, weeksToRace, type Distance, type Profile } from '../shared/profile.ts';
import { api, type ProfileSetup } from './api.ts';

const INTERVALS_KEY_URL = 'https://intervals.icu/settings';
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
/** A usual peak week for the distance, a starting point to change. */
const PEAK: Record<Distance, number> = { full: 15, half: 10 };

/** Race, start and hours: the setup screen and Settings → Plan → Race share it. */
function RaceFields({ v, set }: { v: ProfileSetup; set: (v: ProfileSetup) => void }) {
  const race = (patch: Partial<ProfileSetup['race']>) => set({ ...v, race: { ...v.race, ...patch } });
  const hours = (k: 'start' | 'peak', n: number) => set({ ...v, hours: { ...v.hours, [k]: n } });
  return (
    <div className="setup-grid">
      <label className="wide">Race<input value={v.race.name} onChange={(e) => race({ name: e.target.value })} placeholder="IRONMAN Arizona" maxLength={60} required /></label>
      <label>Where<input value={v.race.place ?? ''} onChange={(e) => race({ place: e.target.value })} placeholder="Tempe, Arizona" maxLength={60} /></label>
      <label>Race day<input type="date" value={v.race.date} onChange={(e) => race({ date: e.target.value })} required /></label>
      <div className="wide segmented" role="radiogroup" aria-label="Distance">
        {(Object.keys(DISTANCES) as Distance[]).map((d) => (
          <button
            key={d}
            type="button"
            role="radio"
            aria-checked={v.race.distance === d}
            className={v.race.distance === d ? 'on' : ''}
            // The peak follows the distance until you change it.
            onClick={() => set({ ...v, race: { ...v.race, distance: d }, hours: v.hours.peak === PEAK[v.race.distance] ? { ...v.hours, peak: PEAK[d] } : v.hours })}
          >
            {DISTANCES[d].label}
          </button>
        ))}
      </div>
      <label>Plan starts (Monday)<input type="date" value={v.start} onChange={(e) => set({ ...v, start: e.target.value && nextMonday(e.target.value) })} required /></label>
      <label>Your name<input value={v.name ?? ''} onChange={(e) => set({ ...v, name: e.target.value })} autoComplete="given-name" maxLength={40} /></label>
      <label>Hours a week now<input type="number" inputMode="decimal" min={1} max={30} step={0.5} value={v.hours.start} onChange={(e) => hours('start', Number(e.target.value))} required /></label>
      <label>At the peak<input type="number" inputMode="decimal" min={3} max={30} step={0.5} value={v.hours.peak} onChange={(e) => hours('peak', Number(e.target.value))} required /></label>
    </div>
  );
}

const planWeeks = (v: ProfileSetup) => (v.race.date && v.start ? weeksToRace(v.start, v.race.date) : 0);

/** First open of a new copy: the race, the hours and the intervals.icu key. Builds the plan. */
export function Setup({ onDone }: { onDone: () => void }) {
  const today = todayLocal(new Date(), browserZone());
  const [v, setV] = useState<ProfileSetup>({ race: { name: '', place: '', date: '', distance: 'full' }, start: nextMonday(today), hours: { start: 5, peak: PEAK.full }, timeZone: browserZone() });
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = planWeeks(v);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = profileProblem(v);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      await api.saveConnections({ intervalsApiKey: key.trim() });
      await api.saveProfile(v);
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <form className="card login-card setup-card" onSubmit={submit}>
        <h1>Your race</h1>
        <RaceFields v={v} set={setV} />
        <label>
          <span className="label-row">intervals.icu API key<a href={INTERVALS_KEY_URL} target="_blank" rel="noreferrer">Find it</a></span>
          <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} required />
        </label>
        <button type="submit" disabled={busy}>{busy ? 'Building your plan…' : n > 0 ? `Build my ${n}-week plan` : 'Build my plan'}</button>
        {error && <p className="error small">{error}</p>}
      </form>
    </div>
  );
}

const setupOf = (p: Profile): ProfileSetup => ({ name: p.name, race: { ...p.race }, start: p.start, hours: { ...p.hours }, timeZone: p.timeZone });

/** Settings → Plan: the race the plan is for. A new race (or new dates or hours) builds a new plan. */
export function RaceCard({ profile }: { profile: Profile }) {
  const [v, setV] = useState<ProfileSetup | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const r = profile.race;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!v) return;
    const problem = profileProblem(v);
    if (problem) return setMsg(problem);
    const newPlan = v.race.date !== r.date || v.race.distance !== r.distance || v.start !== profile.start || v.hours.start !== profile.hours.start || v.hours.peak !== profile.hours.peak;
    if (newPlan && !window.confirm(`Build a new ${planWeeks(v)}-week plan? Upcoming workouts on intervals.icu are replaced; past ones stay.`)) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.saveProfile(v);
      // The whole app is drawn from the plan: start over with the new one.
      window.location.reload();
    } catch (err) {
      setMsg((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <div className="row space">
        <h2>Race</h2>
        {!v && <button className="secondary" onClick={() => setV(setupOf(profile))}>Change</button>}
      </div>
      {v ? (
        <form onSubmit={save}>
          <RaceFields v={v} set={setV} />
          <div className="row">
            <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" className="link" onClick={() => { setV(null); setMsg(null); }}>Cancel</button>
          </div>
        </form>
      ) : (
        <p>
          {r.name} · {DISTANCES[r.distance].label} · {formatShortDate(r.date)}, {r.date.slice(0, 4)}
          <span className="muted"> · {profile.hours.start}–{profile.hours.peak} h a week</span>
        </p>
      )}
      {msg && <p className="error small">{msg}</p>}
    </section>
  );
}
