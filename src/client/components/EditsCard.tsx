import { useEffect, useState } from 'react';
import { formatShortDate, weekdayIndex, weekdayName } from '../../shared/dates.ts';
import type { PlannedSession, RemovedRecording, SessionEdit } from '../../shared/types.ts';
import { api } from '../api.ts';
import { changeSummary } from './Workout.tsx';
import { fmtDuration } from './format.ts';

/** Every workout you've changed, with where the change came from and a one-click undo. */
export function EditsCard({ refreshKey, onChanged }: { refreshKey: string; onChanged: () => void }) {
  const [list, setList] = useState<Array<{ session: PlannedSession; edit: SessionEdit }> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [removed, setRemoved] = useState<RemovedRecording[]>([]);
  const load = () =>
    Promise.all([api.edits().then(setList), api.removedRecordings().then(setRemoved)]).catch((e) => setMsg((e as Error).message));
  useEffect(() => {
    load();
  }, [refreshKey]);

  const reset = async (uid: string) => {
    try {
      const r = await api.resetSession(uid);
      setMsg(r?.sync ?? 'Back to the plan.');
      await load();
      onChanged();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const restore = async (id: string) => {
    try {
      await api.removeRecording(id, false);
      setMsg('Recording restored.');
      await load();
      onChanged();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <section className="card">
      <h2>Your changes to the plan</h2>
      {list && list.length === 0 && removed.length === 0 && <p className="hint">No changes yet.</p>}
      {list && list.length > 0 && (
        <ul className="edits">
          {list.map(({ session: s, edit }) => (
            <li key={s.uid}>
              <span className="date">{weekdayName(weekdayIndex(s.date)).slice(0, 3)} {formatShortDate(s.date)}</span>
              <span className="name">{s.name}</span>
              <span className="value">
                {s.skipped ? 'Removed' : changeSummary(s).join(' · ')}
                {edit.source === 'intervals' ? ' · icu' : ''}
                {edit.pending ? ' · pending' : ''}
              </span>
              <button className="link" onClick={() => reset(s.uid)}>Undo</button>
            </li>
          ))}
        </ul>
      )}
      {removed.length > 0 && (
        <>
          <h3>Recordings you removed</h3>
          <ul className="edits">
            {removed.map((r) => (
              <li key={r.id}>
                <span className="date">{weekdayName(weekdayIndex(r.date)).slice(0, 3)} {formatShortDate(r.date)}</span>
                <span className="name">{r.name || r.type}</span>
                <span className="value">{[r.type, r.moving_time ? fmtDuration(r.moving_time) : ''].filter(Boolean).join(' · ')}</span>
                <button className="link" onClick={() => restore(r.id)}>Restore</button>
              </li>
            ))}
          </ul>
        </>
      )}
      {msg && <p className="hint">{msg}</p>}
    </section>
  );
}
