// Food: a photo of your plate (or a few words) is read by Claude into a list of foods with grams, calories and
// macros, which you check and adjust before saving; the photo is kept with the meal. Each day's total is set against what you burned: resting burn
// from your latest DEXA scan, everyday movement on top, and your workouts' calories from the watch.

/** One food on the plate, as eaten. */
export interface FoodItem {
  name: string;
  grams: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  /** For a part of a drink (the espresso in a flat white), the drink's name. */
  drink?: string;
}

export interface Meal {
  id: string;
  date: string;
  /** HH:MM, when you ate it. */
  time: string;
  name: string;
  items: FoodItem[];
  /** Id of the photo kept with it (GET /api/food/photo/:id). */
  photo?: string;
}

/** Something you can log or swap in: one of your meals, or a common food. */
export interface MealOption {
  name: string;
  items: FoodItem[];
}

/** A meal you've logged before, as you last logged it, for searching and for matching a new photo against. */
export interface LibraryMeal {
  name: string;
  items: FoodItem[];
  /** Times logged. */
  count: number;
  /** Date last logged. */
  last: string;
}

/** What the reader made of a photo or description, for you to check before saving. */
export interface MealDraft {
  name: string;
  items: FoodItem[];
  unsure: string[];
  /** A meal you've logged before that this is the same as (the draft takes its name). */
  match?: LibraryMeal;
  /** What it might be instead if the reading is wrong, the likeliest first: your meals or common foods. */
  similar: MealOption[];
}

export interface Totals {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

/** Photos are shrunk to this before upload: plenty to see a plate by, and about 1,000 tokens instead of 1,600 at 1200. */
export const MEAL_PHOTO_MAX_PX = 1000;
/** The copy kept with the meal is smaller: about 80 KB, so years of meals fit in the free Upstash tier. */
export const MEAL_KEEP_MAX_PX = 720;
export const MEAL_KEEP_QUALITY = 0.72;
export const MEAL_KEEP_MAX_BYTES = 600_000;
export const MEAL_NOTE_MAX = 300;

export const MEAL_SCHEMA = {
  type: 'object',
  properties: {
    isFood: { type: 'boolean', description: 'False if there is no food or drink to estimate.' },
    name: { type: 'string', description: 'A short name for the meal, 2 to 5 words, the way someone would say it, e.g. "Chicken stir-fry", "Oatmeal with banana", "Fry-up". Not a list of what is on the plate.' },
    items: {
      type: 'array',
      description: 'Each food or drink, as eaten, with your best estimate of the amount and its nutrition.',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'The food and how it was cooked, e.g. "White rice, cooked", "Olive oil (cooking)".' },
          grams: { type: 'number', description: 'Estimated weight as eaten, g (ml for drinks).' },
          kcal: { type: 'number' },
          protein: { type: 'number', description: 'g' },
          carbs: { type: 'number', description: 'g' },
          fat: { type: 'number', description: 'g' },
          drink: { type: 'string', description: 'For a part of a drink, the drink\'s name, the same on each of its parts, e.g. "Flat white" on "Espresso, double shot" and "Whole milk, steamed". Empty for food.' },
        },
        required: ['name', 'grams', 'kcal', 'protein', 'carbs', 'fat', 'drink'],
        additionalProperties: false,
      },
    },
    unsure: { type: 'array', items: { type: 'string' }, description: 'The assumptions that move the calories most, each as one short plain sentence, e.g. "Assumed about 1 tbsp of oil in the pan." At most 3. Empty if the meal was clear.' },
    sameAs: { type: 'integer', description: "The number of the athlete's past meal this is the same as; 0 if none is, or there's no list." },
    similar: { type: 'array', items: { type: 'integer' }, description: 'Up to 6 numbers from the lists (past meals or common foods) the athlete might pick instead if your reading is wrong, the likeliest first. Empty if there are no lists.' },
  },
  required: ['isFood', 'name', 'items', 'unsure', 'sameAs', 'similar'],
  additionalProperties: false,
};

export const MEAL_PROMPT = `An endurance athlete in IRONMAN training is logging what they ate. Estimate the calories and macros.

- Judge portions from what's in view: a dinner plate is about 26 cm across, a fork about 19 cm, a hand or a can gives scale too. Estimate what is on the plate, not a standard serving.
- List every food and drink in view separately, the drinks too (coffee, juice, a smoothie, beer; water at 0 kcal). Break each drink into its parts, each with the drink's name in drink: a flat white is espresso and steamed milk, a smoothie its fruit, yogurt and milk; a drink with one part (black coffee, beer, water) is one item. Add what you can't see but is almost certainly there as its own item: cooking oil or butter, dressings, sauces, the milk in a coffee. Keep it to the items that matter; fold garnishes into their dish.
- Use typical nutrition data (USDA values for plain foods, typical recipes for mixed dishes, the label or brand when you can read it).
- When the athlete's note says what something is or how much, trust it over the photo.
- Put the assumptions that move the total most in unsure, so they can correct the grams.
- If numbered lists follow (the athlete's past meals, then common foods, numbered as one list), set sameAs to the number of the past meal this is (the same dish with about the same foods; the amount can differ), or 0 if none is. In similar, give what they might pick instead if your reading is wrong: similar dishes, or the same kind of meal (other breakfasts for a breakfast). Estimate the items from what you see either way.`;

