import { useCallback, useEffect, useState, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import { addDays, formatShortDate } from '../../shared/dates.ts';
import { itemGroups, MEAL_KEEP_MAX_PX, MEAL_KEEP_QUALITY, MEAL_NOTE_MAX, MEAL_PHOTO_MAX_PX, scaleItem, searchMeals, totals, type FoodItem, type LibraryMeal, type Meal, type MealDraft } from '../../shared/food.ts';
import { PRESETS } from '../../shared/foodPresets.ts';
import { api, type FoodDay } from '../api.ts';
import { preparePhoto, type ReportFile } from '../upload.ts';
import { droppedPhoto, FILES_ONLY, FoodCamera, pickPhoto } from './FoodCamera.tsx';
import { Drawer } from './Drawer.tsx';
import { CAMERA, CHECK, CLOSE, GALLERY, Icon, PENCIL, SEARCH, TRASH, UTENSILS } from './icons.tsx';

const n = (x: number) => Math.round(x).toLocaleString('en-US');
const nowTime = () => new Date().toTimeString().slice(0, 5);
const perKg = (g: number, kg: number | null) => (kg ? Math.round((g / kg) * 10) / 10 : null);
const dayName = (date: string, today: string) => (date === today ? 'Today' : date === addDays(today, -1) ? 'Yesterday' : formatShortDate(date));

/** What's open in the meal sheet: a photo being read, a fresh reading, or a saved meal to change. */
interface Open {
  /** The reading; absent while the photo is still being read. */
  draft?: MealDraft;
  editing?: Meal;
  /** The photo just taken, as an object URL. */
  preview?: string;
  /** The copy sent to be read, kept to try again. */
  read?: ReportFile;
  /** The smaller copy kept with the meal. */
  keep?: ReportFile;
  error?: string;
}

/** The Food tab: the day against what you burned, snap or find what you ate, and the meals. */
export function FoodView({ today }: { today: string }) {
  const [date, setDate] = useState(today);
  const [day, setDay] = useState<FoodDay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [describing, setDescribing] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [camera, setCamera] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const [library, setLibrary] = useState<LibraryMeal[]>([]);
  const [finding, setFinding] = useState(false);
  const [added, setAdded] = useState<Meal | null>(null);
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState(false);

  const loadDay = useCallback(() => api.food(date).then((d) => { setDay(d); setError(null); }).catch((e: Error) => setError(e.message)), [date]);
  const loadLibrary = useCallback(() => api.mealLibrary().then(setLibrary).catch(() => {}), []);
  const load = useCallback(() => Promise.all([loadDay(), loadLibrary()]), [loadDay, loadLibrary]);
  useEffect(() => { loadDay(); }, [loadDay]);
  useEffect(() => { loadLibrary(); }, [loadLibrary]);
  useEffect(() => setDate(today), [today]);
  useEffect(() => setAdded(null), [date]);

  /** Change the sheet only if it's still showing this photo (it may have been closed, or another taken). */
  const update = (preview: string, patch: Partial<Open>) => setOpen((o) => (o?.preview === preview ? { ...o, ...patch } : o));
  const readPhoto = (preview: string, read: ReportFile) => {
    update(preview, { error: undefined });
    api.readMeal(read, '').then((draft) => update(preview, { draft })).catch((e: Error) => update(preview, { error: e.message }));
  };
  /** The shutter: show the photo straight away, then fill in what's on the plate when the reading comes back. */
  const shoot = async (file: File) => {
    setCamera(false);
    setFinding(false);
    const preview = URL.createObjectURL(file);
    setOpen({ preview });
    const [read, keep] = await Promise.all([preparePhoto(file, MEAL_PHOTO_MAX_PX), preparePhoto(file, MEAL_KEEP_MAX_PX, MEAL_KEEP_QUALITY)]);
    if (typeof read === 'string') return update(preview, { error: read });
    update(preview, { read, keep: typeof keep === 'string' ? undefined : keep });
    readPhoto(preview, read);
  };
  const close = () => {
    if (open?.preview) URL.revokeObjectURL(open.preview);
    setOpen(null);
  };
  const describe = async () => {
    if (!describing?.trim()) return;
    setReading(true);
    setError(null);
    try {
      setOpen({ draft: await api.readMeal(null, describing) });
      setDescribing(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReading(false);
    }
  };

  /** Pick a meal you've had before (or a common food): log it now, as is. Tap it in the list to change the amount. */
  const quickAdd = async (p: Pickable) => {
    setFinding(false);
    setAdding(true);
    setError(null);
    try {
      setAdded(await api.saveMeal({ date, time: nowTime(), name: p.name, items: p.items }));
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAdding(false);
    }
  };
  const undo = async () => {
    if (!added) return;
    setAdded(null);
    await api.deleteMeal(added.date, added.id).catch((e: Error) => setError(e.message));
    load();
  };

  const t = day?.totals;
  const burn = day?.burn;
  const kg = day?.weightKg ?? null;

  // On a computer, a photo dropped anywhere on the page is read like one picked.
  const drop = FILES_ONLY && day?.readsMeals ? {
    onDragOver: (e: DragEvent) => { e.preventDefault(); setDragging(true); },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const file = droppedPhoto(e);
      if (file) shoot(file);
    },
  } : {};

  return (
    <div className={`food-page${dragging ? ' dropping' : ''}`} {...drop}>
      <section className="card food-today">
        <div className="food-nav">
          <button className="ws-btn" onClick={() => setDate(addDays(date, -1))} aria-label="Day before">‹</button>
          <span>{dayName(date, today)}</span>
          <button className="ws-btn" onClick={() => setDate(addDays(date, 1))} disabled={date >= today} aria-label="Day after">›</button>
        </div>
        {!day ? (
          <p className="hint">{error ?? 'Loading…'}</p>
        ) : (
          <>
            <div className="food-hero">
              <KcalRing eaten={t!.kcal} burned={burn?.total ?? null} />
              <ul className="food-bars">
                <MacroBar name="Protein" g={t!.protein} kg={kg} aim={day.targets.protein} />
                <MacroBar name="Carbs" g={t!.carbs} kg={kg} aim={day.targets.carbs} why={day.hours > 0 ? `for ${day.hours} h of training${day.hoursPlanned ? ' planned' : ''}` : 'for a day without swim, bike or run'} />
                <MacroBar name="Fat" g={t!.fat} kg={kg} />
              </ul>
            </div>
            {burn && (
              <details className="food-burn">
                <summary>Burn</summary>
                <ul>
                  <li>Resting {n(burn.resting)} kcal</li>
                  <li>Everyday movement {n(burn.everyday)} kcal</li>
                  {burn.workouts.map((w, i) => (
                    <li key={i}>{w.name}: {w.kcal == null ? '—' : `+${n(w.kcal)} kcal`}</li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </section>

      {day && (
        <>
          <div className="food-add">
            {describing != null ? (
              <div className="meal-pending card">
                <textarea
                  rows={3}
                  maxLength={MEAL_NOTE_MAX}
                  value={describing}
                  autoFocus
                  placeholder="What did you eat?"
                  aria-label="What did you eat?"
                  onChange={(e) => setDescribing(e.target.value)}
                />
                <div className="row">
                  <button onClick={describe} disabled={reading || !describing.trim()}>{reading ? 'Reading…' : 'Estimate'}</button>
                  <button className="secondary" onClick={() => setDescribing(null)} disabled={reading}>Cancel</button>
                </div>
              </div>
            ) : (
              <div className="food-tools">
                {day.readsMeals && (
                  <>
                    <button className="food-tool primary" onClick={() => { setFinding(false); if (FILES_ONLY) pickPhoto(shoot); else setCamera(true); }}><Icon d={FILES_ONLY ? GALLERY : CAMERA} />Photo</button>
                    <button className="food-tool" onClick={() => { setFinding(false); setDescribing(''); }}><Icon d={PENCIL} />Describe</button>
                  </>
                )}
                <button className={`food-tool${finding ? ' on' : ''}`} onClick={() => setFinding(!finding)} disabled={adding}><Icon d={SEARCH} />Search</button>
              </div>
            )}
            {finding && describing == null && <div className="card"><MealSearch library={library} onPick={quickAdd} onClose={() => setFinding(false)} /></div>}
            {added && (
              <p className="food-added">
                Added {added.name}. <button className="link inline" onClick={undo}>Undo</button>
              </p>
            )}
            {error && <p className="error small">{error}</p>}
          </div>

          <section className="card food-meals">
            {day.meals.length ? (
              <ul className="meals">
                {day.meals.map((m) => {
                  const mt = totals(m.items);
                  return (
                    <li key={m.id}>
                      <button className="meal-row" onClick={() => setOpen({ draft: { name: m.name, items: m.items, unsure: [], similar: [] }, editing: m })}>
                        <span className="meal-thumb">{m.photo ? <img src={api.mealPhotoUrl(m.photo)} alt="" loading="lazy" /> : <Icon d={UTENSILS} />}</span>
                        <span className="meal-name">{m.name}</span>
                        <b>{n(mt.kcal)}</b>
                        <span className="muted meal-macros">{m.time} · P {mt.protein} · C {mt.carbs} · F {mt.fat}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="food-empty muted"><Icon d={UTENSILS} />Nothing logged</p>
            )}
          </section>
        </>
      )}

      {camera && <FoodCamera onPhoto={shoot} onClose={() => setCamera(false)} />}
      {open && (
        <MealSheet
          open={open}
          date={open.editing?.date ?? date}
          title={dayName(open.editing?.date ?? date, today)}
          library={library}
          onClose={close}
          onRetry={() => open.preview && open.read && readPhoto(open.preview, open.read)}
          onDone={() => { close(); load(); }}
        />
      )}
    </div>
  );
}

/** Eaten against burned: the ring fills to the burn, and turns orange past it. */
function KcalRing({ eaten, burned }: { eaten: number; burned: number | null }) {
  const R = 52;
  const C = 2 * Math.PI * R;
  const f = burned ? Math.min(1, eaten / burned) : 0;
  const left = burned != null ? burned - eaten : null;
  return (
    <div className="kcal-ring">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r={R} className="kr-track" />
        {f > 0 && <circle cx="60" cy="60" r={R} className={`kr-fill${left! < 0 ? ' over' : ''}`} strokeDasharray={`${f * C} ${C}`} />}
      </svg>
      <div className="kr-mid">
        <b>{n(eaten)}</b>
        <span className="muted">{burned != null ? `of ${n(burned)}` : 'kcal'}</span>
      </div>
      {left != null && <p className={`kr-left${left < 0 ? ' over' : ''}`}>{left >= 0 ? `${n(left)} to go` : `${n(-left)} over`}</p>}
    </div>
  );
}

/** A macro against its aim (grams per kg of body weight, so in grams once your weight's known): the bar's shaded end is the aim. */
function MacroBar({ name, g, kg, aim, why }: { name: string; g: number; kg: number | null; aim?: [number, number]; why?: string }) {
  const range: [number, number] | null = aim && kg ? [Math.round(aim[0] * kg), Math.round(aim[1] * kg)] : null;
  const per = perKg(g, kg);
  return (
    <li title={aim ? `Aim ${aim[0]}–${aim[1]} g per kg of body weight${why ? `, ${why}` : ''}${per != null ? `; ${per} so far` : ''}` : undefined}>
      <span>{name}</span>
      <b>{n(g)} g</b>
      {range && <span className="muted">of {range[0]}–{range[1]}</span>}
      {range && (
        <div className={`mb-bar${g >= range[0] ? ' met' : ''}`} aria-hidden="true">
          <i className="mb-aim" style={{ left: `${(range[0] / range[1]) * 100}%` }} />
          <i className="mb-fill" style={{ width: `${Math.min(100, (g / range[1]) * 100)}%` }} />
        </div>
      )}
    </li>
  );
}

/** Home's line for the day's food: eaten against burned. A tap opens Food. */
export function FoodGlance({ today, onOpen }: { today: string; onOpen: () => void }) {
  const [day, setDay] = useState<FoodDay | null>(null);
  useEffect(() => { api.food(today).then(setDay).catch(() => {}); }, [today]);
  const t = day?.totals;
  const burned = day?.burn?.total ?? null;
  return (
    <button className="card food-glance" onClick={onOpen} aria-label="Food">
      <Icon d={UTENSILS} />
      <span className="fg-kcal">
        <b>{t ? n(t.kcal) : '–'}</b>
        <span className="muted">{burned != null ? ` / ${n(burned)} kcal` : ' kcal'}</span>
      </span>
      {t && burned != null && <span className="food-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (t.kcal / burned) * 100)}%` }} /></span>}
      {t && <span className="muted fg-macros">P {n(t.protein)} · C {n(t.carbs)} · F {n(t.fat)}</span>}
      <span className="fg-go" aria-hidden="true">›</span>
    </button>
  );
}

/** A meal you can pick: one of yours, or a common food. */
type Pickable = { name: string; items: FoodItem[] };

interface SearchProps {
  library: LibraryMeal[];
  onPick: (m: Pickable) => void;
  onClose: () => void;
  placeholder?: string;
  /** Shown first while nothing's typed: what the photo might be instead. */
  suggest?: Pickable[];
  /** Offer the typed words as the name. */
  onRename?: (name: string) => void;
  closeIcon?: string;
}

/** Search your meals (by name or what's in them), then common foods. Empty, it lists the suggestions, then your most logged. */
function MealSearch({ library, onPick, onClose, placeholder = 'Search meals', suggest = [], onRename, closeIcon = CLOSE }: SearchProps) {
  const [q, setQ] = useState('');
  const typed = q.trim();
  const first = typed ? [] : suggest;
  const shown = new Set(first.map((m) => m.name.toLowerCase()));
  const fresh = (m: Pickable) => !shown.has(m.name.toLowerCase());
  const mine: Pickable[] = searchMeals(q, library).filter(fresh).slice(0, typed ? 6 : Math.max(2, 5 - first.length));
  const yours = new Set(library.map((m) => m.name.toLowerCase()));
  const common: Pickable[] = searchMeals(q, PRESETS).filter((p) => fresh(p) && !yours.has(p.name.toLowerCase())).slice(0, typed ? 4 : Math.max(0, 8 - first.length - mine.length));
  const row = (key: string, m: Pickable) => (
    <li key={key}>
      <button onClick={() => onPick(m)}>
        <span className="mr-name">{m.name}</span>
        <b>{n(totals(m.items).kcal)}</b>
      </button>
    </li>
  );

  return (
    <div className="meal-search">
      <div className="row">
        <input type="search" value={q} placeholder={placeholder} autoFocus onChange={(e) => setQ(e.target.value)} aria-label="Search meals" />
        <button className="icon" onClick={onClose} aria-label={closeIcon === CHECK ? 'Done' : 'Close search'}><Icon d={closeIcon} /></button>
      </div>
      <ul className="meal-results">
        {onRename && typed && (
          <li><button onClick={() => onRename(typed)}><span className="mr-name">Call it “{typed}”</span></button></li>
        )}
        {first.map((m) => row(`s:${m.name}`, m))}
        {first.length > 0 && mine.length > 0 && <li className="mr-head">Yours</li>}
        {mine.map((m) => row(`m:${m.name}`, m))}
        {common.length > 0 && <li className="mr-head">Common</li>}
        {common.map((m) => row(`p:${m.name}`, m))}
        {!onRename && typed && !mine.length && !common.length && <li className="mr-head">No match</li>}
      </ul>
    </div>
  );
}

/** The photo small, beside the name; a tap shows it full screen to check the breakdown against. Without one, a camera to add it. */
function MealThumb({ src, onAdd }: { src: string | null; onAdd?: () => void }) {
  const [big, setBig] = useState(false);
  useEffect(() => {
    if (!big) return;
    // Ahead of the drawer's own Esc, so Esc closes only the photo.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      setBig(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [big]);
  if (!src) return onAdd ? <button className="meal-thumb meal-thumb-add" onClick={onAdd} aria-label="Add a photo"><Icon d={FILES_ONLY ? GALLERY : CAMERA} /></button> : null;
  return (
    <>
      <button className="meal-thumb" onClick={() => setBig(true)} aria-label="Show the photo"><img src={src} alt="" /></button>
      {big && createPortal(
        <div className="photo-view" role="dialog" aria-modal="true" aria-label="Your meal" onClick={() => setBig(false)}>
          <img src={src} alt="Your meal" />
          <button className="camera-close" aria-label="Close photo"><Icon d={CLOSE} /></button>
        </div>,
        document.body,
      )}
    </>
  );
}

/** The meal: its photo and name (tap to change), and what's on the plate and in the glass. */
function MealSheet({ open, date, title, library, onClose, onRetry, onDone }: { open: Open; date: string; title: string; library: LibraryMeal[]; onClose: () => void; onRetry: () => void; onDone: () => void }) {
  const photo = open.preview ?? (open.editing?.photo ? api.mealPhotoUrl(open.editing.photo) : null);
  return (
    <Drawer title={title} onClose={onClose}>
      <div className="meal-sheet">
        {open.draft ? (
          <MealBody key={open.editing?.id ?? 'new'} open={open} draft={open.draft} photo={photo} date={date} library={library} onDone={onDone} />
        ) : (
          <>
            <div className="meal-head">
              <MealThumb src={photo} />
              {open.error ? <p className="error small">{open.error}</p> : <div className="meal-reading" aria-label="Reading the photo"><i /><i /></div>}
            </div>
            {open.error ? open.read && <div className="row card-actions"><button onClick={onRetry}>Try again</button></div> : <div className="meal-reading"><i /><i /><i /></div>}
          </>
        )}
      </div>
    </Drawer>
  );
}

/** One row of the breakdown: the food as read, and the grams you say it was (everything scales from the reading). */
interface Row {
  base: FoodItem;
  grams: string;
}
const PORTIONS: Array<[number, string]> = [[0.5, '½×'], [1, '1×'], [1.5, '1½×'], [2, '2×']];
const rowItem = (r: Row): FoodItem => scaleItem(r.base, Math.max(0, Number(r.grams) || 0));
const rowsOf = (items: FoodItem[]): Row[] => items.map((base) => ({ base, grams: String(base.grams) }));
const unit = (x: FoodItem) => (x.drink ? 'ml' : 'g');

function MealBody({ open, draft, photo, date, library, onDone }: { open: Open; draft: MealDraft; photo: string | null; date: string; library: LibraryMeal[]; onDone: () => void }) {
  const [name, setName] = useState(draft.name);
  const [camera, setCamera] = useState(false);
  /** A photo added to a meal that had none (one you described), to check it by later. */
  const [added, setAdded] = useState<{ url: string; keep: ReportFile } | null>(null);
  const [editing, setEditing] = useState(false);
  const [time, setTime] = useState(open.editing?.time ?? nowTime());
  const [rows, setRows] = useState<Row[]>(rowsOf(draft.items));
  const [unsure, setUnsure] = useState(draft.unsure);
  const [extra, setExtra] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const items = rows.map(rowItem);
  const sum = totals(items);
  const groups = itemGroups(items);
  const setRow = (i: number, r: Partial<Row>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...r } : x)));
  // What it might be instead, if the photo fooled it: the past meal it looks like, then others like it.
  const suggest: Pickable[] = [...(draft.match ? [draft.match] : []), ...draft.similar];

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  /** Swap the food for a meal you've had before (or a common food), as you logged it. The drinks stay unless it has its own. */
  const use = (m: Pickable) => {
    setName(m.name);
    setRows([...rowsOf(m.items), ...(m.items.some((x) => x.drink) ? [] : rows.filter((r) => r.base.drink))]);
    setUnsure([]);
    setEditing(false);
  };
  useEffect(() => () => { if (added) URL.revokeObjectURL(added.url); }, [added]);
  const addPhoto = async (file: File) => {
    setCamera(false);
    const keep = await preparePhoto(file, MEAL_KEEP_MAX_PX, MEAL_KEEP_QUALITY);
    if (typeof keep === 'string') return setError(keep);
    setAdded({ url: URL.createObjectURL(file), keep });
  };
  const rename = (to: string) => {
    setName(to.slice(0, 80));
    setEditing(false);
  };
  /** "1 tbsp olive oil": read the words and add what they describe. */
  const addExtra = () => run('add', async () => {
    const more = await api.readMeal(null, extra, false);
    setRows([...rows, ...rowsOf(more.items)]);
    setUnsure([...unsure, ...more.unsure]);
    setExtra('');
  });
  const save = () => run('save', async () => {
    const replace = open.editing ? { id: open.editing.id, date: open.editing.date } : undefined;
    await api.saveMeal({ date, time, name, items, photo: open.editing?.photo }, replace, open.keep ?? added?.keep);
    onDone();
  });
  const remove = () => run('delete', async () => {
    await api.deleteMeal(open.editing!.date, open.editing!.id);
    onDone();
  });

  return (
    <>
      {camera && createPortal(<FoodCamera onPhoto={addPhoto} onClose={() => setCamera(false)} />, document.body)}
      {editing ? (
        <MealSearch library={library} onPick={use} onClose={() => setEditing(false)} placeholder={name} suggest={suggest} onRename={rename} closeIcon={CHECK} />
      ) : (
        <div className="meal-head">
          <MealThumb src={photo ?? added?.url ?? null} onAdd={() => (FILES_ONLY ? pickPhoto(addPhoto) : setCamera(true))} />
          <button className="meal-label" onClick={() => setEditing(true)} aria-label={`${name}: change`}>{name}<Icon d={PENCIL} /></button>
          <input className="meal-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Time" />
        </div>
      )}

      <div className="meal-break">
        {groups.map((g) => (
          <ul key={g.drink ?? ''}>
            {g.drink && (
              <li className="mb-head">
                <span>{g.drink}</span>
                <span>{n(totals(g.at.map((i) => items[i]!)).kcal)}</span>
              </li>
            )}
            {g.at.map((i) => {
              const r = rows[i]!;
              const it = items[i]!;
              return editing ? (
                <li key={i} className="mb-edit">
                  <input value={r.base.name} onChange={(e) => setRow(i, { base: { ...r.base, name: e.target.value } })} aria-label="Food" />
                  <label className="mb-g"><input type="number" inputMode="decimal" min={0} value={r.grams} onChange={(e) => setRow(i, { grams: e.target.value })} aria-label={unit(it) === 'ml' ? 'Millilitres' : 'Grams'} />{unit(it)}</label>
                  <b>{n(it.kcal)}</b>
                  <button className="icon" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={`Remove ${r.base.name}`}><Icon d={CLOSE} /></button>
                </li>
              ) : (
                <li key={i}>
                  <span>{it.name}</span>
                  <span className="muted">{n(it.grams)} {unit(it)}</span>
                  <b>{n(it.kcal)}</b>
                </li>
              );
            })}
          </ul>
        ))}
      </div>

      {editing && (
        <div className="meal-tweak">
          <div className="row meal-add">
            <input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Add a food or drink" maxLength={MEAL_NOTE_MAX} onKeyDown={(e) => e.key === 'Enter' && extra.trim() && !busy && addExtra()} aria-label="Add a food or drink" />
            <button className="secondary" onClick={addExtra} disabled={!extra.trim() || !!busy}>{busy === 'add' ? 'Adding…' : 'Add'}</button>
          </div>
          <div className="segmented">
            {PORTIONS.map(([f, label]) => (
              <button key={f} className={rows.every((r) => Number(r.grams) === Math.round(r.base.grams * f)) ? 'on' : ''} onClick={() => setRows(rows.map((r) => ({ ...r, grams: String(Math.round(r.base.grams * f)) })))}>{label}</button>
            ))}
          </div>
          {unsure.length > 0 && (
            <details className="meal-unsure">
              <summary>{unsure.length === 1 ? '1 guess' : `${unsure.length} guesses`}</summary>
              <ul>{unsure.map((u, i) => <li key={i}>{u}</li>)}</ul>
            </details>
          )}
        </div>
      )}

      <p className="meal-total"><b className="food-big">{n(sum.kcal)}</b> kcal</p>
      <ul className="food-macros">
        <li><span>Protein</span><b>{n(sum.protein)} g</b></li>
        <li><span>Carbs</span><b>{n(sum.carbs)} g</b></li>
        <li><span>Fat</span><b>{n(sum.fat)} g</b></li>
      </ul>
      {error && <p className="error small">{error}</p>}
      <div className="row card-actions meal-actions">
        <button onClick={save} disabled={!!busy || !rows.length}>{busy === 'save' ? 'Saving…' : 'Save'}</button>
        {open.editing && <button className="secondary danger" onClick={remove} disabled={!!busy} aria-label="Delete"><Icon d={TRASH} /></button>}
      </div>
    </>
  );
}
