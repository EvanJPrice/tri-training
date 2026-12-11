import { useEffect, useState } from 'react';
import { EDIT_FROM, RACE_DATE } from '../../shared/plan.ts';
import { TRIP_KINDS, tripClashes, tripDates, validateTrip } from '../../shared/trips.ts';
import type { Trip } from '../../shared/types.ts';
import { api, type Athlete } from '../api.ts';

const EMPTY = { name: '', from: '', to: '', kind: 'away' as Trip['kind'] };

/** Trips and weddings: days the plan drops (or keeps to runs), on your watch and calendar as much as here. */
export function TripsCard({ athlete, onChange }: { athlete: Athlete | null; onChange: () => Promise<unknown> }) {
  const [trips, setTrips] = useState<Trip[]>(athlete?.settings.trips ?? []);
  const [draft, setDraft] = useState(EMPTY);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (athlete) setTrips(athlete.settings.trips ?? []);
  }, [athlete]);

  const save = async (next: Trip[], done: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.updateSettings({ trips: next });
      setTrips(r.trips ?? next);
      setMsg(r.sync ? `${done} ${r.sync}` : done);
      await onChange();
      return true;
    } catch (e) {
      setMsg((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    const t = { ...draft, name: draft.name.trim(), to: draft.to || draft.from };
    const problem = validateTrip(t);
    if (problem) {
      setMsg(problem);
      return;
    }
    if (await save([...trips, { ...t, id: `trip-${Date.now()}` }], `${t.name} added.`)) setDraft(EMPTY);
  };
  const remove = (id: string) => save(trips.filter((t) => t.id !== id), 'Trip removed.');

  const problems = draft.from ? tripClashes({ from: draft.from, to: draft.to || draft.from }) : [];

  return (
    <section className="card">
      <h2>Trips and time away</h2>
      {trips.length > 0 && (
        <ul className="trips-list">
          {trips.map((t) => {
            const clashes = tripClashes(t);
            return (
              <li key={t.id} className="trip-row">
                <span className={`trip-kind ${t.kind}`}>{TRIP_KINDS[t.kind].label}</span>
                <span className="grow"><b>{t.name}</b> <span className="muted">· {tripDates(t)}</span>
                  {clashes.length > 0 && <span className="trip-warn"><br />Falls on {clashes.join(' and ')}.</span>}
                </span>
                <button className="secondary" disabled={busy} onClick={() => remove(t.id)}>Remove</button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="hours-grid">
        <label>Trip<input type="text" placeholder="Canoe trip" maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
        <label>First day<input type="date" min={EDIT_FROM} max={RACE_DATE} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value, to: draft.to && draft.to < e.target.value ? e.target.value : draft.to })} /></label>
        <label>Last day<input type="date" min={draft.from || EDIT_FROM} max={RACE_DATE} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></label>
        <label>Training
          <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as Trip['kind'] })}>
            {(Object.keys(TRIP_KINDS) as Trip['kind'][]).map((k) => <option key={k} value={k}>{TRIP_KINDS[k].label}</option>)}
          </select>
        </label>
      </div>
      {problems.length > 0 && <p className="hint trip-warn">Falls on {problems.join(' and ')}.</p>}
      <button disabled={busy || !draft.name.trim() || !draft.from} onClick={add}>Add trip</button>
      {msg && <p className="hint">{msg}</p>}
    </section>
  );
}