/** How many past meals (the most logged) the reader gets to match against. */
export const MATCH_MAX = 80;

/** What the reader can match a meal to: your most logged meals, then the common foods you haven't logged yourself. */
export interface MealOptions {
  mine: LibraryMeal[];
  common: MealOption[];
}
export function mealOptions(library: LibraryMeal[], common: MealOption[]): MealOptions {
  const yours = new Set(library.map((m) => m.name.toLowerCase()));
  return { mine: library.slice(0, MATCH_MAX), common: common.filter((c) => !yours.has(c.name.toLowerCase())) };
}

/** The options as numbered lists for the reader (1-based, numbered through both, for sameAs and similar). */
export function optionList({ mine, common }: MealOptions): string {
  const line = (m: MealOption, i: number) => `${i + 1}. ${m.name} (${totals(m.items).kcal} kcal: ${m.items.slice(0, 4).map((x) => x.name).join(', ')})`;
  const parts = [];
  if (mine.length) parts.push(`The athlete's past meals:\n${mine.map(line).join('\n')}`);
  if (common.length) parts.push(`Common foods:\n${common.map((m, i) => line(m, mine.length + i)).join('\n')}`);
  return parts.join('\n\n');
}

const num = (v: unknown, max: number, digits = 0): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > max) return undefined;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

/** A food as entered, or undefined if it isn't one. Grams can be 0 (a dash of something), calories can't be negative. */
function item(v: unknown): FoodItem | undefined {
  const x = (v ?? {}) as Record<string, unknown>;
  const name = text(x.name, 80);
  const grams = num(x.grams, 5000);
  const kcal = num(x.kcal, 10000);
  if (!name || grams == null || kcal == null) return undefined;
  const food: FoodItem = { name, grams, kcal, protein: num(x.protein, 1000, 1) ?? 0, carbs: num(x.carbs, 2000, 1) ?? 0, fat: num(x.fat, 1000, 1) ?? 0 };
  const drink = text(x.drink, 80);
  if (drink) food.drink = drink;
  return food;
}

/** A meal's items for showing: the food first, then each drink with its parts, as indexes into `items`. */
export function itemGroups(items: FoodItem[]): Array<{ drink?: string; at: number[] }> {
  const food: number[] = [];
  const drinks = new Map<string, number[]>();
  items.forEach((x, i) => (x.drink ? drinks.set(x.drink, [...(drinks.get(x.drink) ?? []), i]) : food.push(i)));
  return [...(food.length ? [{ at: food }] : []), ...[...drinks].map(([drink, at]) => ({ drink, at }))];
}

/** The reader's answer as a draft to check, or what to tell you when there was nothing to estimate. */
export function mealFromReading(reading: unknown, { mine, common }: MealOptions = { mine: [], common: [] }): MealDraft | string {
  const r = (reading ?? {}) as Record<string, unknown>;
  const items = (Array.isArray(r.items) ? r.items : []).map(item).filter((x): x is FoodItem => !!x);
  if (r.isFood === false || !items.length) return "Couldn't find any food in that. Try another photo, or describe what you ate.";
  const unsure = (Array.isArray(r.unsure) ? r.unsure : []).map((s) => text(s, 200)).filter((s): s is string => !!s).slice(0, 3);
  const all = [...mine, ...common];
  const at = (n: unknown, list: MealOption[]) => (typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= list.length ? list[n - 1] : undefined);
  const match = at(r.sameAs, mine) as LibraryMeal | undefined;
  const similar = [...new Set((Array.isArray(r.similar) ? r.similar : []).map((n) => at(n, all)).filter((m): m is MealOption => !!m && m !== match))].slice(0, 6);
  const draft: MealDraft = { name: match?.name ?? text(r.name, 80) ?? items.map((i) => i.name).join(', ').slice(0, 80), items, unsure, similar };
  if (match) draft.match = match;
  return draft;
}

/** Your meals, one per name (as you last logged it), the most logged first, then the most recent. */
export function mealLibrary(meals: Array<Pick<Meal, 'date' | 'time' | 'name' | 'items'>>): LibraryMeal[] {
  const byName = new Map<string, LibraryMeal & { at: string }>();
  for (const m of meals) {
    const key = m.name.trim().toLowerCase();
    const at = `${m.date} ${m.time}`;
    const e = byName.get(key);
    if (!e) byName.set(key, { name: m.name.trim(), items: m.items, count: 1, last: m.date, at });
    else {
      e.count++;
      if (at > e.at) Object.assign(e, { name: m.name.trim(), items: m.items, last: m.date, at });
    }
  }
  return [...byName.values()]
    .sort((a, b) => b.count - a.count || b.at.localeCompare(a.at))
    .map(({ at: _, ...m }) => m);
}

