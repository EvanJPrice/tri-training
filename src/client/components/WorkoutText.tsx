import { parseWorkout } from '../../shared/describe.ts';
import { termForStep } from '../glossary.ts';
import { GlossaryLink } from './GlossaryView.tsx';

/** A block title or step name, linked to its glossary entry when it has one. */
export function Named({ name }: { name: string }) {
  const id = termForStep(name);
  return id ? <GlossaryLink id={id}>{name}</GlossaryLink> : <>{name}</>;
}

/** A workout's text laid out: notes as paragraphs, each block as a list of steps with amount, target and repeats. */
export function WorkoutText({ text, compact = false }: { text: string; compact?: boolean }) {
  const sections = parseWorkout(text);
  return (
    <div className={`wtext${compact ? ' compact' : ''}`}>
      {sections.map((s, i) => {
        if (s.kind === 'text') return <p key={i} className="wt-note">{s.lines.map((l, j) => <span key={j}>{l}</span>)}</p>;
        if (s.kind === 'list')
          return (
            <ul key={i} className="wt-list">
              {s.items.map((it, j) => (
                <li key={j}>
                  {it.text}
                  {it.sub && <span className="hint">{it.sub}</span>}
                </li>
              ))}
            </ul>
          );
        return (
          <div key={i} className={`wt-block${s.reps ? ' repeat' : ''}`}>
            {(s.title || s.reps) && (
              <div className="wt-head">
                {s.title && <span className="wt-title"><Named name={s.title} /></span>}
                {s.reps && <span className="wt-reps">{s.reps}×</span>}
                {s.total && <span className="wt-total">{s.total}</span>}
              </div>
            )}
            <ul className="wt-steps">
              {s.steps.map((st, j) => (
                <li key={j} className={st.rest ? 'rest' : undefined}>
                  <span className="wt-amount">{st.amount ?? ''}</span>
                  <span className="wt-what">
                    {st.cue && <span className="wt-cue">{st.rest ? st.cue : <Named name={st.cue} />}</span>}
                    {(st.target || st.cadence) && <span className="wt-target">{[st.target, st.cadence].filter(Boolean).join(' · ')}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
