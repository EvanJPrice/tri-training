import { useEffect, useMemo, useState } from 'react';
import type { Dashboard } from '../api.ts';
import { ABBREVIATIONS, glossary, type Term } from '../glossary.ts';

/** Link to a glossary entry, e.g. <GlossaryLink id="form" />. Opens the Glossary tab at that term. */
export function GlossaryLink({ id, children }: { id: string; children?: React.ReactNode }) {
  return <a className="gloss-link" href={`#glossary:${id}`}>{children ?? 'What does this mean?'}</a>;
}

const anchorFromHash = () => (window.location.hash.startsWith('#glossary:') ? window.location.hash.slice('#glossary:'.length) : null);

function Entry({ t, d, active, all }: { t: Term; d: Dashboard | null; active: boolean; all: Term[] }) {
  const live = d && t.live ? t.live(d) : null;
  return (
    <div id={`g-${t.id}`} className={`gloss-entry${active ? ' active' : ''}`}>
      <dt>
        {t.term}
        {t.aka?.length ? <span className="gloss-aka"> · {t.aka.slice(0, 3).join(', ')}</span> : null}
      </dt>
      <dd>
        {t.abbr?.length ? (
          <p className="gloss-abbr">{t.abbr.map(([short, long]) => <span key={short}><b>{short}</b> stands for {long}.</span>)}</p>
        ) : null}
        <p className="gloss-short">{t.short}</p>
        {t.body && <p>{t.body}</p>}
        {live && <p className="gloss-live">{live}</p>}
        {t.see?.length ? (
          <p className="gloss-see">
            See also:{' '}
            {t.see.map((id, i) => {
              const s = all.find((x) => x.id === id);
              return s ? <span key={id}>{i > 0 ? ', ' : ''}<GlossaryLink id={id}>{s.term}</GlossaryLink></span> : null;
            })}
          </p>
        ) : null}
      </dd>
    </div>
  );
}

/** Every term the app uses, in plain language, searchable. */
export function GlossaryView({ d }: { d: Dashboard | null }) {
  const [q, setQ] = useState('');
  const [anchor, setAnchor] = useState<string | null>(anchorFromHash);

  useEffect(() => {
    const onHash = () => {
      const a = anchorFromHash();
      setAnchor(a);
      if (a) setQ('');
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    if (anchor) setTimeout(() => document.getElementById(`g-${anchor}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  }, [anchor]);

  const GLOSSARY = useMemo(glossary, []);
  const all = useMemo(() => GLOSSARY.flatMap((g) => g.terms), [GLOSSARY]);
  const query = q.trim().toLowerCase();
  const groups = useMemo(() => {
    if (!query) return GLOSSARY;
    const hit = (t: Term) => [t.term, t.short, t.body ?? '', ...(t.aka ?? []), ...(t.abbr ?? []).flat()].join(' ').toLowerCase().includes(query);
    return GLOSSARY.map((g) => ({ ...g, terms: g.terms.filter(hit) })).filter((g) => g.terms.length);
  }, [query, GLOSSARY]);
  const count = groups.reduce((a, g) => a + g.terms.length, 0);

  return (
    <section className="card glossary">
      <div className="row">
        <input type="search" placeholder="Search, e.g. form, CSS, brick…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the glossary" />
      </div>
      {!query && (
        <nav className="gloss-toc">
          {GLOSSARY.map((g) => (
            <a key={g.id} href={`#glossary:${g.terms[0]!.id}`}>{g.title}</a>
          ))}
          <a href="#glossary:abbreviations">Abbreviations A–Z</a>
        </nav>
      )}
      {query && <p className="hint">{count} {count === 1 ? 'match' : 'matches'}</p>}
      {groups.map((g) => (
        <div key={g.id} className="gloss-group">
          <h3>{g.title}</h3>
          {g.intro && !query && <p className="hint">{g.intro}</p>}
          <dl>
            {g.terms.map((t) => <Entry key={t.id} t={t} d={d} active={t.id === anchor} all={all} />)}
          </dl>
        </div>
      ))}
      {!query && (
        <div id="g-abbreviations" className={`gloss-group${anchor === 'abbreviations' ? ' active' : ''}`}>
          <h3>Abbreviations A–Z</h3>
          <ul className="abbr-list">
            {ABBREVIATIONS.map((a) => (
              <li key={a.short + a.id}><a href={`#glossary:${a.id}`}><b>{a.short}</b></a><span>{a.long}</span></li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