/**
 * Meals whose name or foods have every word you typed (a word can be the start of one: "chick bur" finds Chicken
 * burrito). With nothing typed, everything, in the order given.
 */
export function searchMeals<T extends { name: string; items: FoodItem[] }>(query: string, meals: T[]): T[] {
  const words = query.toLowerCase().split(/[^a-z0-9%]+/).filter(Boolean);
  if (!words.length) return meals;
  return meals.filter((m) => {
    const hay = [m.name, ...m.items.map((x) => x.name)].join(' ').toLowerCase().split(/[^a-z0-9%]+/);
    return words.every((w) => hay.some((h) => h.startsWith(w)));
  });
}

export const PHOTO_ID = /^[0-9a-f-]{36}$/;

/** A meal to save (POST /api/food), or what's wrong with it. */
export function parseMeal(body: unknown, today: string): Omit<Meal, 'id'> | string {
  const b = (body ?? {}) as Record<string, unknown>;
  const date = typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : null;
  if (!date || date < '2020-01-01' || date > today) return 'Pick the day you ate it (today or earlier).';
  const time = typeof b.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time) ? b.time : null;
  if (!time) return 'Pick a time.';
  const raw = Array.isArray(b.items) ? b.items : [];
  const items = raw.map(item);
  if (!items.length) return 'Add at least one food.';
  const bad = items.findIndex((x) => !x);
  if (bad >= 0) return `Check item ${bad + 1}: it needs a name, grams and calories.`;
  if (items.length > 40) return 'That is a lot of items for one meal: split it in two.';
  const meal: Omit<Meal, 'id'> = { date, time, name: text(b.name, 80) ?? 'Meal', items: items as FoodItem[] };
  if (typeof b.photo === 'string' && PHOTO_ID.test(b.photo)) meal.photo = b.photo;
  return meal;
}

/** A food at a new weight: everything scales with the grams. */
export function scaleItem(x: FoodItem, grams: number): FoodItem {
  if (!(x.grams > 0)) return { ...x, grams };
  const k = grams / x.grams;
  const r1 = (n: number) => Math.round(n * k * 10) / 10;
  return { ...x, grams, kcal: Math.round(x.kcal * k), protein: r1(x.protein), carbs: r1(x.carbs), fat: r1(x.fat) };
}

export function totals(items: FoodItem[]): Totals {
  const sum = (k: keyof Totals) => items.reduce((s, x) => s + x[k], 0);
  return { kcal: Math.round(sum('kcal')), protein: Math.round(sum('protein')), carbs: Math.round(sum('carbs')), fat: Math.round(sum('fat')) };
}

// ---------- what you burned ----------

/**
 * Everyday living on top of resting burn: digestion and moving around outside workouts. 1.3 is a desk job with some
 * walking; the watch's workouts are added separately.
 */
export const EVERYDAY_FACTOR = 1.3;

export interface BurnWorkout {
  name: string;
  /** From the watch; null when the recording has none (a hand log, a Hevy import). */
  calories: number | null;
  /** Elapsed seconds, for taking out the resting burn the watch also counts. */
  secs: number;
}

export interface Burn {
  resting: number;
  /** Resting × EVERYDAY_FACTOR. */
  everyday: number;
  workouts: Array<{ name: string; kcal: number | null }>;
  total: number;
}

/**
 * The day's burn. The watch's workout calories include the resting burn for that time, so that part comes off each
 * one. Workouts with no calories count as 0 (and are listed, so you can see why the total may be low).
 */
export function dayBurn(resting: number, workouts: BurnWorkout[]): Burn {
  const everyday = Math.round(resting * EVERYDAY_FACTOR);
  const list = workouts.map((w) => ({
    name: w.name,
    kcal: w.calories == null ? null : Math.max(0, Math.round(w.calories - (resting * w.secs) / 86400)),
  }));
  return { resting, everyday, workouts: list, total: everyday + list.reduce((s, w) => s + (w.kcal ?? 0), 0) };
}

/** Grams per kg of body weight to aim for, by hours of training that day (sports nutrition guidance: IOC, ACSM). */
export function fuelTargets(hours: number): { carbs: [number, number]; protein: [number, number] } {
  const carbs: [number, number] = hours < 0.5 ? [3, 5] : hours < 1.25 ? [5, 7] : hours < 3 ? [6, 10] : [8, 12];
  return { carbs, protein: [1.6, 2.0] };
}
