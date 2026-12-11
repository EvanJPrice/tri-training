// Food log: reading a meal photo (or a description) with Claude, and keeping meals in KV a month to a key
// ("meals:2026-12"), each one's photo (a smaller copy) under its own key ("meal-photo:<id>").

import Anthropic from '@anthropic-ai/sdk';
import { randomUUID } from 'node:crypto';
import { deleteKey, getJSON, setJSON } from './kv.ts';
import { ReportError, reportReadingEnabled } from './report.ts';
import { MEAL_KEEP_MAX_BYTES, MEAL_NOTE_MAX, MEAL_PROMPT, MEAL_SCHEMA, PHOTO_ID, mealFromReading, mealLibrary, mealOptions, optionList, type LibraryMeal, type Meal, type MealDraft } from '../src/shared/food.ts';
import { PRESETS } from '../src/shared/foodPresets.ts';
import { REPORT_MAX_BYTES } from '../src/shared/report.ts';
import { addDays } from '../src/shared/dates.ts';
import { anthropicKey } from './profile.ts';

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/**
 * Sonnet 5.5 without extended thinking, at low effort: about 1¢ a photo. Side by side on the same plates it matched
 * Opus 5.5 (twice the price) and Haiku 4.5 (under half) misnamed dishes and added food that wasn't there.
 */
export const MEAL_MODEL = 'claude-sonnet-5-5';

export interface MealUpload {
  /** A photo: type and base64 data (no data: prefix). Optional when there's a note. */
  photo?: { type: string; data: string } | null;
  /** What the photo won't show, or the whole meal in words. */
  note?: string;
  /** False for a quick add ("1 tbsp oil") that needs no matching to your meals. */
  match?: boolean;
}

/**
 * Reads a meal into a draft to check: which of your past meals (`library`, most logged first) it's the same as, if any,
 * and what else it might be (yours or common foods). Throws ReportError with what to tell you.
 */
