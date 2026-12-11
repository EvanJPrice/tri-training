import { useState, type FormEvent, type ReactElement } from 'react';
import { formatShortDate, todayLocal } from '../shared/dates.ts';
import {
  blockWeeks,
  DISTANCES,
  EXPERIENCE,
  GOALS,
  nextMonday,
  profileProblem,
  suggestedHours,
  weeksToRace,
  type About,
  type Distance,
  type Profile,
} from '../shared/profile.ts';
import { api, type ProfileSetup } from './api.ts';

const INTERVALS_KEY_URL = 'https://intervals.icu/settings';
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** The form while it's being filled in: the answers may be half given. */
type Draft = Omit<ProfileSetup, 'about'> & { about: Partial<About> };
const toSetup = ({ about, ...v }: Draft): ProfileSetup =>
  about.experience && about.goal ? { ...v, about: { experience: about.experience, goal: about.goal, ...(about.goal === 'time' ? { targetTime: about.targetTime ?? '' } : {}) } } : v;
const suggest = (d: Distance, a: Partial<About>) => suggestedHours(d, { experience: a.experience ?? 'short', goal: a.goal ?? 'finish' });
/** A change to the distance or the answers: the hours follow the suggestion until you change them. */
const follow = (v: Draft, next: Draft): Draft => {
  const was = suggest(v.race.distance, v.about);
  return v.hours.start === was.start && v.hours.peak === was.peak ? { ...next, hours: suggest(next.race.distance, next.about) } : next;
};

/** One-tap answers. */
function Choices<T extends string>({ label, options, value, pick }: { label: string; options: Record<T, string>; value?: T; pick: (t: T) => void }) {
  return (
    <div className={Object.keys(options).length > 2 ? "wide choices stack" : "wide choices"} role="radiogroup" aria-label={label}>
      {(Object.keys(options) as T[]).map((k) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} className={value === k ? 'on' : ''} onClick={() => pick(k)}>
          {options[k]}
        </button>
      ))}
    </div>
  );
}

type Fields = { v: Draft; set: (v: Draft) => void };

function RaceFields({ v, set }: Fields) {
  const race = (patch: Partial<ProfileSetup['race']>) => set({ ...v, race: { ...v.race, ...patch } });
  return (
    <>
      <Choices label="Distance" options={{ full: DISTANCES.full.label, half: DISTANCES.half.label }} value={v.race.distance} pick={(d) => set(follow(v, { ...v, race: { ...v.race, distance: d } }))} />
      <label className="wide">Race<input value={v.race.name} onChange={(e) => race({ name: e.target.value })} placeholder="IRONMAN Arizona" maxLength={60} required /></label>
      <label>Where<input value={v.race.place ?? ''} onChange={(e) => race({ place: e.target.value })} placeholder="Tempe, Arizona" maxLength={60} /></label>
      <label>Race day<input type="date" value={v.race.date} onChange={(e) => race({ date: e.target.value })} required /></label>
    </>
  );
}

const ExperienceField = ({ v, set }: Fields) => (
  <Choices label="Longest triathlon so far" options={EXPERIENCE} value={v.about.experience} pick={(experience) => set(follow(v, { ...v, about: { ...v.about, experience } }))} />
);

function GoalField({ v, set }: Fields) {
  return (
    <>
      <Choices label="Goal" options={GOALS} value={v.about.goal} pick={(goal) => set(follow(v, { ...v, about: { ...v.about, goal } }))} />
      {v.about.goal === 'time' && (
        <label className="wide">
          Finish time (h:mm)
          <input value={v.about.targetTime ?? ''} onChange={(e) => set({ ...v, about: { ...v.about, targetTime: e.target.value } })} placeholder={v.race.distance === 'full' ? '12:30' : '5:45'} inputMode="numeric" pattern="\d{1,2}:[0-5]\d" required />
        </label>
      )}
    </>
  );
}

function WeekFields({ v, set }: Fields) {
  const hours = (k: 'start' | 'peak', n: number) => set({ ...v, hours: { ...v.hours, [k]: n } });
  return (
    <>
      <label>Hours a week now<input type="number" inputMode="decimal" min={1} max={30} step={0.5} value={v.hours.start} onChange={(e) => hours('start', Number(e.target.value))} required /></label>
      <label>At the peak<input type="number" inputMode="decimal" min={3} max={30} step={0.5} value={v.hours.peak} onChange={(e) => hours('peak', Number(e.target.value))} required /></label>
      <label>Plan starts (Monday)<input type="date" value={v.start} onChange={(e) => set({ ...v, start: e.target.value && nextMonday(e.target.value) })} required /></label>
      <label>Your name<input value={v.name ?? ''} onChange={(e) => set({ ...v, name: e.target.value })} autoComplete="given-name" maxLength={40} /></label>
    </>
  );
}