export async function readMeal(upload: MealUpload, library: LibraryMeal[] = []): Promise<MealDraft> {
  if (!(await reportReadingEnabled())) throw new ReportError('Reading meals needs a Claude API key (Settings → Connections).', 503);
  const note = typeof upload.note === 'string' ? upload.note.trim().slice(0, MEAL_NOTE_MAX) : '';
  const photo = upload.photo ?? null;
  if (!photo && !note) throw new ReportError('Take a photo of your plate, or say what you ate.');
  const content: Anthropic.ContentBlockParam[] = [];
  if (photo) {
    const type = PHOTO_TYPES.find((t) => t === photo.type);
    if (!type) throw new ReportError('Use a photo (JPEG, PNG or WebP).');
    if (typeof photo.data !== 'string' || !photo.data) throw new ReportError('The photo came through empty.');
    if (photo.data.length > Math.ceil(REPORT_MAX_BYTES / 3) * 4) throw new ReportError('That photo is too big.');
    content.push({ type: 'image', source: { type: 'base64', media_type: type, data: photo.data } });
  }
  const options = upload.match === false ? undefined : mealOptions(library, PRESETS);
  const lists = options ? `\n\n${optionList(options)}` : '';
  content.push({ type: 'text', text: `${MEAL_PROMPT}\n\n${note ? `The athlete's note: "${note}"` : 'No note.'}${photo ? '' : '\n\nThere is no photo: go by the note alone.'}${lists}` });

  const client = new Anthropic({ apiKey: (await anthropicKey())! });
  try {
    const message = await client.messages
      .stream({
        model: MEAL_MODEL,
        max_tokens: 4000,
        thinking: { type: 'between_tools' },
        output_config: { effort: 'low', format: { type: 'json_schema', schema: MEAL_SCHEMA as unknown as Record<string, unknown> } },
        messages: [{ role: 'user', content }],
      })
      .finalMessage();
    if (message.stop_reason === 'refusal') throw new ReportError('The reader declined this one. Try another photo, or describe the meal.');
    const out = message.content.find((b) => b.type === 'text')?.text;
    if (!out) throw new ReportError('The reader sent nothing back. Try again.', 502);
    let reading: unknown;
    try {
      reading = JSON.parse(out);
    } catch {
      throw new ReportError("The reader's answer couldn't be understood. Try again.", 502);
    }
    const draft = mealFromReading(reading, options);
    if (typeof draft === 'string') throw new ReportError(draft);
    return draft;
  } catch (err) {
    if (err instanceof ReportError) throw err;
    if (err instanceof Anthropic.AuthenticationError) throw new ReportError('Claude didn’t accept the API key: check it in Settings → Connections.', 503);
    if (err instanceof Anthropic.RateLimitError) throw new ReportError('The reader is busy. Try again in a minute.', 503);
    if (err instanceof Anthropic.APIError) throw new ReportError(`Couldn't read the meal (${err.status ?? 'network'}): ${err.message}`, 502);
    throw err;
  }
}

const monthKey = (date: string) => `meals:${date.slice(0, 7)}`;
const byTime = (a: Meal, b: Meal) => a.time.localeCompare(b.time);

export async function mealsOn(date: string): Promise<Meal[]> {
  return ((await getJSON<Meal[]>(monthKey(date))) ?? []).filter((m) => m.date === date).sort(byTime);
}

/** Meals over the `days` up to `date`, for working out your usual ones. */
export async function mealsSince(date: string, days: number): Promise<Meal[]> {
  const from = addDays(date, -days);
  const months = new Set<string>();
  for (let d = from; d <= date; d = addDays(d, 28)) months.add(monthKey(d));
  months.add(monthKey(date));
  const lists = await Promise.all([...months].map((k) => getJSON<Meal[]>(k)));
  return lists.flatMap((l) => l ?? []).filter((m) => m.date >= from && m.date <= date);
}

/** Your meals of the last year, one per name, the most logged first. */
export async function library(today: string): Promise<LibraryMeal[]> {
  return mealLibrary(await mealsSince(today, 365));
}

const photoKey = (id: string) => `meal-photo:${id}`;
export interface MealPhoto {
  type: string;
  /** Base64. */
  data: string;
}

/** A meal's photo, or null if there's none by that id. */
export async function mealPhoto(id: string): Promise<MealPhoto | null> {
  return PHOTO_ID.test(id) ? getJSON<MealPhoto>(photoKey(id)) : null;
}

/** The photo to keep with a meal, checked, or why it can't be. */
export function keepablePhoto(v: unknown): MealPhoto | string {
  const p = (v ?? {}) as Record<string, unknown>;
  if (!PHOTO_TYPES.some((t) => t === p.type)) return 'Keep a JPEG, PNG or WebP photo.';
  if (typeof p.data !== 'string' || !p.data || !/^[A-Za-z0-9+/=]+$/.test(p.data)) return 'The photo came through empty.';
  if (p.data.length > Math.ceil(MEAL_KEEP_MAX_BYTES / 3) * 4) return 'That photo is too big to keep.';
  return { type: p.type as string, data: p.data };
}

/**
 * Saves a meal, with `photo` to keep if it's a new one. `replace` is the one it replaces (an edit, which may be in
 * another month if you moved its date); its photo goes unless the meal keeps it.
 */
export async function saveMeal(meal: Omit<Meal, 'id'>, replace?: { id: string; date: string }, photo?: MealPhoto): Promise<Meal> {
  const saved: Meal = { id: randomUUID(), ...meal };
  if (photo) {
    saved.photo = randomUUID();
    await setJSON(photoKey(saved.photo), photo);
  }
  const old = replace ? await removeMeal(replace.date, replace.id) : null;
  if (old?.photo && old.photo !== saved.photo) await deleteKey(photoKey(old.photo));
  await setJSON(monthKey(meal.date), [...((await getJSON<Meal[]>(monthKey(meal.date))) ?? []), saved]);
  return saved;
}

/** Deletes a meal and its photo. */
export async function deleteMeal(date: string, id: string): Promise<void> {
  const old = await removeMeal(date, id);
  if (old?.photo) await deleteKey(photoKey(old.photo));
}

async function removeMeal(date: string, id: string): Promise<Meal | null> {
  const list = (await getJSON<Meal[]>(monthKey(date))) ?? [];
  const old = list.find((m) => m.id === id) ?? null;
  if (old) await setJSON(monthKey(date), list.filter((m) => m.id !== id));
  return old;
}