const planWeeks = (v: Pick<ProfileSetup, 'race' | 'start'>) => (v.race.date && v.start ? weeksToRace(v.start, v.race.date) : 0);

/** The setup questions, one screen each. The last one takes the intervals.icu key and builds the plan. */
const STEPS: Array<{ title: string; Body: (f: Fields) => ReactElement; done?: (v: Draft) => boolean }> = [
  { title: 'What are you training for?', Body: RaceFields },
  { title: 'Your longest triathlon so far?', Body: ExperienceField, done: (v) => !!v.about.experience },
  { title: 'What’s the goal?', Body: GoalField, done: (v) => !!v.about.goal },
  { title: 'Your week', Body: WeekFields },
];

/** First open of a new copy: the questions, then the intervals.icu key. Builds the plan. */
export function Setup({ onDone }: { onDone: () => void }) {
  const today = todayLocal(new Date(), browserZone());
  const [v, setV] = useState<Draft>({ race: { name: '', place: '', date: '', distance: 'full' }, start: nextMonday(today), hours: suggest('full', {}), timeZone: browserZone(), about: {} });
  const [step, setStep] = useState(0);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = planWeeks(v);
  const last = step === STEPS.length;
  const page = STEPS[step];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const setup = toSetup(v);
    if (!last) {
      const problem = step === 0 ? profileProblem({ ...setup, hours: { start: 1, peak: 3 } } as Profile) : step === 3 ? profileProblem(setup as Profile) : null;
      if (problem && !(step === 0 && /hours/i.test(problem))) return setError(problem);
      setError(null);
      return setStep(step + 1);
    }
    const problem = profileProblem(setup as Profile);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      await api.saveConnections({ intervalsApiKey: key.trim() });
      await api.saveProfile(setup);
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
        <div className="steps" aria-hidden="true">
          {[...STEPS, null].map((_, i) => <span key={i} className={i === step ? 'on' : i < step ? 'done' : ''} />)}
        </div>
        <h1>{page?.title ?? 'Connect Garmin'}</h1>
        {page ? (
          <div className="setup-grid">
            <page.Body v={v} set={setV} />
          </div>
        ) : (
          <label>
            <span className="label-row">intervals.icu API key<a href={INTERVALS_KEY_URL} target="_blank" rel="noreferrer">Find it</a></span>
            <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} required autoFocus />
          </label>
        )}
        <div className="setup-nav">
          {step > 0 && <button type="button" className="secondary" onClick={() => { setError(null); setStep(step - 1); }} disabled={busy}>Back</button>}
          <button type="submit" disabled={busy || (page?.done ? !page.done(v) : false)}>
            {!last ? 'Next' : busy ? 'Building your plan…' : n > 0 ? `Build my ${n}-week plan` : 'Build my plan'}
          </button>
        </div>
        {error && <p className="error small">{error}</p>}
      </form>
    </div>
  );
}

const draftOf = (p: Profile): Draft => ({ name: p.name, race: { ...p.race }, start: p.start, hours: { ...p.hours }, timeZone: p.timeZone, about: { ...p.about } });

/** Settings → Plan: the race the plan is for. A new race (or new dates or hours) builds a new plan. */
export function RaceCard({ profile }: { profile: Profile }) {
  const [v, setV] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const r = profile.race;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!v) return;
    const setup = toSetup(v);
    const problem = profileProblem(setup as Profile);
    if (problem) return setMsg(problem);
    const newPlan =
      v.race.date !== r.date ||
      v.race.distance !== r.distance ||
      v.start !== profile.start ||
      v.hours.start !== profile.hours.start ||
      v.hours.peak !== profile.hours.peak ||
      (!profile.weeks && blockWeeks(setup.about) !== blockWeeks(profile.about));
    if (newPlan && !window.confirm(`Build a new ${planWeeks(v)}-week plan? Upcoming workouts on intervals.icu are replaced; past ones stay.`)) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.saveProfile(setup);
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
        {!v && <button className="secondary" onClick={() => setV(draftOf(profile))}>Change</button>}
      </div>
      {v ? (
        <form onSubmit={save}>
          <div className="setup-grid">
            <RaceFields v={v} set={setV} />
            <span className="wide field-label">Longest triathlon so far</span>
            <ExperienceField v={v} set={setV} />
            <span className="wide field-label">Goal</span>
            <GoalField v={v} set={setV} />
            <WeekFields v={v} set={setV} />
          </div>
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
